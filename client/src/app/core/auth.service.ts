/**
 * auth.service.ts — conturile utilizatorilor, cu Firebase Authentication.
 *
 * Ce face:
 *  - autentificare (login) cu e-mail și parolă sau cu contul Google, și ieșire din cont (logout);
 *  - înregistrare: fie creează o familie nouă (utilizatorul devine administrator),
 *    fie se alătură unei familii existente cu un cod de invitație;
 *  - ține minte, în semnale Angular (`signal`), utilizatorul curent și familia lui,
 *    citite în timp real din Firestore (documentele `users/{uid}` și `households/{id}`).
 *
 * Parolele NU ajung la noi: le verifică Firebase Authentication.
 */
import { Injectable, computed, inject, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import { collection, doc, getDoc, onSnapshot, serverTimestamp, updateDoc, writeBatch, type Unsubscribe } from 'firebase/firestore';
import { DEFAULT_CATEGORIES, MEMBER_COLORS, newInviteCode } from '../logic/defaults';
import { AppError } from './errors';
import { auth, db } from './firebase';
import type { Household, User } from './models';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly router = inject(Router);

  /** Utilizatorul autentificat (profilul din Firestore) sau null. */
  readonly user = signal<User | null>(null);
  /** Familia utilizatorului. */
  readonly household = signal<Household | null>(null);
  /** Doar administratorul poate redenumi familia și genera coduri noi de invitație. */
  readonly isAdmin = computed(() => this.user()?.role === 'admin');

  /** Se rezolvă după ce Firebase ne spune dacă există o sesiune salvată (la pornirea aplicației). */
  private readonly ready: Promise<void>;
  private stopProfile: Unsubscribe | null = null; // funcții care opresc ascultarea în timp real
  private stopHousehold: Unsubscribe | null = null;
  /** În timpul înregistrării, profilul încă nu există; nu vrem să închidem sesiunea din cauza asta. */
  private registering = false;

  constructor() {
    this.ready = new Promise((resolve) => {
      // Firebase apelează funcția la pornire și la fiecare login / logout.
      onAuthStateChanged(auth, (fbUser) => {
        this.listenToProfile(fbUser, resolve);
      });
    });
  }

  /** Ascultă documentul `users/{uid}` și apoi familia; `done` e apelat când știm cine e utilizatorul. */
  private listenToProfile(fbUser: FirebaseUser | null, done: () => void): void {
    this.stopProfile?.();
    this.stopHousehold?.();
    this.stopProfile = this.stopHousehold = null;
    if (!fbUser) {
      this.user.set(null);
      this.household.set(null);
      done();
      return;
    }
    this.stopProfile = onSnapshot(
      doc(db, 'users', fbUser.uid),
      (snap) => {
        if (!snap.exists()) {
          // Contul există, dar profilul nu (înregistrare întreruptă). Așteptăm dacă tocmai se creează.
          if (!this.registering) this.user.set(null);
          done();
          return;
        }
        const d = snap.data();
        const user: User = { id: fbUser.uid, household_id: d['householdId'], name: d['name'], email: d['email'], role: d['role'] };
        this.user.set(user);
        if (!this.stopHousehold) this.listenToHousehold(user.household_id, done);
      },
      () => done(), // eroare (ex. fără drepturi): mergem mai departe ca neautentificat
    );
  }

  /** Ascultă documentul familiei (numele, codul de invitație) în timp real. */
  private listenToHousehold(householdId: string, done: () => void): void {
    this.stopHousehold = onSnapshot(
      doc(db, 'households', householdId),
      (snap) => {
        const d = snap.data();
        this.household.set(d ? { id: snap.id, name: d['name'], currency: d['currency'] ?? 'RON', invite_code: d['inviteCode'], owner_uid: d['ownerUid'] } : null);
        done();
      },
      () => done(),
    );
  }

  /** Așteaptă pornirea și spune dacă există un utilizator autentificat cu profil complet. */
  async isLoggedIn(): Promise<boolean> {
    await this.ready;
    return this.user() !== null;
  }

  /** Autentificare cu e-mail și parolă. */
  async login(email: string, password: string): Promise<void> {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    await this.waitForProfile(cred.user.uid);
  }

  /**
   * Autentificare cu contul Google (se deschide o fereastră Google).
   * Întoarce 'gata' dacă utilizatorul are deja profil în aplicație, sau 'familie' dacă e prima lui
   * vizită: atunci pagina îi cere să creeze o familie sau să scrie un cod de invitație
   * și apelează `completeGoogleSignup`.
   */
  async loginWithGoogle(): Promise<'gata' | 'familie' | 'redirect'> {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' }); // lasă alegerea contului, dacă sunt mai multe
    // Pe telefon ferestrele pop-up sunt des blocate: acolo pagina pleacă la Google și revine
    // (redirect); rezultatul îl citește `checkGoogleRedirect()` la întoarcere.
    if (isPhone()) {
      await signInWithRedirect(auth, provider);
      return 'redirect';
    }
    const cred = await signInWithPopup(auth, provider);
    return this.afterGoogle(cred.user.uid);
  }

  /** La întoarcerea de la Google (pe telefon): null dacă nu venim de la Google. */
  async checkGoogleRedirect(): Promise<'gata' | 'familie' | null> {
    const cred = await getRedirectResult(auth);
    return cred ? this.afterGoogle(cred.user.uid) : null;
  }

  /** După autentificarea Google: are deja profil (gata) sau e prima vizită (familie)? */
  private async afterGoogle(uid: string): Promise<'gata' | 'familie'> {
    // (profilul se caută după uid)
    const profile = await getDoc(doc(db, 'users', uid));
    if (!profile.exists()) return 'familie';
    await this.waitForProfile(uid);
    return 'gata';
  }

  /** Numele contului Google conectat acum (folosit pe ecranul „Alege familia”). */
  googleName(): string {
    const u = auth.currentUser;
    return u?.displayName || u?.email?.split('@')[0] || '';
  }

  /** Prima vizită cu Google: creează familia nouă sau intră în familia cu codul de invitație. */
  async completeGoogleSignup(data: { householdName?: string; inviteCode?: string }): Promise<void> {
    const fbUser = auth.currentUser;
    if (!fbUser?.email) throw new AppError('Sesiunea Google a expirat. Apăsați din nou „Continuă cu Google”.');
    let name = this.googleName().trim().slice(0, 60);
    if (name.length < 2) name = 'Utilizator';
    const code = (data.inviteCode ?? '').trim().toUpperCase();
    this.registering = true;
    try {
      if (code) await this.joinHousehold(fbUser.uid, name, fbUser.email, code);
      else await this.createHousehold(fbUser.uid, name, fbUser.email, data.householdName?.trim() || `Familia ${name.split(' ').pop()}`);
      await this.waitForProfile(fbUser.uid);
    } finally {
      this.registering = false;
    }
  }

  /** Renunță la prima vizită cu Google (iese din contul Google, fără să creeze nimic). */
  async cancelGoogleSignup(): Promise<void> {
    await signOut(auth);
  }

  /** Trimite un e-mail (de la Firebase) cu un link pentru alegerea unei parole noi. */
  async resetPassword(email: string): Promise<void> {
    if (!email.trim()) throw new AppError('Scrieți întâi adresa de e-mail');
    await sendPasswordResetEmail(auth, email.trim());
  }

  /**
   * Înregistrare. Pași:
   *  1. creăm contul în Firebase Authentication;
   *  2. într-un singur „batch” (toate scrierile reușesc sau niciuna) creăm profilul și,
   *     după caz, familia nouă cu categoriile implicite sau intrarea în familia existentă.
   * Dacă pasul 2 eșuează, ștergem contul de la pasul 1, ca utilizatorul să poată reîncerca.
   */
  async register(data: { name: string; email: string; password: string; householdName?: string; inviteCode?: string }): Promise<void> {
    const name = data.name.trim();
    if (name.length < 2) throw new AppError('Numele trebuie să aibă cel puțin 2 caractere');
    if (data.password.length < 8) throw new AppError('Parola trebuie să aibă cel puțin 8 caractere');
    const code = (data.inviteCode ?? '').trim().toUpperCase();

    this.registering = true;
    const cred = await createUserWithEmailAndPassword(auth, data.email.trim(), data.password);
    const uid = cred.user.uid;
    try {
      await updateProfile(cred.user, { displayName: name });
      if (code) await this.joinHousehold(uid, name, cred.user.email ?? data.email, code);
      else await this.createHousehold(uid, name, cred.user.email ?? data.email, data.householdName?.trim() || `Familia ${name.split(' ').pop()}`);
      await this.waitForProfile(uid);
    } catch (err) {
      await deleteUser(cred.user).catch(() => undefined); // anulăm contul creat pe jumătate
      throw err;
    } finally {
      this.registering = false;
    }
  }

  /** Creează familia, codul de invitație, profilul de administrator, categoriile și primul membru. */
  private async createHousehold(uid: string, name: string, email: string, householdName: string): Promise<void> {
    const householdRef = doc(collection(db, 'households')); // id nou, generat local
    const inviteCode = newInviteCode();
    const batch = writeBatch(db);
    batch.set(householdRef, { name: householdName.slice(0, 60), currency: 'RON', inviteCode, ownerUid: uid, createdAt: serverTimestamp() });
    batch.set(doc(db, 'invites', inviteCode), { householdId: householdRef.id });
    batch.set(doc(db, 'users', uid), { name, email, householdId: householdRef.id, role: 'admin', joinCode: null, createdAt: serverTimestamp() });
    for (const c of DEFAULT_CATEGORIES) batch.set(doc(collection(householdRef, 'categories')), c);
    batch.set(doc(collection(householdRef, 'members')), { name: name.split(' ')[0], kind: 'adult', birth_year: null, color: MEMBER_COLORS[0], user_id: uid });
    await batch.commit();
  }

  /** Verifică codul de invitație și adaugă utilizatorul (și un membru nou) în familia respectivă. */
  private async joinHousehold(uid: string, name: string, email: string, code: string): Promise<void> {
    const invite = await getDoc(doc(db, 'invites', code));
    if (!invite.exists()) throw new AppError('Codul de invitație nu există');
    const householdId = invite.data()['householdId'] as string;
    const batch = writeBatch(db);
    // Regulile Firestore verifică faptul că joinCode chiar aparține acestei familii.
    batch.set(doc(db, 'users', uid), { name, email, householdId, role: 'membru', joinCode: code, createdAt: serverTimestamp() });
    const color = MEMBER_COLORS[uid.charCodeAt(0) % MEMBER_COLORS.length]; // o culoare „la întâmplare”, dar stabilă
    batch.set(doc(collection(db, 'households', householdId, 'members')), { name: name.split(' ')[0], kind: 'adult', birth_year: null, color, user_id: uid });
    await batch.commit();
  }

  /** Așteaptă (maximum 10 secunde) până când profilul și familia sunt încărcate. */
  private async waitForProfile(uid: string): Promise<void> {
    for (let i = 0; i < 100; i++) {
      if (this.user()?.id === uid && this.household()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    if (this.user()?.id !== uid) throw new AppError('Contul nu are un profil în aplicație. Încercați să vă înregistrați din nou.');
  }

  /** Actualizează numele utilizatorului curent (în Firestore și în Firebase Auth). */
  async updateDisplayName(rawName: string): Promise<void> {
    const uid = this.user()?.id;
    if (!uid) throw new AppError('Nu sunteți autentificat');
    const name = rawName.trim();
    if (name.length < 2) throw new AppError('Numele trebuie să aibă cel puțin 2 caractere');
    if (name.length > 60) throw new AppError('Numele poate avea cel mult 60 de caractere');
    await updateDoc(doc(db, 'users', uid), { name });
    if (auth.currentUser) await updateProfile(auth.currentUser, { displayName: name }).catch(() => undefined);
  }

  /** Iese din cont și revine la pagina de autentificare. */
  async logout(): Promise<void> {
    await signOut(auth);
    void this.router.navigateByUrl('/login');
  }
}

/** Telefon / tabletă sau aplicație instalată pe ecran (PWA)? */
function isPhone(): boolean {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.matchMedia('(display-mode: standalone)').matches;
}

/** „Paznicul” rutelor: paginile aplicației cer autentificare, altfel trimitem la /login. */
export const authGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (await auth.isLoggedIn()) return true;
  return router.parseUrl('/login');
};
