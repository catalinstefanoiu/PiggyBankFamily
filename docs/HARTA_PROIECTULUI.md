# Harta Proiectului — Pușculița (Ghid Rapid pentru Juniori)

> Un „dicționar de buzunar” cu **toate folderele și fișierele** din proiect, explicat pe scurt în română, ca să știi oricând unde se află fiecare lucru și cum se leagă între ele.

---

## 1. Ideea principală în 30 de secunde

- **Nu există server propriu** (fără Express / Node backend). Aplicația rulează în browser (**Angular 22 + PWA**) și vorbește direct cu **Firebase** (planul gratuit **Spark**):
  - **Firebase Auth** verifică parolele și login-ul Google.
  - **Cloud Firestore** păstrează datele familiei (inclusiv **offline**, în IndexedDB).
  - **`firestore.rules`** este adevăratul „backend” — paznicul de pe serverele Google care izolează familiile și validează fiecare scriere.
  - **Firebase AI Logic (Gemini)** răspunde la întrebări din totaluri agregate, iar offline preia **motorul local**.
- **Ce este un `signal` (pe scurt)?**
  - `signal()` = o **celulă din Excel** care ține o valoare (ex. lista de tranzacții `txDocs()`).
  - `computed()` = o **formulă Excel** care se recalculează singură când se schimbă celulele și actualizează automat ecranul fără refresh.
  - `effect()` = o reacție automată (ex. redesenează graficul Chart.js).
- **De ce au paginile un singur fișier `.ts` (fără `ng g c` cu 4 fișiere)?**
  - În Angular 22 (*standalone components*), HTML-ul stă direct în `template:` din `.ts`, iar stilurile comune în `styles.scss`. Așa ai **9 fișiere** clare în `pages/` în loc de **36 de fișiere** împrăștiate.

---

## 2. Ordinea de citire (de la simplu la complet)

1. **Rădăcina** (`package.json`, `firebase.json`, `AGENTS.md`) — cum pornește proiectul și regulile lui.
2. **Forma datelor & constante** (`core/models.ts`, `logic/defaults.ts`, `core/errors.ts`, `core/format.ts`).
3. **Firebase & Paznicul** (`core/firebase.config.ts`, `core/firebase.ts`, `firestore.rules`).
4. **Creierul matematic pur** (`logic/` — fără Angular, fără Firebase, testat cu 25 de teste).
5. **Serviciile cu Signals** (`core/auth.service.ts`, `core/data.service.ts`, `core/assistant.service.ts`, `core/state.service.ts`).
6. **Pornirea Angular, Rama & Cele 9 Ecrane** (`main.ts`, `app.routes.ts`, `layout/`, `shared/`, `pages/`).

---

## 3. Ce conține fiecare folder și fișier

### `client/src/app/pages/` — Cele 9 ecrane ale aplicației
Fiecare pagină e subțire: citește `computed()` din `DataService` + `logic/finance.ts` și trimite acțiunile înapoi la `DataService`.

| Fișier | Rută | Ce face pe scurt |
|---|---|---|
| `login.page.ts` | `/login` | Autentificare Google / e-mail, resetare parolă și creare/alăturare la familie |
| `dashboard.page.ts` | `/tablou` | **Tabloul de bord**: 4 KPI-uri, bara 50/30/20, grafice, sfaturi și ultimele tranzacții |
| `transactions.page.ts` | `/tranzactii` | Lista de tranzacții, filtre, căutare, recurente și import/export CSV |
| `budgets.page.ts` | `/bugete` | Limite lunare pe categorii (OK / Aproape / Depășit) + butonul „Propune bugete” |
| `family.page.ts` | `/familie` | Membrii familiei (adulți/copii, culori) și statistici pe fiecare membru |
| `goals.page.ts` | `/obiective` | Obiective de economisire, istoric contribuții (cu anulare atomică) + simulator dobândă |
| `assistant.page.ts` | `/asistent` | Chat-ul cu Asistentul AI (Gemini online / motor local offline) + panou analiză |
| `reports.page.ts` | `/rapoarte` | Raport lunar comparativ (vs luna trecută & media pe 3 luni) + printare PDF |
| `settings.page.ts` | `/setari` | Profil, Dark Mode, cod invitație, categorii, reguli CSV, backup JSON, tur ghidat, restart |

---

### `client/src/app/core/` — Legătura cu Firebase & serviciile globale

| Fișier | Ce face pe scurt |
|---|---|
| `models.ts` | Toate interfețele TypeScript (cum arată o tranzacție, un buget, un membru etc.) |
| `firebase.config.ts` | Datele publice ale proiectului `piggybank-family` (`authDomain` setat pentru iPhone) și modelul Gemini |
| `firebase.ts` | Pornește Auth + Firestore cu cache offline (IndexedDB) și comută pe emulatoare cu `?emulator=1` |
| `auth.service.ts` | Login Google (popup PC / redirect telefon) sau e-mail, înregistrare atomică (`writeBatch`), `authGuard` |
| `data.service.ts` | **Centrul nervos**: ascultă live colecțiile familiei (`onSnapshot` → Signals) și face **toate scrierile** |
| `assistant.service.ts` | Trimite totalurile agregate la Gemini (online) sau cade pe motorul local (offline); salvează chat-ul privat |
| `state.service.ts` | `MonthService` (luna selectată), `ThemeService` (Dark/Light în `localStorage`) și notificările toast |
| `format.ts` | Formatare românească (`1.234,50 lei`, `14.12.2026`, procente), pipe-uri Angular și culori grafice |
| `errors.ts` | Clasa `AppError` și traducerea codurilor de eroare Firebase în mesaje clare în română |
| `material.ts` | Traduce calendarul (`MatDatepicker`) și paginatorul Angular Material în limba română |

