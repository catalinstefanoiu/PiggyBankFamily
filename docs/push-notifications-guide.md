# Push notifications with Firebase Cloud Messaging: implementation guide

This guide describes how push notifications were built in **Pușculița** (Angular PWA + Firebase), so the same setup can be reused in another project. It covers:
- what to configure in Firebase;
- the client code;
- the Cloud Functions that send the notifications;
- the security rules;
- the problems we hit, especially on iPhone, and how we fixed them.

> Stack used: Angular 22 (standalone, signals) with `@angular/service-worker`, Firebase JS SDK 13, Cloud Functions 2nd gen (`firebase-functions` 7, `firebase-admin` 14, Node 22), Firestore in `eur3`, functions in `europe-west1`.

---

## 1. Architecture

```
 Browser / installed PWA                     Google servers
 ───────────────────────                     ───────────────────────────────
 Settings → "Enable on this device"
   │ Notification.requestPermission()
   │ getToken(messaging, { vapidKey,
   │          serviceWorkerRegistration })   ← FCM gives a device token
   ▼
 Firestore: users/{uid}/devices/{token}  ──►  Cloud Functions read the tokens
            users/{uid}/settings/notifications (which kinds the user wants)
                                              │
 Firestore trigger / schedule / callable ─────┤
                                              ▼
                                   admin.messaging().sendEachForMulticast()
                                              │
                         FCM ──► Apple / Google / Mozilla push service
                                              │
 ngsw-worker.js (Angular service worker) ◄────┘  shows the notification
   notificationclick → opens the page from onActionClick
```

The main ideas:
- **The client only registers devices.** It never sends notifications. All sending happens in Cloud Functions with the Admin SDK.
- **One token per device**, stored under its user. A user can have many devices.
- **Preferences are per user**, shared by all their devices. **The on/off switch is per device.**
- **The notification is shown by the app's own service worker** (Angular `ngsw-worker.js`). Don't add a second service worker: see section 7, it's the iPhone fix.

---

## 2. Firebase setup (one time)

1. **Blaze plan.** Cloud Functions require it. Firebase Console → bottom-left plan → *Upgrade* → link a billing account.
   - Free quotas stay: 2M function calls a month, 3 Cloud Scheduler jobs free. For a small app the real cost is about 0.
   - ⚠️ If the project uses the **Gemini Developer API** through Firebase AI Logic, the console warns that linking billing may block it until extra billing setup is done. Check the AI feature after the upgrade.
2. **Budget alert.** Google Cloud Console → Billing → *Budgets & caps* → *Create* (for example 5–8 USD a month, email alerts at 50/90/100%). Don't set a *spend cap* unless you accept that services get paused when it's reached.
3. **VAPID key (Web Push certificate).** Firebase Console → ⚙️ Project settings → **Cloud Messaging** tab → *Web configuration* → *Web Push certificates* → **Generate key pair**. Copy the public key. It is **not secret**; it goes into the client config. Direct link: `https://console.firebase.google.com/project/<PROJECT_ID>/settings/cloudmessaging`.
   - Make sure **Firebase Cloud Messaging API (V1)** is enabled on the same page.
4. **Find the Firestore location**, so functions can be deployed next to it:
   ```bash
   npx firebase firestore:databases:get "(default)" --project <PROJECT_ID>
   ```
   Firestore triggers must run in a region compatible with the database: `eur3` → `europe-west1`, `nam5` → `us-central1`.

---

## 3. Project layout

```
firebase.json                 functions codebase + predeploy build
firestore.rules               rules for devices, settings, alerts
functions/
  package.json                firebase-admin, firebase-functions, typescript, tsx
  tsconfig.json               commonjs, outDir lib, rootDir src
  src/notify.ts               PURE logic: thresholds, dates, notification texts (unit-tested)
  src/index.ts                the functions: Firestore trigger, 2 schedules, 1 callable
  test/notify.test.ts         node:test + tsx
client/src/app/
  core/firebase.config.ts     export const VAPID_KEY = '...'
  core/notifications.service.ts   permission, token, devices, preferences, test
  shared/notifications-card.component.ts   UI card in Settings
```

`firebase.json`:

