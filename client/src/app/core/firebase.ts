/**
 * firebase.ts — pornește Firebase o singură dată și exportă serviciile folosite în aplicație:
 *  - `auth` (Firebase Authentication): conturile și autentificarea;
 *  - `db` (Cloud Firestore): baza de date, cu cache local ca aplicația să meargă și offline;
 *  - `app`: aplicația Firebase, folosită de assistant.service.ts pentru Gemini (Firebase AI Logic).
 *
 * Restul aplicației importă de aici, nu inițializează Firebase de mai multe ori.
 */
import { initializeApp } from 'firebase/app';
import { ReCaptchaV3Provider, initializeAppCheck } from 'firebase/app-check';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import { APP_CHECK_SITE_KEY, firebaseConfig } from './firebase.config';

/** Rulăm pe calculatorul propriu (ng serve)? */
const isLocalhost = ['localhost', '127.0.0.1'].includes(location.hostname);
const params = new URLSearchParams(location.search);
if (params.get('emulator') === '0') sessionStorage.removeItem('pusculita_emulator');
else if (isLocalhost && params.has('emulator')) sessionStorage.setItem('pusculita_emulator', '1');

/**
 * Modul „emulator”: fără configurație reală, pe localhost (sau cu `?emulator=1`),
 * folosim emulatoarele Firebase (pornite cu `npm run emulators`).
 * Un projectId care începe cu „demo-” nu are nevoie de cont Google.
 */
export const USING_EMULATORS = isLocalhost && (!firebaseConfig.apiKey || sessionStorage.getItem('pusculita_emulator') === '1');

/** Aplicația e configurată (fie cu un proiect real, fie cu emulatoarele)? */
export const FIREBASE_READY = Boolean(firebaseConfig.apiKey) || USING_EMULATORS;

export const app = initializeApp(
  USING_EMULATORS ? { apiKey: 'demo-key', projectId: 'demo-pusculita', authDomain: 'demo-pusculita.firebaseapp.com', appId: 'demo-app' } : firebaseConfig,
);

// App Check (opțional): dovedește că cererile vin din aplicația noastră, nu din scripturi străine.
if (APP_CHECK_SITE_KEY && !USING_EMULATORS) {
  initializeAppCheck(app, { provider: new ReCaptchaV3Provider(APP_CHECK_SITE_KEY), isTokenAutoRefreshEnabled: true });
}

export const auth = getAuth(app);
auth.languageCode = 'ro'; // e-mailurile trimise de Firebase (ex. resetarea parolei) vin în română

/**
 * Firestore cu cache persistent: datele citite se păstrează în browser (IndexedDB),
 * deci aplicația se deschide și fără internet, iar modificările făcute offline
 * se trimit automat când revine conexiunea. „MultipleTab” = merge în mai multe file deodată.
 */
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

if (USING_EMULATORS) {
  // Porturile implicite ale emulatoarelor (vezi firebase.json).
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}
