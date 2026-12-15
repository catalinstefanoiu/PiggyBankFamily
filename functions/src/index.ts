/**
 * index.ts — Cloud Functions pentru notificările Pușculiței (Firebase Cloud Messaging).
 *
 * Funcțiile rulează pe serverele Google, în regiunea europe-west1 (lângă baza de date, eur3):
 *  - `budgetAlerts`: la fiecare cheltuială salvată verifică bugetul categoriei și anunță
 *    familia la 85% și la 100% (o singură dată pe lună, categorie și prag);
 *  - `dailyReminders`: în fiecare zi la 08:00 (ora României) amintește plățile recurente de azi;
 *  - `monthlySummary`: pe 1 ale lunii la 09:00 trimite rezumatul lunii trecute;
 *  - `sendTestNotification`: butonul „Trimite o notificare de test” din Setări.
 *
 * Cine primește: fiecare utilizator din familie, pe toate dispozitivele lui
 * (`users/{uid}/devices`), dacă nu a oprit tipul acela de notificare
 * (`users/{uid}/settings/notifications`). Textele se compun în notify.ts.
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { logger, setGlobalOptions } from 'firebase-functions/v2';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { budgetAlert, dueToday, monthlySummary, previousMonth, reachedThresholds, recurringReminder, todayInRomania, type RecurringLite } from './notify';

initializeApp();
const db = getFirestore();

// Toate funcțiile: în Europa, cel mult 3 instanțe (protecție împotriva costurilor neașteptate).
setGlobalOptions({ region: 'europe-west1', maxInstances: 3 });

/** Tipurile de notificări pe care utilizatorul le poate opri din Setări. */
type Kind = 'budget' | 'recurring' | 'monthly';

interface Message {
  title: string;
  body: string;
  link: string; // pagina care se deschide la atingerea notificării, ex. „/bugete”
}

/** Token-urile FCM ale unui utilizator (câte unul pentru fiecare telefon sau browser). */
async function tokensOf(uid: string): Promise<string[]> {
  const snap = await db.collection('users').doc(uid).collection('devices').get();
  return snap.docs.map((d) => d.get('token') as string).filter(Boolean);
}

/** Trimite mesajul pe dispozitivele date și șterge token-urile care nu mai sunt valide. */
async function sendToTokens(uidByToken: Map<string, string>, msg: Message): Promise<number> {
  const tokens = [...uidByToken.keys()];
  if (!tokens.length) return 0;
  // Notificarea o afișează service worker-ul Angular al aplicației (ngsw-worker.js), care citește
  // câmpul „notification”. Pe iPhone e singurul mod sigur: un singur service worker, cel al aplicației.
  // onActionClick = ce pagină se deschide la atingerea notificării.
  const res = await getMessaging().sendEachForMulticast({
    tokens,
    data: { title: msg.title, body: msg.body, link: msg.link },
    webpush: {
      headers: { Urgency: 'high', TTL: String(24 * 3600) }, // „high” = livrare imediată
      notification: {
        title: msg.title,
        body: msg.body,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        lang: 'ro',
        data: { onActionClick: { default: { operation: 'navigateLastFocusedOrOpen', url: msg.link } } },
      },
    },
  });
  const stale: Promise<unknown>[] = [];
  res.responses.forEach((r, i) => {
    const code = r.error?.code ?? '';
    if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
      // Utilizatorul a dezinstalat aplicația sau a retras permisiunea: uităm dispozitivul.
      stale.push(db.collection('users').doc(uidByToken.get(tokens[i])!).collection('devices').doc(tokens[i]).delete());
    } else if (r.error) {
      logger.warn('Trimitere eșuată', { code, message: r.error.message });
    }
  });
  await Promise.all(stale);
  return res.successCount;
}

/** Trimite mesajul tuturor membrilor cu cont din familie care nu au oprit tipul `kind`. */
async function notifyHousehold(hid: string, kind: Kind, msg: Message): Promise<number> {
  const users = await db.collection('users').where('householdId', '==', hid).get();
  const uidByToken = new Map<string, string>();
  for (const u of users.docs) {
    const prefs = await db.collection('users').doc(u.id).collection('settings').doc('notifications').get();
    if (prefs.get(kind) === false) continue; // implicit totul e pornit
    for (const t of await tokensOf(u.id)) uidByToken.set(t, u.id);
  }
  return sendToTokens(uidByToken, msg);
}

/** Totalul cheltuielilor unei categorii în luna „AAAA-LL”. */
async function spentInMonth(hid: string, categoryId: string, month: string): Promise<number> {
  // Filtrăm după dată în Firestore și după categorie aici, ca să nu fie nevoie de un index compus.
  const snap = await db.collection('households').doc(hid).collection('transactions')
    .where('date', '>=', `${month}-01`).where('date', '<=', `${month}-31`).get();
  return snap.docs
    .filter((d) => d.get('type') === 'cheltuiala' && d.get('category_id') === categoryId)
    .reduce((s, d) => s + Number(d.get('amount') || 0), 0);
}

