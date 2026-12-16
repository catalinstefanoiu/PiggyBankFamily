# AGENTS.md — Pușculița (PiggyBank Family)

> **Read this file first.** It is the single source of context for any AI coding agent
> (Antigravity, Claude Code, Copilot, Gemini…) working on this repository. It explains what
> the app does, how it is built, where everything lives, the rules the code must follow and
> the traps that already cost time. Keep it up to date when you change something important
> (see “Keeping this file current” at the end).
>
> **Next:** planned features, priorities and technical sketches are in **[ROADMAP.md](ROADMAP.md)**. Read it before starting new work.

---

## 1. What this project is

**Pușculița** (Romanian for “piggy bank”; Firebase project name **PiggyBank Family**) is a
family-budget web app. Members of one family record incomes and expenses together, set
monthly budgets per category and savings goals, and talk to an AI financial assistant that
answers in Romanian with sums computed from the family’s real data.

- **Academic context:** master’s course project, *RIP (TIN 2)*, Universitatea Transilvania din
  Brașov (UNITBV). Presented on **15.12.2026**. The owner is a junior developer.
- **Live site:** https://piggybank-family.web.app (Firebase Hosting, project id `piggybank-family`).
- **Cost:** Firebase **Blaze** plan since 14.12.2026 (budget alert $8/month in Google Cloud Billing).
  Needed for **Cloud Functions** (`functions/`: push notifications) and for Gemini, which on Blaze uses
  prepaid credit in Google AI Studio. Everything else still runs in the browser + Firebase managed services.
- **Language:** the whole UI, all code comments, error messages, the assistant’s answers and
  the documentation are in **Romanian with diacritics** (ă â î ș ț). The owner writes chat
  messages without diacritics; answer them in Romanian.

### The owner’s standing preferences (follow them)

1. **Beginner-friendly comments in Romanian.** Every file starts with a header comment that
   says what the file is and what it is for. Every function / method has a short comment
   above it. Non-obvious lines get a short trailing comment. Don’t remove existing comments.
2. **Icons only from Angular Material** (`<mat-icon>` with Material Symbols names such as
   `shopping_cart`). **No emoji** anywhere in the UI or the assistant’s answers.
3. **Phone first.** The owner uses the app on an iPhone (Safari, installed as PWA). Every
   screen must work at **375 px** width with no horizontal scrolling.
4. **Keep costs near zero.** The project is on Blaze, but don’t add paid services without asking.
5. Keep the app **in Romanian**; English only for this file and English documentation.

---

## 2. Tech stack

| Layer | Technology | Notes |
|---|---|---|
| Language | TypeScript ~6.0 | strict |
| Frontend | Angular 22 | standalone components, **signals** (`signal`, `computed`, `effect`), `input()`/`output()`, zoneless change detection, lazy routes, functional `authGuard` |
| UI kit | Angular Material 22 (Material 3 theme) | primary teal `#0f766e`, accent orange `#f47230`; light + dark theme |
| Icons | `material-symbols` (Rounded), bundled locally | works offline |
| Charts | Chart.js 4 | wrapper in `shared/chart.component.ts` |
| Auth | Firebase Authentication | **Google** sign-in + e-mail/password |
| Database | Cloud Firestore | persistent local cache (offline), real-time `onSnapshot` |
| AI | Firebase AI Logic → **Gemini Developer API**, model `gemini-4-hydrogen` | free tier; local rule engine as fallback |
| Hosting | Firebase Hosting | SPA rewrite to `index.html` |
| PWA | `@angular/service-worker`, `manifest.webmanifest` | installable, offline |
| Tests | `node:test` run with `tsx`; `@firebase/rules-unit-testing` | logic tests + security-rules tests |
| Local dev | Firebase Emulator Suite (Auth 9099, Firestore 8080, UI 4000) | needs **Java 21** |

There is **no own backend** (the old Express/SQLite `server/` folder was deleted on purpose).
The “backend” is Firebase: Authentication checks passwords, Firestore stores data and
**`firestore.rules`** enforce security on Google’s servers for every read/write.

