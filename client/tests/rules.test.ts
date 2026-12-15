/**
 * rules.test.ts — teste pentru regulile de securitate Firestore (firestore.rules).
 *
 * Verifică, pe emulatorul Firestore, că:
 *  - un utilizator își poate crea familia și se poate alătura alteia doar cu un cod valid;
 *  - nimeni nu vede sau modifică datele altei familii;
 *  - datele invalide (ex. sume negative) sunt respinse.
 *
 * Rulare (din folderul principal, cu Java instalat): npm run test:rules
 */
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc, writeBatch, type Firestore } from 'firebase/firestore';

let env: RulesTestEnvironment;
const [host, port] = (process.env['FIRESTORE_EMULATOR_HOST'] ?? '127.0.0.1:8080').split(':');

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-pusculita-rules',
    firestore: { rules: readFileSync('../firestore.rules', 'utf8'), host, port: Number(port) },
  });
});
after(async () => env.cleanup());
beforeEach(async () => env.clearFirestore()); // fiecare test pornește cu baza de date goală

/** Baza de date „văzută” de un utilizator autentificat. */
const as = (uid: string): Firestore => env.authenticatedContext(uid, { email: `${uid}@example.com` }).firestore() as unknown as Firestore;

/** Creează o familie exact ca aplicația (vezi AuthService.createHousehold). */
async function createFamily(db: Firestore, uid: string, hid: string, code: string): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, 'households', hid), { name: 'Familia Test', currency: 'RON', inviteCode: code, ownerUid: uid, createdAt: 1 });
  batch.set(doc(db, 'invites', code), { householdId: hid });
  batch.set(doc(db, 'users', uid), { name: 'Admin Test', email: `${uid}@example.com`, householdId: hid, role: 'admin', joinCode: null, createdAt: 1 });
  batch.set(doc(db, 'households', hid, 'categories', 'alimente'), { code: 'alimente', name: 'Alimente', type: 'cheltuiala', grp: 'nevoi', icon: '🛒' });
  batch.set(doc(db, 'households', hid, 'members', `m-${uid}`), { name: 'Admin', kind: 'adult', birth_year: null, color: '#257de0', user_id: uid });
  await batch.commit();
}

/** Alăturare cu cod de invitație (vezi AuthService.joinHousehold). */
function joinFamily(db: Firestore, uid: string, hid: string, code: string): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', uid), { name: 'Membru Test', email: `${uid}@example.com`, householdId: hid, role: 'membru', joinCode: code, createdAt: 1 });
  batch.set(doc(db, 'households', hid, 'members', `m-${uid}`), { name: 'Membru', kind: 'adult', birth_year: null, color: '#f47230', user_id: uid });
  return batch.commit();
}

const tx = (uid: string, amount = 100) => ({ type: 'cheltuiala', amount, date: '2026-12-10', category_id: 'alimente', member_id: null, description: 'Lidl', created_by: uid, created_at: 1 });

describe('Reguli Firestore: familii și invitații', () => {
  it('un utilizator nou își creează familia (cu categorii și primul membru)', async () => {
    await assertSucceeds(createFamily(as('ana'), 'ana', 'h1', 'ABC234'));
  });

  it('nu se poate crea a doua familie cu un cont care are deja una', async () => {
    await createFamily(as('ana'), 'ana', 'h1', 'ABC234');
    await assertFails(setDoc(doc(as('ana'), 'households', 'h2'), { name: 'Alta', currency: 'RON', inviteCode: 'X', ownerUid: 'ana', createdAt: 1 }));
  });

  it('alăturarea merge cu codul corect și eșuează cu un cod al altei familii', async () => {
    await createFamily(as('ana'), 'ana', 'h1', 'ABC234');
    await createFamily(as('dan'), 'dan', 'h2', 'XYZ789');
    await assertFails(joinFamily(as('ion'), 'ion', 'h1', 'XYZ789')); // cod valid, dar pentru altă familie
    await assertSucceeds(joinFamily(as('ion'), 'ion', 'h1', 'ABC234'));
  });

  it('un membru nu își poate schimba rolul sau familia', async () => {
    await createFamily(as('ana'), 'ana', 'h1', 'ABC234');
    await joinFamily(as('ion'), 'ion', 'h1', 'ABC234');
    await assertFails(updateDoc(doc(as('ion'), 'users', 'ion'), { role: 'admin' }));
    await assertFails(updateDoc(doc(as('ion'), 'users', 'ion'), { householdId: 'h2' }));
    await assertSucceeds(updateDoc(doc(as('ion'), 'users', 'ion'), { name: 'Ion Popescu' }));
  });

  it('doar administratorul redenumește familia', async () => {
    await createFamily(as('ana'), 'ana', 'h1', 'ABC234');
    await joinFamily(as('ion'), 'ion', 'h1', 'ABC234');
    await assertFails(updateDoc(doc(as('ion'), 'households', 'h1'), { name: 'Familia lui Ion' }));
    await assertSucceeds(updateDoc(doc(as('ana'), 'households', 'h1'), { name: 'Familia Popescu' }));
  });
});

