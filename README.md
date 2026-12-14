# 🐷 Pușculița — bugetul familiei, cu asistent AI

Aplicație web pentru gestionarea bugetului unei familii sau al unui cuplu: venituri și cheltuieli pe membri,
bugete lunare cu avertizări, obiective de economisire, simulator de investiții, rapoarte și un **asistent AI**
care analizează datele familiei și spune concret unde se cheltuie prea mult și ce se poate reduce.
Merge pe calculator și pe telefon, unde se poate instala ca aplicație (PWA) și funcționează și fără internet.

Proiect realizat pentru disciplina **RIP** (master, UNITBV), anul universitar 2026–2027.

## Funcționalități

| Modul | Ce face |
|---|---|
| **Conturi și familie** | Înregistrare cu „familie nouă” sau cu **cod de invitație**; resetarea parolei prin e-mail; roluri administrator / membru; membri fără cont (copii). |
| **Tranzacții** | Adăugare, modificare, ștergere, filtre (tip, categorie, membru, căutare), sortare și paginare; **import extras bancar CSV** cu încadrare automată în categorii; export CSV. |
| **Bugete** | Limită lunară pe categorie, stare *OK / Aproape / Depășit*, proiecție la final de lună, **bugete propuse automat** din media ultimelor 3 luni. |
| **Tablou de bord** | Venituri, cheltuieli, economii, rata de economisire, regula **50/30/20**, grafice pe 6 luni și pe categorii, observații automate, buton „Încarcă date demo”. |
| **Obiective și investiții** | Obiective (fond de urgență, vacanță, avans locuință…), contribuții, cât trebuie pus deoparte lunar; **simulator de dobândă compusă** cu inflație. |
| **Asistent AI** | Chat în română. Răspunde modelul **Gemini** prin Firebase AI Logic (gratuit); fără internet, un **motor local de reguli**. |
| **Rapoarte** | Comparație cu luna trecută și cu media pe 3 luni, pondere pe categorii, tipărire / PDF. |
| **Telefon (PWA)** | Bară de navigare jos, buton „+” pentru tranzacții, listă adaptată, instalare pe ecranul principal, mod offline. |

## Tehnologii

- **Interfața:** Angular 22 (componente standalone, signals), **Angular Material 22** (temă M3 proprie), Chart.js, TypeScript, service worker Angular (PWA).
- **În locul unui server propriu — Firebase (planul gratuit Spark):**
  - **Authentication** — conturi cu e-mail și parolă;
  - **Cloud Firestore** — datele familiei, sincronizate în timp real și păstrate și offline; protejate de `firestore.rules`;
  - **Hosting** — publicarea aplicației prin HTTPS;
  - **AI Logic** — modelul Gemini pentru asistent, apelat direct din browser.
- **Teste:** `node:test` — 15 teste de logică + 10 teste ale regulilor Firestore (`@firebase/rules-unit-testing`, pe emulator).

## Cerințe

- **Node.js 24**. Verificare: `node -v`
- **Java 21** sau mai nou, doar pentru emulatoarele Firebase (dezvoltare locală și testele regulilor). Verificare: `java -version`
- Un browser modern (Chrome, Edge, Firefox, Safari pe iPhone).

## Pornire locală (fără cont Firebase)

```powershell
npm run setup
```

Instalează dependențele (în rădăcină și în `client`). Apoi:

```powershell
npm run dev:local
```

Pornește **emulatoarele Firebase** (Authentication și Firestore, pe calculatorul tău) și aplicația la
**http://localhost:4200**. Interfața emulatoarelor e la http://localhost:4000.

Cât timp `apiKey` din `client/src/app/core/firebase.config.ts` e gol, aplicația folosește automat emulatoarele.
Îți faci un cont oarecare (fila „Cont nou”), apoi pe Tabloul de bord apeși **„Încarcă date demo”**:
apare familia Ionescu, cu 2 adulți, 2 copii și 6 luni de tranzacții. Pe emulatoare datele dispar la oprire.
Asistentul răspunde aici cu motorul local.

