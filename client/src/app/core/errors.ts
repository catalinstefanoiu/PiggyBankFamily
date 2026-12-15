/**
 * errors.ts — transformă erorile (de la Firebase sau din validări) în mesaje clare, în română,
 * pe care le afișăm utilizatorului într-o notificare.
 */

/** O eroare „de-a noastră”, cu un mesaj gata de afișat (ex. „Suma trebuie să fie pozitivă”). */
export class AppError extends Error {}

/** Mesajele pentru codurile de eroare Firebase pe care le putem întâlni. */
const FIREBASE_MESSAGES: Record<string, string> = {
  'messaging/permission-blocked': 'Notificările sunt blocate pentru acest site, din setările browserului',
  'messaging/token-subscribe-failed': 'Dispozitivul nu s-a putut abona la notificări. Încercați din nou',
  'functions/internal': 'Serverul de notificări nu a răspuns. Verificați că funcțiile sunt publicate',
  'functions/not-found': 'Funcțiile pentru notificări nu sunt încă publicate',
  'auth/invalid-credential': 'E-mail sau parolă greșită',
  'auth/wrong-password': 'E-mail sau parolă greșită',
  'auth/user-not-found': 'E-mail sau parolă greșită',
  'auth/invalid-email': 'Adresa de e-mail nu este validă',
  'auth/email-already-in-use': 'Există deja un cont cu acest e-mail',
  'auth/weak-password': 'Parola trebuie să aibă cel puțin 8 caractere',
  'auth/too-many-requests': 'Prea multe încercări. Așteptați câteva minute și încercați din nou.',
  'auth/popup-closed-by-user': 'Fereastra Google a fost închisă înainte de autentificare',
  'auth/cancelled-popup-request': 'Fereastra Google a fost închisă înainte de autentificare',
  'auth/popup-blocked': 'Browserul a blocat fereastra Google. Permiteți ferestrele pop-up pentru acest site.',
  'auth/unauthorized-domain': 'Adresa site-ului nu este autorizată în Firebase Console (Authentication → Settings → Authorized domains)',
  'auth/network-request-failed': 'Nu există conexiune la internet',
  'auth/operation-not-allowed': 'Autentificarea cu e-mail și parolă nu este activată în Firebase Console',
  'auth/configuration-not-found': 'Firebase Authentication nu este activat pentru acest proiect',
  'permission-denied': 'Nu aveți dreptul să faceți această operație',
  unavailable: 'Serverul nu poate fi contactat. Modificarea se va trimite când revine internetul.',
  'resource-exhausted': 'S-a atins limita gratuită de utilizare pentru azi. Încercați mâine.',
  'not-found': 'Elementul nu mai există',
};

/** Extrage un mesaj prietenos din orice eroare. */
export function errorMessage(err: unknown): string {
  if (err instanceof AppError) return err.message;
  // Erorile Firebase au un câmp `code`, ex. „auth/invalid-credential”.
  const code = (err as { code?: string } | null)?.code;
  if (code && FIREBASE_MESSAGES[code]) return FIREBASE_MESSAGES[code];
  // Erorile din Cloud Functions au deja mesajul scris în română de funcție.
  if (code?.startsWith('functions/') && code !== 'functions/internal' && err instanceof Error) return err.message;
  if (code) return `A apărut o eroare (${code})`;
  return err instanceof Error && err.message ? err.message : 'A apărut o eroare neașteptată';
}