/** Alertele de buget: pornește la fiecare tranzacție adăugată sau modificată. */
export const budgetAlerts = onDocumentWritten('households/{hid}/transactions/{txId}', async (event) => {
  const tx = event.data?.after.data();
  if (!tx || tx['type'] !== 'cheltuiala') return; // ștergere sau venit: nimic de verificat
  const today = todayInRomania();
  const month = today.slice(0, 7);
  if (String(tx['date']).slice(0, 7) !== month) return; // anunțăm doar pentru luna în curs

  const hid = event.params.hid;
  const categoryId = String(tx['category_id']);
  const household = db.collection('households').doc(hid);
  const budget = await household.collection('budgets').doc(categoryId).get();
  const limit = Number(budget.get('amount') || 0);
  if (!limit) return; // categoria nu are buget

  const spent = await spentInMonth(hid, categoryId, month);
  const reached = reachedThresholds(spent, limit);
  if (!reached.length) return;
  const threshold = reached[reached.length - 1]; // cel mai mare prag atins

  // create() eșuează dacă documentul există deja: așa nu trimitem aceeași alertă de două ori,
  // nici când două tranzacții se salvează în același timp.
  try {
    await household.collection('alerts').doc(`${month}_${categoryId}_${threshold}`).create({ spent, limit, created_at: Date.now() });
    if (threshold === 100) {
      // Dacă bugetul a sărit direct peste 100%, nu mai trimitem ulterior și alerta de 85%.
      await household.collection('alerts').doc(`${month}_${categoryId}_85`).set({ spent, limit, created_at: Date.now() });
    }
  } catch {
    return; // alerta a fost deja trimisă luna asta
  }

  const category = await household.collection('categories').doc(categoryId).get();
  const text = budgetAlert(String(category.get('name') ?? 'Categorie'), spent, limit, threshold, today);
  const sent = await notifyHousehold(hid, 'budget', { ...text, link: '/bugete' });
  logger.info('Alertă de buget', { hid, categoryId, threshold, sent });
});

/** Mementourile pentru plățile recurente: în fiecare zi la 08:00, ora României. */
export const dailyReminders = onSchedule({ schedule: '0 8 * * *', timeZone: 'Europe/Bucharest' }, async () => {
  const today = todayInRomania();
  const households = await db.collection('households').get();
  for (const h of households.docs) {
    const recurring = await h.ref.collection('recurring').where('active', '==', true).get();
    const items = dueToday(recurring.docs.map((d) => ({ ...(d.data() as RecurringLite), category_id: String(d.get('category_id')) })), today);
    if (!items.length) continue;
    const named = await Promise.all(items.map(async (r) => {
      const c = await h.ref.collection('categories').doc(r.category_id).get();
      return { amount: r.amount, description: r.description ?? '', category: String(c.get('name') ?? '') };
    }));
    const sent = await notifyHousehold(h.id, 'recurring', { ...recurringReminder(named), link: '/tranzactii' });
    logger.info('Memento recurente', { hid: h.id, count: items.length, sent });
  }
});

/** Rezumatul lunii trecute: pe 1 ale fiecărei luni, la 09:00, ora României. */
export const monthlySummaryJob = onSchedule({ schedule: '0 9 1 * *', timeZone: 'Europe/Bucharest' }, async () => {
  const month = previousMonth(todayInRomania().slice(0, 7));
  const households = await db.collection('households').get();
  for (const h of households.docs) {
    const txs = await h.ref.collection('transactions').where('date', '>=', `${month}-01`).where('date', '<=', `${month}-31`).get();
    if (txs.empty) continue; // familia n-a folosit aplicația luna trecută
    const categories = await h.ref.collection('categories').get();
    const grp = new Map(categories.docs.map((c) => [c.id, c.get('grp') as string | null]));
    let income = 0, consumption = 0, saved = 0;
    for (const t of txs.docs) {
      const amount = Number(t.get('amount') || 0);
      if (t.get('type') === 'venit') income += amount;
      else if (grp.get(t.get('category_id')) === 'economii') saved += amount;
      else consumption += amount;
    }
    const sent = await notifyHousehold(h.id, 'monthly', { ...monthlySummary(month, income, consumption, saved), link: '/rapoarte' });
    logger.info('Rezumat lunar', { hid: h.id, month, sent });
  }
});

/** Notificarea de test, cerută din Setări: merge doar pe dispozitivele celui care a apăsat. */
export const sendTestNotification = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Trebuie să fiți autentificat.');
  const uidByToken = new Map((await tokensOf(uid)).map((t) => [t, uid] as [string, string]));
  if (!uidByToken.size) throw new HttpsError('failed-precondition', 'Nu aveți niciun dispozitiv cu notificările pornite.');
  // Așteptăm 5 secunde: pe telefon, utilizatorul are timp să iasă din aplicație și vede bannerul sus.
  await new Promise((resolve) => setTimeout(resolve, 5000));
  const sent = await sendToTokens(uidByToken, {
    title: 'Pușculița: notificările funcționează',
    body: 'Așa veți afla când un buget se apropie de limită sau când e ziua unei plăți.',
    link: '/setari',
  });
  logger.info('Notificare de test', { uid, devices: uidByToken.size, sent });
  return { sent };
});