### Teste

```powershell
npm test
```

```powershell
npm run test:rules
```

Primul rulează testele de logică; al doilea pornește emulatorul Firestore și verifică regulile de securitate.

## Publicare pe Firebase (o singură dată)

1. Pe https://console.firebase.google.com creezi un proiect nou (planul Spark, gratuit).
2. **Authentication** → *Get started* → activezi **Email/Password**.
3. **Firestore Database** → *Create database* (în modul producție, o regiune din Europa).
4. **AI Logic** → *Get started* → alegi **Gemini Developer API** (gratuit).
5. *Project settings* → *Your apps* → adaugi o aplicație **Web** și copiezi `firebaseConfig`
   în `client/src/app/core/firebase.config.ts`.
6. Din folderul proiectului:

```powershell
npx firebase login
```

```powershell
npx firebase use --add
```

```powershell
npm run deploy
```

`npm run deploy` compilează aplicația și publică pe Firebase Hosting interfața, regulile și indexurile Firestore.
Adresa apare la final (de forma `https://<proiect>.web.app`).

Valorile din `firebaseConfig` nu sunt secrete: ajung oricum în browser. Datele sunt protejate de regulile din
`firestore.rules`. Opțional, `APP_CHECK_SITE_KEY` activează Firebase App Check (reCAPTCHA v3).

## Asistentul AI

Aplicația calculează în browser un rezumat al finanțelor (totaluri pe categorii pe ultimele 3 luni, bugete,
obiective, regula 50/30/20) și îl trimite modelului Gemini împreună cu întrebarea și ultimele 12 mesaje.
**Nu se trimit tranzacțiile individuale, e-mailurile sau parolele.** Fără internet, pe emulatoare sau dacă se atinge
limita gratuită, răspunde motorul local, care recunoaște 11 tipuri de întrebări. Sub fiecare răspuns scrie cine a răspuns.
Modelul se schimbă din `GEMINI_MODEL`, în `firebase.config.ts`.

## Structura proiectului

```
pusculita/
├── firebase.json            configurarea Firebase: Hosting, Firestore, emulatoare
├── firestore.rules          regulile de securitate ale bazei de date
├── firestore.indexes.json   indexurile Firestore
├── client/                  aplicația Angular 22 + Angular Material
│   ├── public/              manifestul PWA și iconițele
│   ├── ngsw-config.json     ce păstrează service worker-ul pentru modul offline
│   ├── src/app/
│   │   ├── core/            Firebase, conturi, datele familiei, asistentul, starea, formatarea
│   │   ├── logic/           calcule financiare, motorul local al asistentului, CSV, date demo
│   │   ├── layout/          meniul lateral, bara de sus și bara de jos pe telefon
│   │   ├── pages/           cele 9 ecrane
│   │   └── shared/          grafice, dialog, formularul de tranzacție, widgeturi
│   └── tests/               testele de logică și ale regulilor
└── docs/                    documentația (RO și EN), capturi de ecran
```

Fiecare fișier începe cu un comentariu în română care explică ce face, iar fiecare funcție are deasupra o explicație scurtă.

## Datele în Firestore

| Colecție | Ce păstrează |
|---|---|
| `users/{uid}` | profilul: nume, e-mail, familia, rolul; subcolecția `chat` (conversația cu asistentul) |
| `invites/{cod}` | codul de invitație → familia |
| `households/{id}` | familia: nume, monedă, administrator |
| `…/categories`, `…/members`, `…/transactions` | categoriile, membrii, veniturile și cheltuielile |
| `…/budgets`, `…/goals`, `…/contributions` | bugetele lunare, obiectivele, sumele puse deoparte |

---

*Sfaturile aplicației au scop educativ și nu înlocuiesc un consultant financiar autorizat.*