---

## 3. Repository layout

```
pusculita/
├── AGENTS.md                ← this file
├── ROADMAP.md               ← planned features (read after this file)
├── README.md                ← user-facing readme (Romanian)
├── package.json             ← root scripts (setup, dev:local, test, test:rules, deploy)
├── firebase.json            ← hosting, rules, emulator ports
├── .firebaserc              ← default project: piggybank-family
├── firestore.rules          ← SECURITY RULES (the real backend logic)
├── firestore.indexes.json
├── docs/                    ← Romanian documentation (docx/pdf) + screenshots/
└── client/                  ← the Angular app
    ├── package.json         ← client scripts (start, build, test, test:rules)
    ├── angular.json
    ├── ngsw-config.json     ← service worker caching
    ├── public/              ← icons, manifest.webmanifest
    ├── tests/
    │   ├── logic.test.ts    ← pure logic tests (25)
    │   └── rules.test.ts    ← Firestore rules tests (11), need the emulator
    └── src/
        ├── index.html, main.ts
        ├── styles.scss      ← ALL global styles (layout, mobile breakpoints, tour, icons)
        ├── _theme-colors.scss
        └── app/
            ├── app.ts, app.config.ts, app.routes.ts
            ├── core/        ← services + Firebase wiring
            ├── logic/       ← PURE TypeScript (no Angular, no Firebase) → unit-tested
            ├── layout/      ← shell (sidebar, top bar, bottom nav on phone)
            ├── pages/       ← the 9 screens
            └── shared/      ← reusable components
```

### `core/`

| File | Responsibility |
|---|---|
| `firebase.config.ts` | `firebaseConfig` of project `piggybank-family`, `GEMINI_MODEL`, `APP_CHECK_SITE_KEY` (empty). The apiKey is **not a secret** (it ships to every browser). `authDomain` is **`piggybank-family.web.app`** on purpose (see traps). |
| `firebase.ts` | Initializes app, Auth (`languageCode = 'ro'`), Firestore with `persistentLocalCache` + multi-tab; connects to emulators when `USING_EMULATORS`; optional App Check. |
| `auth.service.ts` | Sign-in (e-mail, **Google popup on desktop / redirect on phones**), register (new family or invite code), password reset, profile + household signals, `authGuard`. |
| `data.service.ts` | Listens to all family sub-collections (signals), does **all writes** with validation: transactions, CSV import, budgets, goals, contributions, members, categories, recurring templates, merchant rules, invite code, demo data, `clearAllData`, `resetEverything`, backup export/import. |
| `assistant.service.ts` | Chat with Gemini (lazy-loaded `firebase/ai`) **with tools** (function calling, max 5 steps), fallback to local engine, history in `users/{uid}/chat`, `confirm(proposal)` executes an AI proposal through `DataService`, `clearHistory()`. |
| `state.service.ts` | `MonthService` (selected month, can’t go into the future), `ThemeService` (dark mode, saved in localStorage), toast service. |
| `models.ts` | All TypeScript interfaces (Firestore docs + computed view models). |
| `format.ts` | Romanian formatting (lei, dates `13.12.2026`, percentages), pipes, labels (`GRP_LABEL`, `GOAL_KIND_LABEL`, `GOAL_KIND_ICON`), chart palette `SERIES`. |
| `errors.ts` | `AppError` + maps Firebase error codes to Romanian messages. |
| `material.ts` | Material date adapter / paginator in Romanian. |

### `logic/` (pure, tested — put business logic here, not in components)

