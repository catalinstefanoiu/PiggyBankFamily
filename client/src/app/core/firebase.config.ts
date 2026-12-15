/**
 * firebase.config.ts — datele de conectare la proiectul vostru Firebase.
 *
 * CUM SE COMPLETEAZĂ (o singură dată):
 *  1. Firebase Console → proiectul vostru → ⚙️ Project settings → General → „Your apps”.
 *  2. Adăugați o aplicație Web (</>) și copiați aici obiectul `firebaseConfig` afișat.
 *
 * Aceste valori NU sunt secrete: ajung oricum în browserul fiecărui vizitator.
 * Datele sunt protejate de regulile de securitate din `firestore.rules`, nu de această cheie.
 *
 * Cât timp `apiKey` e gol și aplicația rulează pe localhost, ea se conectează la
 * emulatoarele Firebase locale (comanda `npm run emulators`), cu proiectul de test „demo-pusculita”.
 */
export const firebaseConfig = {
  apiKey: 'AIzaSyCkBCage-6mkZwBTyAbP61rzXFVIOxZODo',
  // același domeniu cu site-ul: login Google merge și pe iPhone
  authDomain: 'piggybank-family.web.app',
  projectId: 'piggybank-family',
  storageBucket: 'piggybank-family.firebasestorage.app',
  messagingSenderId: '10482909786',
  appId: '1:10482909786:web:072aa51bfab69f2aedce63',
};

/**
 * Modelul Gemini folosit de asistent prin Firebase AI Logic (Gemini Developer API, planul gratuit).
 * Dacă Google îl retrage, puneți aici alt model din lista „Gemini Developer API” din documentație.
 */
export const GEMINI_MODEL = 'gemini-4-hydrogen';

/**
 * Opțional: cheia de site reCAPTCHA v3 pentru Firebase App Check (protejează AI-ul și baza de date
 * de cereri care nu vin din aplicația voastră). Lăsați gol ca să nu folosiți App Check.
 */
export const APP_CHECK_SITE_KEY = '';

/**
 * Cheia publică pentru notificări (Web Push / VAPID). Se ia din Firebase Console →
 * ⚙️ Project settings → Cloud Messaging → „Web Push certificates” → „Generate key pair”.
 * Nu e secretă. Cât timp e goală, cardul „Notificări” din Setări explică ce lipsește.
 */
export const VAPID_KEY = 'BOKerdHHLwO-TonPvfCyTnqAwN2WOv0jjgxTBk2wUd1_cQjcsAr_UzB5a3nF4WadJT-FCR0rmecDE-gfRQik1uI';