describe('Reguli Firestore: izolarea datelor', () => {
  it('membrii familiei văd tranzacțiile; o altă familie nu le vede', async () => {
    await createFamily(as('ana'), 'ana', 'h1', 'ABC234');
    await createFamily(as('dan'), 'dan', 'h2', 'XYZ789');
    await setDoc(doc(as('ana'), 'households', 'h1', 'transactions', 't1'), tx('ana'));
    await assertSucceeds(getDocs(collection(as('ana'), 'households', 'h1', 'transactions')));
    await assertFails(getDocs(collection(as('dan'), 'households', 'h1', 'transactions')));
    await assertFails(getDoc(doc(as('dan'), 'households', 'h1')));
    await assertFails(setDoc(doc(as('dan'), 'households', 'h1', 'transactions', 't2'), tx('dan')));
  });

  it('un vizitator neautentificat nu vede nimic', async () => {
    await createFamily(as('ana'), 'ana', 'h1', 'ABC234');
    const anon = env.unauthenticatedContext().firestore() as unknown as Firestore;
    await assertFails(getDoc(doc(anon, 'households', 'h1')));
    await assertFails(getDoc(doc(anon, 'invites', 'ABC234')));
  });

  it('istoricul conversației cu asistentul e personal', async () => {
    await createFamily(as('ana'), 'ana', 'h1', 'ABC234');
    await joinFamily(as('ion'), 'ion', 'h1', 'ABC234');
    await setDoc(doc(as('ana'), 'users', 'ana', 'chat', 'c1'), { role: 'user', content: 'Salut', source: null, created_at: 1 });
    await assertFails(getDocs(collection(as('ion'), 'users', 'ana', 'chat')));
  });
});

describe('Reguli Firestore: validarea datelor', () => {
  it('respinge sumele negative, datele greșite și autorul fals', async () => {
    await createFamily(as('ana'), 'ana', 'h1', 'ABC234');
    const ref = (id: string) => doc(as('ana'), 'households', 'h1', 'transactions', id);
    await assertSucceeds(setDoc(ref('ok'), tx('ana')));
    await assertFails(setDoc(ref('neg'), tx('ana', -50)));
    await assertFails(setDoc(ref('date'), { ...tx('ana'), date: '10.12.2026' }));
    await assertFails(setDoc(ref('author'), tx('altcineva')));
  });

  it('un membru care are cont nu poate fi șters', async () => {
    await createFamily(as('ana'), 'ana', 'h1', 'ABC234');
    const db = as('ana');
    await assertFails(deleteDoc(doc(db, 'households', 'h1', 'members', 'm-ana')));
    // un membru fără cont (ex. un copil) se poate șterge
    await setDoc(doc(db, 'households', 'h1', 'members', 'copil'), { name: 'Ana', kind: 'copil', birth_year: 2019, color: '#00a37a', user_id: null });
    await assertSucceeds(deleteDoc(doc(db, 'households', 'h1', 'members', 'copil')));
  });

  it('validează șabloanele recurente și regulile CSV și le izolează pe familie', async () => {
    await createFamily(as('ana'), 'ana', 'h1', 'ABC234');
    await createFamily(as('dan'), 'dan', 'h2', 'XYZ789');
    const recRef = doc(as('ana'), 'households', 'h1', 'recurring', 'r1');
    await assertSucceeds(
      setDoc(recRef, { type: 'cheltuiala', amount: 1500, day: 5, category_id: 'alimente', member_id: null, description: 'Chirie', active: true, last_generated_month: '2026-12' }),
    );
    await assertFails(
      setDoc(doc(as('ana'), 'households', 'h1', 'recurring', 'bad'), { type: 'cheltuiala', amount: 1500, day: 0, category_id: 'alimente', member_id: null, description: 'Chirie', active: true, last_generated_month: null }),
    );
    await assertFails(getDocs(collection(as('dan'), 'households', 'h1', 'recurring')));

    await assertSucceeds(setDoc(doc(as('ana'), 'households', 'h1', 'rules', 'rl1'), { keyword: 'brutaria', type: 'cheltuiala', category_id: 'alimente' }));
    await assertFails(setDoc(doc(as('ana'), 'households', 'h1', 'rules', 'rl2'), { keyword: 'a', type: 'cheltuiala', category_id: 'alimente' }));
    await assertFails(getDocs(collection(as('dan'), 'households', 'h1', 'rules')));
  });

  it('dispozitivele și preferințele de notificare sunt doar ale proprietarului; alertele, doar ale serverului', async () => {
    await createFamily(as('ana'), 'ana', 'h1', 'ABC234');
    await joinFamily(as('dan'), 'dan', 'h1', 'ABC234');
    const dev = { token: 'tok-1', platform: 'android', created_at: 1 };
    await assertSucceeds(setDoc(doc(as('ana'), 'users', 'ana', 'devices', 'tok-1'), dev));
    await assertFails(setDoc(doc(as('ana'), 'users', 'ana', 'devices', 'alt-id'), dev)); // id-ul trebuie să fie chiar token-ul
    // nici măcar cineva din aceeași familie nu vede dispozitivele altcuiva
    await assertFails(getDoc(doc(as('dan'), 'users', 'ana', 'devices', 'tok-1')));
    await assertFails(setDoc(doc(as('dan'), 'users', 'ana', 'devices', 'tok-2'), { ...dev, token: 'tok-2' }));

    await assertSucceeds(setDoc(doc(as('ana'), 'users', 'ana', 'settings', 'notifications'), { budget: false }, { merge: true }));
    await assertFails(setDoc(doc(as('ana'), 'users', 'ana', 'settings', 'notifications'), { budget: 'nu' }));
    await assertFails(getDoc(doc(as('dan'), 'users', 'ana', 'settings', 'notifications')));

    await assertFails(getDocs(collection(as('ana'), 'households', 'h1', 'alerts')));
    await assertFails(setDoc(doc(as('ana'), 'households', 'h1', 'alerts', '2026-12_x_85'), { spent: 1 }));
  });
});