```json
{
  "functions": [
    {
      "source": "functions",
      "codebase": "default",
      "runtime": "nodejs22",
      "ignore": ["node_modules", ".git", "test", "*.log"],
      "predeploy": ["npm --prefix \"$RESOURCE_DIR\" run build"]
    }
  ],
  "firestore": { "rules": "firestore.rules", "indexes": "firestore.indexes.json" },
  "hosting": { "...": "unchanged" }
}
```

`functions/package.json`:

```json
{
  "main": "lib/index.js",
  "engines": { "node": "22" },
  "scripts": { "build": "tsc", "test": "tsx --test test/notify.test.ts" },
  "dependencies": { "firebase-admin": "^14.6.0", "firebase-functions": "^7.4.0" },
  "devDependencies": { "tsx": "^4.20.0", "typescript": "~5.9.0" }
}
```

---

## 4. Data model in Firestore

| Path | Written by | Content |
|---|---|---|
| `users/{uid}/devices/{token}` | the client (owner only) | `{ token, platform: 'android' \| 'ios' \| 'desktop', created_at }`. The document id **is** the token, so the same device never appears twice. |
| `users/{uid}/settings/notifications` | the client (owner only) | `{ budget: bool, recurring: bool, monthly: bool }`. A missing field means **on**. |
| `households/{hid}/alerts/{YYYY-MM_categoryId_threshold}` | Cloud Functions only | Records which alerts were already sent, so the same one is never sent twice. |

Security rules (inside `match /users/{uid}`):

```
match /devices/{token} {
  allow read, delete: if signedIn() && request.auth.uid == uid;
  allow create, update: if signedIn() && request.auth.uid == uid
    && request.resource.data.keys().hasOnly(['token', 'platform', 'created_at'])
    && request.resource.data.token == token
    && request.resource.data.platform in ['android', 'ios', 'desktop'];
}

match /settings/{docId} {
  allow read: if signedIn() && request.auth.uid == uid;
  allow create, update: if signedIn() && request.auth.uid == uid && docId == 'notifications'
    && request.resource.data.keys().hasOnly(['budget', 'recurring', 'monthly'])
    && request.resource.data.values().hasOnly([true, false]);
  allow delete: if false;
}
```

And inside the household:

```
match /alerts/{id} { allow read, write: if false; }   // Admin SDK bypasses rules
```

Even other members of the same family can't read someone's device tokens. This is covered by a rules unit test.

---

## 5. Client

### 5.1 Config

```ts
// core/firebase.config.ts
export const VAPID_KEY = 'B...';   // Web Push certificate public key (not secret)
```

### 5.2 Service: `notifications.service.ts`

What it does:

1. **Checks whether notifications can work here** before showing the switch (`findBlocker()`):
   - running on the emulators (they have no FCM);
   - missing VAPID key;
   - **iPhone/iPad not installed as a PWA**: `!matchMedia('(display-mode: standalone)').matches`. Web push on iOS works only from the Home Screen app, on iOS 16.4+;
   - browser not supported: `!('serviceWorker' in navigator) || !(await isSupported())`;
   - permission already `denied`.
2. **Enable**, always from a user click, because browsers require it:
   ```ts
   const permission = await Notification.requestPermission();
   if (permission !== 'granted') throw new AppError('...');
   const registration = await this.appWorker();             // the ngsw-worker registration
   const token = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: registration });
   await setDoc(doc(db, 'users', uid, 'devices', token), { token, platform, created_at: Date.now() });
   localStorage.setItem(TOKEN_KEY, token);                   // remembers "on" for THIS device
   ```
3. **Use the app's own service worker**:
   ```ts
   private async appWorker(): Promise<ServiceWorkerRegistration> {
     // remove the old separate push worker from earlier versions (see section 7)
     const old = await navigator.serviceWorker.getRegistration('/firebase-cloud-messaging-push-scope');
     if (old && old.scope.endsWith('/firebase-cloud-messaging-push-scope')) await old.unregister();
     const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new AppError('...')), 15000));
     return Promise.race([navigator.serviceWorker.ready, timeout]);
   }
   ```
   `navigator.serviceWorker.ready` resolves with the root registration, which is `ngsw-worker.js` in production. Angular registers it with `registerWhenStable:30000`, hence the timeout.
