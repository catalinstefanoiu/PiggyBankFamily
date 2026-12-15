/**
 * notifications.service.ts — notificările pe telefon și calculator (Firebase Cloud Messaging).
 *
 * Ce face:
 *  - cere permisiunea browserului (doar după un clic, cum cer browserele);
 *  - folosește service worker-ul aplicației (ngsw-worker.js) și obține un „token” FCM, adică adresa
 *    la care Google trimite notificările pentru acest dispozitiv;
 *  - salvează token-ul în `users/{uid}/devices/{token}`, de unde îl citesc Cloud Functions;
 *  - ține preferințele (ce tipuri de notificări vrea utilizatorul) în `users/{uid}/settings/notifications`.
 *
 * Notificările propriu-zise le trimit funcțiile din folderul `functions/`.
 */
import { Injectable, inject, signal } from '@angular/core';
import { deleteDoc, doc, onSnapshot, setDoc, type Unsubscribe } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { deleteToken, getMessaging, getToken, isSupported } from 'firebase/messaging';
import { AuthService } from './auth.service';
import { AppError } from './errors';
import { USING_EMULATORS, app, db } from './firebase';
import { VAPID_KEY } from './firebase.config';

/** Tipurile de notificări, cu numele afișat în Setări. */
export const NOTIFY_KINDS = [
  { key: 'budget', label: 'Alerte de buget', hint: 'la 85% și la 100% din bugetul unei categorii' },
  { key: 'recurring', label: 'Plățile recurente de azi', hint: 'dimineața, la 8:00, în ziua plății' },
  { key: 'monthly', label: 'Rezumatul lunii', hint: 'pe 1 ale lunii: venituri, cheltuieli, economii' },
] as const;
export type NotifyKind = (typeof NOTIFY_KINDS)[number]['key'];
export type NotifyPrefs = Record<NotifyKind, boolean>;

/** De ce nu se pot porni notificările pe acest dispozitiv (null = se pot). */
export type Blocker = 'emulator' | 'config' | 'iphone' | 'browser' | 'denied' | null;

const TOKEN_KEY = 'pusculita_push_token'; // token-ul acestui dispozitiv, ținut minte în browser