---

### `client/src/app/logic/` — Creierul matematic pur (fără Angular, fără Firebase)

| Fișier | Ce face pe scurt |
|---|---|
| `finance.ts` | Totaluri lunare (consum vs economii), regula 50/30/20, media pe 3 luni complete, bugete, abonamente, sfaturi |
| `csv.ts` | Citește extrase bancare CSV, ghicește categoria după magazin, sare peste dubluri și exportă CSV |
| `onboarding.ts` | Estimează un buget lunar din câteva cifre (scala OECD + regula bonurilor de masă) |
| `advisor.ts` | Motorul AI local (11 intenții), `SYSTEM_PROMPT` și `snapshotForLLM()` (doar totaluri, fără date personale) |
| `app-guide.ts` | Cele 18 subiecte de ajutor „Cum fac… / Unde găsesc…” folosite de Asistentul AI |
| `defaults.ts` | Cele 25 de categorii implicite, `categoryIcon()` (Material Symbols) și generatorul de cod invitație |
| `demo.ts` | Generează o familie demonstrativă cu 7 luni de tranzacții pentru testare rapidă |

---

### `client/src/app/layout/` & `shared/` — Rama aplicației și piesele LEGO

| Fișier | Ce face pe scurt |
|---|---|
| `layout/shell.component.ts` | Meniul lateral pe PC, bara de sus (lună, `+ Tranzacție`, temă, cont) și bara de jos pe telefon |
| `shared/transaction-form.component.ts` | Fereastra de adăugare / editare a unei tranzacții |
| `shared/modal.component.ts` | Componentele `app-modal` și `app-confirm` (în locul `alert()`/`confirm()`) |
| `shared/chart.component.ts` | Wrapper peste Chart.js care redesenează automat graficele când se schimbă semnalele |
| `shared/widgets.ts` | Cardurile KPI, lista de sfaturi, bara 50/30/20 și barele de progres ale bugetelor |
| `shared/tour.component.ts` | Turul ghidat interactiv (9 pași cu spotlight, pornește o dată per utilizator) |
| `shared/onboarding.component.ts` | Wizard-ul de 5 pași „Hai să pornim în 2 minute” |

---

### Pornirea Angular (`client/src/`) & Testele (`client/tests/`)

| Fișier | Ce face pe scurt |
|---|---|
| `client/src/index.html` | Pagina HTML de intrare a aplicației |
| `client/src/main.ts` | Punctul de start care pornește Angular |
| `client/src/app/app.ts` | Componenta rădăcină (`<router-outlet>`) |
| `client/src/app/app.config.ts` | Configurarea aplicației (router, PWA Service Worker, Material în română) |
| `client/src/app/app.routes.ts` | Cele 9 rute lazy-loaded (`loadComponent`), protejate cu `authGuard` |
| `client/src/styles.scss` | Toate stilurile globale, Dark Mode și regulile responsive pentru telefon (`375 px`) |
| `client/src/_theme-colors.scss` | Paleta Material 3 (teal `#0f766e` + portocaliu `#f47230`) |
| `client/tests/logic.test.ts` | Cele **25 de teste automate** pe calculele din `logic/` (`npm test`) |
| `client/tests/rules.test.ts` | Cele **11 teste automate** pe securitatea din `firestore.rules` (`npm run test:rules`) |

---

### Rădăcina proiectului & configurare

| Fișier | Ce face pe scurt |
|---|---|
| `firestore.rules` | **Paznicul de pe serverele Google** (izolează familiile, validează sumele și datele) |
| `firebase.json` | Configurația Firebase Hosting (SPA rewrite), Firestore și porturile emulatoarelor |
| `.firebaserc` | Leagă proiectul local de proiectul Firebase `piggybank-family` |
| `firestore.indexes.json` | Indexurile compuse pentru interogările Firestore |
| `package.json` | Comenzile principale (`setup`, `dev:local`, `test`, `test:rules`, `build`, `deploy`) |
| `client/package.json` | Pachetele Angular, Material, Firebase SDK, Chart.js și testele |
| `client/angular.json` | Configurația compilatorului Angular CLI |
| `client/ngsw-config.json` | Regulile de cache offline pentru PWA (Service Worker) |
| `AGENTS.md` / `ROADMAP.md` / `README.md` | Manualul tehnic, ideile de viitor și ghidul de pornire |

---

## 4. Traseul unei cheltuieli reale („150 lei · Alimente”)

1. **UI (`transaction-form.component.ts`)** → apeși *Salvează* → cheamă `data.addTransaction()`.
2. **Serviciu (`core/data.service.ts`)** → validează suma și categoria, apoi trimite scrierea spre Firestore.
3. **Paznic (`firestore.rules`)** → Google verifică `isMember(hid)`, suma `> 0` și `created_by == auth.uid`.
4. **Timp real (`onSnapshot` → Signals)** → Firestore salvează (cu cache IndexedDB) și actualizează instant `txDocs()` fără refresh.
5. **Calcule & AI (`logic/finance.ts` + `logic/advisor.ts`)** → `computed()` recalculează 50/30/20 și bara de buget *Alimente*, iar Asistentul AI primește doar totalurile agregate.