4. **Disable**: delete the device doc, `deleteToken(getMessaging(app))` inside a try/catch, then clear `localStorage`.
5. **Preferences**: `onSnapshot` on `users/{uid}/settings/notifications`, and `setDoc(..., { [kind]: on }, { merge: true })` when a switch changes.
6. **Test button**, two steps that tell you where a problem is:
   - `showLocalTest()`: `registration.showNotification(...)` straight from the device, no server. Shows whether the device **can display** notifications at all;
   - `sendTest()`: `httpsCallable(getFunctions(app, 'europe-west1'), 'sendTestNotification')`. Shows whether the device **receives** server pushes.

### 5.3 UI card

`shared/notifications-card.component.ts`, placed in Settings:
- a short explanation for each blocker (emulator, config, iphone, browser, denied);
- the **"On this device"** switch. If enabling fails, set `ev.source.checked = this.n.enabled()`, otherwise the switch stays "on" while nothing was registered;
- a "Send a test notification" button, shown only when enabled. The toast says *"The server notification arrives in 5 seconds. Leave the app now or lock the screen."*;
- one switch per notification kind (the preferences).

---

## 6. Cloud Functions

### 6.1 Pure logic in `src/notify.ts` (no Firebase imports, easy to test)

- `todayInRomania(now)` → `'YYYY-MM-DD'` in the user's time zone. The servers run on UTC, so 23:30 UTC on 31.12 is already 01.01 in Romania. The trick is `toLocaleDateString('sv-SE', { timeZone })`.
- `reachedThresholds(spent, limit)` → `[85]`, `[85, 100]` and so on.
- `dueToday(items, today)` → recurring items due today and not yet generated this month. Day 31 falls on the last day of shorter months.
- Text builders: `budgetAlert`, `recurringReminder` (groups several payments into one notification), `monthlySummary`.
- 5 unit tests with `node:test`.

### 6.2 Sending, the important part

```ts
setGlobalOptions({ region: 'europe-west1', maxInstances: 3 });   // cost safety

async function sendToTokens(uidByToken: Map<string, string>, msg: { title: string; body: string; link: string }) {
  const tokens = [...uidByToken.keys()];
  if (!tokens.length) return 0;
  const res = await getMessaging().sendEachForMulticast({
    tokens,
    data: { title: msg.title, body: msg.body, link: msg.link },
    webpush: {
      headers: { Urgency: 'high', TTL: String(24 * 3600) },
      notification: {                         // REQUIRED: ngsw-worker only shows payloads with notification.title
        title: msg.title,
        body: msg.body,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        lang: 'ro',
        // Angular SW click handling: open or focus the app on this page
        data: { onActionClick: { default: { operation: 'navigateLastFocusedOrOpen', url: msg.link } } },
      },
    },
  });
  // clean up dead tokens (app uninstalled, permission revoked)
  res.responses.forEach((r, i) => {
    const code = r.error?.code ?? '';
    if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
      db.collection('users').doc(uidByToken.get(tokens[i])!).collection('devices').doc(tokens[i]).delete();
    }
  });
  return res.successCount;
}
```

`notifyHousehold(hid, kind, msg)` loads the users of the household (`where('householdId', '==', hid)`), skips anyone whose `settings/notifications[kind] === false`, collects every device token, and calls `sendToTokens`.

### 6.3 The four functions

| Function | Trigger | What it does |
|---|---|---|
| `budgetAlerts` | `onDocumentWritten('households/{hid}/transactions/{txId}')` | Only for expenses in the **current month**. Sums the category's spending this month: the query filters by date range only, and the category is filtered in memory, so no composite index is needed. Compares it with the budget and, at the highest threshold reached, **creates** `alerts/{month}_{cat}_{threshold}`. `create()` fails if the doc exists, which deduplicates atomically, even when two writes happen at once. When it jumps straight to 100%, it also marks 85% as sent. |
| `dailyReminders` | `onSchedule({ schedule: '0 8 * * *', timeZone: 'Europe/Bucharest' })` | For each household, the active recurring templates due today → one grouped reminder. Iterates households instead of using a collection-group query, which would need an index exemption. |
| `monthlySummaryJob` | `onSchedule({ schedule: '0 9 1 * *', timeZone: 'Europe/Bucharest' })` | Last month's income, spending and savings, plus the savings rate. Skips households with no transactions. |
| `sendTestNotification` | `onCall` | Requires auth. Sends only to the caller's own devices. **Waits 5 s** before sending, so on a phone the user has time to leave the app and see the banner. Logs `{ devices, sent }`. |