@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private readonly auth = inject(AuthService);

  /** Notificările sunt pornite pe acest dispozitiv? */
  readonly enabled = signal(Boolean(localStorage.getItem(TOKEN_KEY)));
  readonly blocker = signal<Blocker>(null);
  readonly prefs = signal<NotifyPrefs>({ budget: true, recurring: true, monthly: true });
  private stopPrefs: Unsubscribe | null = null;

  /** Verifică ce suportă dispozitivul și începe să asculte preferințele utilizatorului. */
  async init(): Promise<void> {
    this.blocker.set(await this.findBlocker());
    if (this.blocker() === 'denied') this.forget();
    const uid = this.auth.user()?.id;
    if (!uid || this.stopPrefs) return;
    this.stopPrefs = onSnapshot(doc(db, 'users', uid, 'settings', 'notifications'), (snap) => {
      const d = snap.data() ?? {};
      this.prefs.set({ budget: d['budget'] !== false, recurring: d['recurring'] !== false, monthly: d['monthly'] !== false });
    });
  }

  /** Oprește ascultarea preferințelor (când se închide pagina Setări). */
  dispose(): void {
    this.stopPrefs?.();
    this.stopPrefs = null;
  }

  /** Motivul pentru care nu se pot folosi notificările aici, dacă există unul. */
  private async findBlocker(): Promise<Blocker> {
    if (USING_EMULATORS) return 'emulator'; // emulatoarele nu au Cloud Messaging
    if (!VAPID_KEY) return 'config';
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const installed = matchMedia('(display-mode: standalone)').matches;
    // Pe iPhone, notificările web merg doar pentru aplicația adăugată pe ecranul principal (iOS 16.4+).
    if (ios && !installed) return 'iphone';
    if (!('serviceWorker' in navigator) || !(await isSupported())) return 'browser';
    if (Notification.permission === 'denied') return 'denied';
    return null;
  }

  /** Pornește notificările pe acest dispozitiv. Trebuie apelată dintr-un clic. */
  async enable(): Promise<void> {
    const uid = this.auth.user()?.id;
    if (!uid) throw new AppError('Trebuie să fiți autentificat.');
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      this.blocker.set(permission === 'denied' ? 'denied' : null);
      throw new AppError('Fără permisiune, browserul nu poate afișa notificări.');
    }
    const registration = await this.appWorker();
    const token = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: registration });
    const platform = /Android/.test(navigator.userAgent) ? 'android' : /iPhone|iPad/.test(navigator.userAgent) ? 'ios' : 'desktop';
    await setDoc(doc(db, 'users', uid, 'devices', token), { token, platform, created_at: Date.now() });
    localStorage.setItem(TOKEN_KEY, token);
    this.enabled.set(true);
  }

  /**
   * Service worker-ul aplicației (ngsw-worker.js): păstrează aplicația offline și tot el afișează
   * notificările. Pe iPhone, notificările merg sigur doar printr-un singur service worker, cel principal.
   */
  private async appWorker(): Promise<ServiceWorkerRegistration> {
    // Versiunile vechi foloseau un service worker separat (push-sw.js); îl scoatem, ca să nu dubleze notificările.
    const old = await navigator.serviceWorker.getRegistration('/firebase-cloud-messaging-push-scope');
    if (old && old.scope.endsWith('/firebase-cloud-messaging-push-scope')) await old.unregister();
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new AppError('Aplicația încă se pregătește pentru modul offline. Încercați din nou peste câteva secunde.')), 15000),
    );
    return Promise.race([navigator.serviceWorker.ready, timeout]);
  }

  /** Oprește notificările pe acest dispozitiv (celelalte dispozitive le primesc în continuare). */
  async disable(): Promise<void> {
    const uid = this.auth.user()?.id;
    const token = localStorage.getItem(TOKEN_KEY);
    if (uid && token) await deleteDoc(doc(db, 'users', uid, 'devices', token));
    try {
      await deleteToken(getMessaging(app));
    } catch {
      // token-ul poate fi deja invalid; important e că nu mai e în baza de date
    }
    this.forget();
  }

  /** Pornește sau oprește un tip de notificare, pentru toate dispozitivele utilizatorului. */
  async setPref(kind: NotifyKind, on: boolean): Promise<void> {
    const uid = this.auth.user()?.id;
    if (!uid) return;
    this.prefs.update((p) => ({ ...p, [kind]: on }));
    await setDoc(doc(db, 'users', uid, 'settings', 'notifications'), { [kind]: on }, { merge: true });
  }

  /**
   * Notificare afișată direct de telefon, fără server. Arată dacă dispozitivul poate afișa notificări:
   * dacă aceasta apare și cea de la server nu, problema e la livrare, nu la afișare.
   */
  async showLocalTest(): Promise<void> {
    const registration = await this.appWorker();
    await registration.showNotification('Pușculița: test local', {
      body: 'Această notificare a fost afișată direct de telefon. Urmează una trimisă de server.',
      icon: '/icon-192.png',
      tag: 'test-local',
    });
  }

  /** Cere funcției `sendTestNotification` o notificare de probă pe dispozitivele mele. */
  async sendTest(): Promise<void> {
    const call = httpsCallable<void, { sent: number }>(getFunctions(app, 'europe-west1'), 'sendTestNotification');
    const res = await call();
    if (!res.data.sent) throw new AppError('Notificarea nu a putut fi trimisă. Opriți și porniți din nou notificările.');
  }

  private forget(): void {
    localStorage.removeItem(TOKEN_KEY);
    this.enabled.set(false);
  }
}