| File | Responsibility |
|---|---|
| `finance.ts` | Month bounds, monthly totals (needs / wants / savings), 6-month trend, **3-complete-month window averages**, 50/30/20 rule, budget status + end-of-month projection, budget suggestions, member stats, goals plan, recurring helpers, subscriptions detection, automatic **insights**, overview, monthly report. |
| `advisor.ts` | Local assistant engine: intent detection by regex on text without diacritics (11 financial intents), answers built from real numbers; `SYSTEM_PROMPT` for Gemini; `buildContext`, `snapshotForLLM` (aggregates only). |
| `ai-tools.ts` | **Assistant tools** for Gemini function calling: `AI_TOOL_DECLARATIONS` (8 tools), `runTool(name, args, ctx)`. Read tools: categories/members, transaction search (month, category, text, member; max 30, largest first), month totals, budget status, goals. Propose tools (`propuneTranzactie`, `propuneBuget`, `propuneContributie`) never write: they return an `ActionProposal` the user confirms in the chat. Name lookup without diacritics (exact, then a single partial match). |
| `app-guide.ts` | **“How do I…/Where is…”** help for the assistant: 18 topics with exact paths to buttons; `appHelp(message)` (returns `null` for money questions); `APP_GUIDE_FOR_LLM` appended to the Gemini prompt. |
| `csv.ts` | Bank-statement CSV parser (`,` or `;`, Romanian amounts `1.234,56`, dates `05.12.2026`/`2026-12-05`), category guessing by merchant keywords, merchant rules, duplicate detection, `planImport`, `exportCsv`. |
| `defaults.ts` | The **25 default categories** (incl. income `bonuri_masa` = meal vouchers, spendable only on food) (code, name, type, group, Material icon), `categoryIcon()` (converts old emoji icons to Material names), `ICON_CHOICES`, `PROTECTED_CODES`, member colors, goal kinds, `newInviteCode()` (6 chars, no 0/O/1/I). |
| `onboarding.ts` | **Quick start** estimate: `estimatePlan(input)` turns adults/children, net incomes and a few big expenses into a full monthly plan. User numbers are kept exactly; missing categories are estimated (needs scale with household size via the OECD scale, wants get what is left after needs and 20% savings, between 10% and 30% of income; estimates shrink if they don't fit; savings ≤ 20%; meal vouchers are income and the estimated food budget never drops below them). `voucherCover` shows how much of food the vouchers pay. `planTotals`, `recurringDateThisMonth`. |
| `demo.ts` | Demo family generator (3 extra members, 7 months of transactions, budgets, goals, recurring templates). |

### `pages/` (routes, all lazy-loaded; Romanian paths)

| Route | File | What the user does there |
|---|---|---|
| `/login` | `login.page.ts` | “Continuă cu Google” (main), or e-mail/password tabs “Autentificare” / “Cont nou”. First Google visit → step “Familie nouă” or “Am cod de invitație”. Forgot password. |
| `/tablou` | `dashboard.page.ts` | “Hai să pornim în 2 minute” card while the family is empty, 4 KPIs (income, consumption expenses, saved, savings rate) vs last month, insights, 50/30/20 bar, 6-month and category charts, budget progress, latest transactions, “Încarcă date demo” when empty. |
| `/tranzactii` | `transactions.page.ts` | Table (desktop) / list (phone) with filters, search, sort, paging; summary split **consumption vs savings**; add/edit/delete; **Recurente** dialog (templates + “generate this month” with checkboxes); **Importă extras CSV** with **preview** step (fix category/member per row, save merchant rules); **Exportă CSV**. `?importa=1` opens the CSV import directly, `?nou=1` the new-transaction form. |
| `/bugete` | `budgets.page.ts` | Limit per category, states OK / Aproape (≥85%) / Depășit (>100%) with icon + text, projection; **Propune bugete** (3-month average, rounded to 50 lei). |
| `/familie` | `family.page.ts` | Member cards (adults/children, birth year, color) with their income/expenses; shared expenses; add/edit/delete (members with an account can’t be deleted). |
| `/obiective` | `goals.page.ts` | Savings goals (kind icon, progress, deadline, monthly amount needed), **Adaugă bani**, **Istoric contribuții** with atomic **cancel** (decrements goal + deletes linked savings transaction); compound-interest simulator with inflation. |
| `/asistent` | `assistant.page.ts` | Chat, suggested questions, chip showing the engine (“Gemini (gemini-4-hydrogen)” or “Motor local de analiză”), “Conversație nouă”, side panel with automatic analysis. |
| `/rapoarte` | `reports.page.ts` | Month report vs previous month and 3-month average per category; print/PDF (hides chrome). On phone secondary columns are hidden. |
| `/setari` | `settings.page.ts` | Profile (display name) and theme; family name (admin); **invite code** + “Copiază codul” + regenerate (admin); accounts list; categories (new/edit/delete with **Material icon picker**, restore defaults); merchant rules; **backup JSON** export/restore; demo data; **Șterge toate datele**; **Ajutor și pornire de la zero**: start guided tour, **Pornire rapidă (buget estimat)**, **Restart total** (admin, must type `RESTART`). |

### `layout/` and `shared/`

| File | What |
|---|---|
| `layout/shell.component.ts` | Sidenav (desktop fixed, phone drawer < 900 px), top bar (month picker, “+ Tranzacție”, theme toggle, account menu with Setări / **Tur ghidat** / install / logout), **bottom nav on phone** (Acasă, Tranzacții, **+**, Bugete, Asistent), offline banner. Elements carry `data-tour="…"` attributes for the tour. Starts the tour once per user. |
| `shared/tour.component.ts` | **Guided tour**: `TourService` (`start`, `startOnce(uid)`, `forget`) + overlay with spotlight, card and arrow; 9 steps; picks the first *visible* target (desktop vs phone); keyboard ←/→/Esc. |
| `shared/onboarding.component.ts` | **“Hai să pornim în 2 minute”** quick-start dialog: `OnboardingService` (`start`, `offerAfterTour`, `isEmpty`) + 5-step wizard (choice: few numbers / CSV import / later → family → incomes → big expenses → editable preview with “estimat” vs “de la dvs.” tags and totals). Saves through `DataService.applyOnboarding`: **budgets** for every expense, **recurring templates** for fixed user-given amounts (salaries, allowances, rent, phone, subscriptions), creates any default category the family is missing (e.g. `bonuri_masa` for older families), optionally this month’s transactions for those fixed amounts and a “Fond de urgență” goal (3 × basic needs). Estimates are **never saved as transactions**. Opens automatically when the tour closes and the family has no data. |
| `shared/transaction-form.component.ts` | Add/edit transaction dialog. |
| `shared/modal.component.ts` | `app-modal` (generic dialog) and `app-confirm` (confirmation). |
| `shared/chart.component.ts` | Chart.js wrapper + chart builders. |
| `shared/widgets.ts` | KPI tiles, insights list, 50/30/20 bar, budget progress, markdown pipe. |

---

## 4. Data model (Firestore)

All family data lives under one document, so a single rule protects it.

```
users/{uid}                       name, email, householdId, role ('admin'|'membru'), joinCode, createdAt
users/{uid}/chat/{msgId}          role ('user'|'assistant'), content, source ('gemini'|'local'), created_at   ← private per user
invites/{code}                    householdId                         ← readable only by exact code
households/{hid}                  name, currency 'RON', inviteCode, ownerUid, createdAt
households/{hid}/categories/{id}  code|null, name, type ('venit'|'cheltuiala'), grp ('nevoi'|'dorinte'|'economii'|null), icon (Material name)
households/{hid}/members/{id}     name, kind ('adult'|'copil'), birth_year, color, user_id|null
households/{hid}/transactions/{id} type, amount (>0), date 'YYYY-MM-DD', description, category_id, member_id|null, created_by, created_at
households/{hid}/budgets/{categoryId}  amount                         ← doc id = category id (max one per category)
households/{hid}/goals/{id}       name, kind, target_amount, saved_amount, deadline|null
households/{hid}/contributions/{id} goal_id, member_id, transaction_id|null, amount, date, note
households/{hid}/recurring/{id}   type, amount, day (1..31), category_id, member_id, description, active, last_generated_month 'YYYY-MM'|null
households/{hid}/rules/{id}       keyword (normalized), type, category_id      ← CSV merchant → category rules
```

Design decisions worth knowing:

- Amounts are always **positive**; `type` says in or out.
- Dates are strings `YYYY-MM-DD` (sortable, easy to group by month).
- Field names inside sub-collections are **snake_case**; top-level `users`/`households` use camelCase. Keep that.
- Multi-document operations use **`writeBatch`** (atomic): registration (household + invite + profile + 24 categories + first member), contributions, CSV import, reset. `commitInChunks` splits into ≤ 400–500 ops per batch.
- Goal `saved_amount` changes with **`increment()`** so two people contributing at once don’t overwrite each other.
- Savings (category `economii`, group `economii`) are **not consumption**: dashboards show “Cheltuieli consum” and “Economii” separately.
- Deleting a member keeps their transactions (they become shared, `member_id: null`).
- The month window for analysis = average of the **last 3 complete months** (current month is partial).

### Security rules (`firestore.rules`) in one paragraph

Helpers: `signedIn()`, `isMember(hid)` (the user’s profile has that `householdId`),
`isMemberAfter`/`isAdminAfter` (checks state *after* the batch, used during registration),
`isAdmin(hid)`, `textBetween`, `money`, `validTransaction()`. A user creates their profile once;
an admin profile must be created in the same batch as a household they own, a member profile
must carry a `joinCode` that maps to that household. Only the admin renames the household or
changes the invite code. Transactions need positive amount, valid date, allowed fields, and
`created_by == auth.uid`. Members linked to an account can’t be deleted. Chat is readable and
deletable only by its owner. **Any new collection or field must be added to the rules and to
`client/tests/rules.test.ts`, otherwise writes fail in production with “Missing or insufficient permissions”.**

---

## 5. The AI assistant

Flow for each question (`assistant.service.ts`):

1. `buildContext()` computes the family’s figures in the browser (last 3 complete months, categories, budgets, goals, members).
2. If connected to the **real** project and online → Gemini via Firebase AI Logic
   (`getAI(app, { backend: new GoogleAIBackend() })`, model `GEMINI_MODEL`). The system
   instruction = `SYSTEM_PROMPT` (+ `APP_GUIDE_FOR_LLM`) + a JSON **snapshot of aggregates
   only** (no e-mails, no account names, no transaction descriptions). Last 12 messages are sent as history.
3. On any error (offline, quota, emulator mode) → **local engine** `localAnswer()` + a notice explaining why.
4. Both messages are saved in `users/{uid}/chat`.

**Tools (since 16.12.2026, `logic/ai-tools.ts`).** Gemini gets 8 function declarations. When it calls one,
`AssistantService` runs `runTool` on `DataService.finData()` in the browser and sends the result back
(max 5 rounds). Read tools give exact figures; `cautaTranzactii` also sends the **descriptions** of the
matching transactions (approved by the owner; e-mails are never sent). Propose tools only return an
`ActionProposal`; the Assistant page shows it as a card with **Confirm** / **Renunț** and only
**Confirm** writes (`addTransaction`, `setBudget`, `contribute`). Proposals live in memory only (lost on reload).
The local engine has no tools and no proposals. Next step (ROADMAP §5.4, stage 2): move this to a Cloud
Function with Genkit and split it into several agents.

Local engine order: `appHelp()` first (questions about using the app, works even with no data)
→ “no data yet” message → financial intent (`invest`, `emergency`, `subscriptions`,
`savingsTarget`, `reduce`, `overspend`, `budget`, `members`, `goals`, `summary`, `greeting`).
Rules for answers: Romanian, ≤ 200 words, concrete lei figures, **no specific financial
products recommended**, investment info is educational with a disclaimer, **no emoji**.

When you add a feature, **add a topic to `logic/app-guide.ts`** so the assistant can explain
where it is, and a test in `logic.test.ts`.

---

## 6. Feature list (current state)

- Accounts: Google sign-in, e-mail/password, password reset e-mail (in Romanian), session kept on device.
- Families: create a family (creator = admin) or join with a 6-char invite code; copy code; regenerate code.
- Members with or without account (children), colors, birth year; per-member stats.
- Transactions: CRUD, filters, search, sort, paging, phone list view; consumption vs savings split.
- Recurring transactions: templates + monthly generation with review checkboxes.
- CSV bank statement import with preview/edit per row, duplicate skipping, merchant rules; CSV export.
- Budgets per category with states and month-end projection; automatic budget proposals.
- Goals, contributions, contribution history with cancel; compound interest + inflation simulator.
- Dashboard with KPIs, insights (critical / warning / tip / good with yearly savings potential), charts.
- Monthly report with print-to-PDF.
- AI assistant (Gemini + local fallback) that also explains how to use the app.
- Guided tour (auto once per user, restart from account menu or Settings).
- Quick start: a few numbers → estimated monthly budgets + recurring templates, previewed and editable before saving; offered after the tour for empty families.
- Settings: profile name, dark mode, categories with Material icon picker, rules, backup JSON export/restore,
  demo data, clear data, **Restart total** (also clears the assistant conversation and shows the tour again).
- PWA: installable, offline (service worker + Firestore cache), offline banner, safe-area insets.
- Responsive: sidebar → drawer + bottom nav under 900 px; everything fits 375 px.

---

## 7. How to run, test and deploy

Requirements: **Node 24**, **Java 21** (for emulators; Temurin JRE installed at
`C:\Program Files\Eclipse Adoptium\jre-21...`), Git Bash or PowerShell on Windows.

```bash
npm run setup          # install root + client deps
npm run dev:local      # emulators + Angular dev server (http://localhost:4200)
npm test               # 25 logic tests (no emulator needed)
npm run test:rules     # 11 security-rules tests (starts a Firestore emulator itself)
npm run build          # production build → client/dist/client/browser
npm run deploy         # build + firebase deploy (hosting, rules, indexes)
```

**Important — local vs real data.** `firebase.config.ts` contains the real project, so
`http://localhost:4200` talks to the **real** Firebase project. To test safely open
**`http://localhost:4200/?emulator=1`** (remembered in `sessionStorage` for that tab;
`?emulator=0` turns it off). In emulator mode the login page shows “Mod local”, Gemini is
disabled (local engine answers) and Google sign-in uses the emulator’s fake account widget.

If emulators are already running, `npm run test:rules` fails with “port taken”; run instead:
`cd client && FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run test:rules`.

Quick check after any change: `npx ng build` (no errors), `npm test`, rules tests, then look
at the changed screen at **375×812** and desktop, and check the browser console is clean.

Deploying is done by the owner (`npx firebase login` is tied to their Google account).

---

## 8. UI and code conventions

- **Standalone components** with inline templates (`template:` in the `.ts` file). New control
  flow syntax (`@if`, `@for`, `@switch`). State with **signals**; derived data with `computed()`
  from `DataService` signals — pages don’t fetch on their own.
- Business rules go in `logic/` as pure functions with tests; components stay thin.
- All writes go through `DataService` (one place for validation and Firestore paths).
- Errors: throw `AppError('mesaj în română')`; show with `toast.error(errorMessage(err))`.
- Confirmations use `app-confirm` / `app-modal`, **never** `alert()`/`confirm()`/`prompt()`.
- Icons: `<mat-icon>name</mat-icon>`; category icons are stored as Material names and always
  passed through `categoryIcon()` when read (old data may contain emoji). Style classes:
  `.cat-icon` (inline in lists/options), `.tx-icon` (rounded tile), `.goal-icon`.
- Money formatting: `lei` pipe / `format.ts`, Romanian locale (`1.234,56 lei`). Dates shown `13.12.2026`.
- Status is never color-only: always icon + text (OK / Aproape / Depășit).
- **Responsive rules** (in `styles.scss`): breakpoints `max-width: 1100px`, `899px` (phone
  layout, bottom nav), `599px` (small phones). Single-column grids must use
  `minmax(0, 1fr)` (plain `1fr` grows with content and causes horizontal scroll). Card grids
  use `minmax(min(260px, 100%), 1fr)`. Inputs are 16 px on phone (prevents iOS zoom). Wide
  tables scroll inside their card (`.table-card { overflow-x: auto }`).
- Global styles live in `styles.scss`, grouped by feature with a Romanian comment header.
- Elements the tour points to have `data-tour="…"`; if you move/rename them, update `STEPS` in `tour.component.ts`.
- Don’t add dependencies without need; never add paid services.
- Comments and UI text in Romanian with diacritics; keep the existing tone (polite plural “dvs.” in UI).

---

## 9. Known traps (read before touching these areas)

1. **Google sign-in on iPhone.** `authDomain` must stay `piggybank-family.web.app` (same
   origin as the site). With `firebaseapp.com` Safari blocks the cross-site storage and shows
   “missing initial state”. Phones use `signInWithRedirect` + `getRedirectResult` (handled in
   `LoginPage.ngOnInit` → `AuthService.checkGoogleRedirect`). The Google Cloud OAuth client has
   both `https://piggybank-family.web.app/__/auth/handler` and the `firebaseapp.com` handler
   as redirect URIs. The redirect flow can’t be fully tested on the Auth emulator.
2. **In-app browsers** (WhatsApp, Instagram) break Google sign-in — users must open the link in Safari/Chrome.
3. **Horizontal overflow on phones** almost always comes from a grid column `1fr` or a
   `white-space: nowrap` element; fix with `minmax(0,1fr)` / `min-width: 0`, not by hiding overflow.
4. **Firestore rules** must be updated with every new collection/field (see §4) and deployed with `npm run deploy`.
5. **`firebase/ai` is heavy**: import `AssistantService` lazily outside the assistant page
   (Settings does `await import('../core/assistant.service')`).
6. **Batches** are limited to 500 operations — use `commitInChunks`.
7. **Service worker caching**: after a deploy, phones may show the old version until the app/tab is reopened.
8. `.firebase/` (deploy cache) and emulator `*-debug.log` files are git-ignored — don’t commit them.
9. Emulator data is not persisted between emulator restarts (create a test account again).
10. Don’t print or commit secrets; the Firebase web `apiKey` is public by design, but OAuth client secrets are not.

---

## 10. Deliverables outside the code (for context)

- `docs/Pusculita-documentatie.docx` / `.pdf` — Romanian project documentation (exported from a
  Claude Docs document). An **English Word version** is still to be made. Both must be updated with
  the features added on 14.12 (recurring, CSV preview, contribution history, backup, dark mode,
  Material icons, tour, restart, app-help in the assistant, Google sign-in, public URL).
- A slide deck and a Romanian study guide exist as Claude artifacts; the deck title slide still has a `[Numele tău]` placeholder.
- `docs/screenshots/` — screenshots used in the documentation (`emoji-vs-mat-icon.png` compares the old emoji with the Material icons).
- Course milestones: M1 analysis & architecture, M2 Firebase (auth, Firestore, rules, transactions),
  M3 Angular UI, M4 goals/reports/CSV/tests/PWA, M5 documentation & presentation.

---

## 11. Checklist for any change

- [ ] Logic in `logic/` + test in `client/tests/logic.test.ts`
- [ ] Writes in `DataService`; new collections/fields also in `firestore.rules` + `rules.test.ts`
- [ ] Romanian UI text with diacritics; Material icons only; no native dialogs
- [ ] Header comment in new files, short comment above each function
- [ ] Works at 375 px (no horizontal scroll) and on desktop; dark theme readable
- [ ] New feature → topic in `logic/app-guide.ts`; if it’s a main screen element → consider a tour step
- [ ] `npx ng build`, `npm test`, rules tests pass; console clean
- [ ] Update this file if structure, data model, commands or conventions changed

## Keeping this file current

This file was written on 14.12.2026 from the actual code. When you add a page, a collection,
a script or a convention, edit the matching section here in the same change.