---

## 7. Problems we hit and their fixes, so you skip them next time

1. **First deploy of 2nd-gen functions fails** with *"Permission denied while using the Eventarc Service Agent"* or *"Build failed… unexpected error"*. This is normal: the APIs were just enabled and permissions take a few minutes to spread. **Wait 3–5 minutes and deploy again.** Answer the *cleanup policy* question with `1` day, so old container images don't pile up costs.
2. **iPhone: the server push was accepted by FCM (`successCount` = 2) but never appeared.** We had a **separate service worker** (`push-sw.js`, in scope `/firebase-cloud-messaging-push-scope`) next to Angular's `ngsw-worker.js`. iOS doesn't reliably deliver pushes to a second service worker. **Fix:**
   - subscribe through the app's main service worker (`navigator.serviceWorker.ready`);
   - let `ngsw-worker.js` show the notification. It already has `push` / `notificationclick` handlers;
   - send `webpush.notification` with `title`. Angular ignores pushes without `notification.title`;
   - for clicks, set `notification.data.onActionClick.default`, as in 6.2.
3. **After changing the service worker, existing devices keep the old subscription.** Each device has to **turn the switch off and on again** to get a new token. The code also unregisters the old push worker automatically.
4. **Users can't tell whether the PWA is running the new version.** We added:
   - a build stamp, `client/scripts/stamp-version.mjs` as a `prebuild` script, which writes `core/version.ts` with `APP_VERSION` from `package.json` plus the build date and time, shown in the sidebar footer;
   - an update prompt: `SwUpdate.versionUpdates`, on `VERSION_READY` show a snackbar *"New version available – Update"* → `location.reload()`, plus `checkForUpdate()` whenever the app becomes visible again.
5. **"Did it break on the phone or on the server?"** Use the two-step test (local notification, then server push), and read the function logs with gcloud. `firebase functions:log` is flaky and cuts output:
   ```bash
   gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="sendtestnotification"' \
     --project <PROJECT_ID> --limit 20 --format="value(timestamp,jsonPayload.message,jsonPayload.devices,jsonPayload.sent)"
   ```
6. **The switch stayed "on" after a failed enable.** `mat-slide-toggle` keeps its visual state when the bound value doesn't change, so the code resets `ev.source.checked` in `finally`.
7. **iPhone banner settings.** If the push arrives but there's no banner: iPhone Settings → Notifications → *app name* → enable *Lock Screen*, *Notification Centre*, *Banners*. Also check that a Focus / Sleep mode isn't on.
8. **Emulators**: FCM has no emulator. The card says so, and you test on the deployed app.

---

## 8. Checklist for a new project

- [ ] Blaze plan + budget alert.
- [ ] Generate the VAPID key → `VAPID_KEY` in the client config.
- [ ] Check the Firestore location → set the functions region to match.
- [ ] `functions/` folder (package.json, tsconfig, `src/index.ts`, pure logic + tests), and the `functions` entry in `firebase.json` with the predeploy build.
- [ ] Rules for `users/{uid}/devices/{token}`, `users/{uid}/settings/notifications`, and a server-only `alerts` collection, with rules tests.
- [ ] Client service: blockers, enable (click → permission → `getToken` with the **main** SW registration → save the device), disable, preferences, local + server test.
- [ ] Settings card with the per-device switch and per-kind switches.
- [ ] Send with `webpush.notification` (title, body, icon, `data.onActionClick`) plus `Urgency: high`. Delete invalid tokens.
- [ ] Deduplicate event-based alerts with `doc.create()`.
- [ ] Schedules with an explicit `timeZone`.
- [ ] Version stamp + update prompt, so testers know which build they're on.
- [ ] `npm install --prefix functions` → `npm run deploy` (retry once if Eventarc complains).
- [ ] Test on Android Chrome, desktop Chrome/Edge, and an iPhone **with the app installed to the Home Screen**.
