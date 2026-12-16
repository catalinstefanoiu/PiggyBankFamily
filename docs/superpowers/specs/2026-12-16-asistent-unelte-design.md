# Design: asistentul AI cu unelte și acțiuni cu confirmare

Data: 16.12.2026 · Proiect: Pușculița (PiggyBank Family) · Etapa 1 din ROADMAP.md, secțiunea 5.4

## 1. De ce

La prezentarea din 15.12.2026, profesorul a spus că asistentul e „cam limitat” și a sugerat un sistem cu
mai mulți agenți AI. Asistentul de acum:
- primește doar un rezumat cu totaluri;
- răspunde doar în text;
- nu poate face nimic în aplicație.

Etapa asta îi dă **unelte**: funcții prin care cere date exacte și prin care **propune** acțiuni. O acțiune
se execută doar după ce utilizatorul apasă „Confirm”. Este primul pas spre echipa de agenți (etapa 2, pe server,
cu Genkit). Definițiile uneltelor se refolosesc acolo.

## 2. Obiective, non-obiective, anti-obiective

**Obiective**
- Asistentul răspunde cu cifre exacte la întrebări detaliate. Exemple:
  - „cât am dat la Lidl în noiembrie?”
  - „ce tranzacții mari am avut luna asta?”
  - „cum stăm cu bugetele?”
- Asistentul poate **propune** trei acțiuni, pe care utilizatorul le confirmă:
  1. adăugarea unei tranzacții („Adaugă 50 lei la cafea, azi”);
  2. setarea bugetului unei categorii („Pune bugetul la Restaurante pe 600 lei”);
  3. o contribuție la un obiectiv („Pune 200 lei la fondul de urgență”).
- În chat, propunerea apare ca un card cu „Confirm” / „Renunț”.

**Non-obiective (nu acum)**
- Ștergeri sau modificări de tranzacții existente (varianta C, respinsă).
- Mutarea pe server, Genkit, mai mulți agenți: etapa 2.
- App Check: proiect separat, următorul.
- Păstrarea propunerilor neconfirmate după reîncărcarea paginii.
- Acțiuni în motorul local (când Gemini nu răspunde).

**Anti-obiective (eșec chiar dacă „merge”)**
- Orice scriere în baza de date fără clicul utilizatorului pe „Confirm”.
- Modelul face singur adunări în loc să folosească uneltele. Cifrele vin din cod (`logic/`), nu din AI.
- Se strică răspunsul de rezervă al motorului local sau mesajele de eroare de acum.
- Pe telefon (375 px), cardul de propunere iese din ecran.

## 3. Constrângeri

- Angular 22, Firebase JS SDK 13.5, `firebase/ai` (Firebase AI Logic, backend `GoogleAIBackend`), modelul `GEMINI_MODEL`.
- Interfață în română cu diacritice, doar iconițe Angular Material, fără emoji, fără dialoguri native.
- Comentarii în română: antet în fiecare fișier nou, comentariu scurt deasupra fiecărei funcții.
- Logica pură în `logic/`, cu teste în `client/tests/logic.test.ts`.
- Toate scrierile prin `DataService` (`addTransaction`, `setBudget`, `contribute`), deci trec prin validările existente și prin `firestore.rules`.
- Fără colecții sau câmpuri noi în Firestore, deci fără modificări în reguli.
- Proiectul nu folosește git, deci designul nu se comite.

## 4. Abordări luate în calcul

| # | Abordare | Avantaje | Dezavantaje |
|---|---|---|---|
| **1** | **Unelte în browser, cu function calling din Firebase AI Logic** (aleasă) | refolosește datele deja încărcate în `DataService` și calculele testate; fără deploy de funcții; răspuns rapid; 1–2 zile | cheia Gemini e folosită din browser (rezolvat de App Check, următorul proiect) |
| 2 | Genkit în Cloud Functions | permite mai mulți agenți; cheia stă pe server | datele trebuie recitite pe server; bibliotecă nouă; 3–4 zile; mai multe piese noi deodată |
| 3 | Fără AI pentru acțiuni (tipare de text în motorul local) | merge offline | nu e ce a cerut profesorul |

Utilizatorul a ales varianta **B** (citire + 3 acțiuni cu confirmare) și abordarea **1**, urmată mai târziu de 2.

## 5. Cum funcționează

### 5.1 Fluxul unei întrebări

1. `AssistantService.ask()` construiește contextul ca acum și pornește chatul Gemini **cu unelte declarate**.
2. Gemini poate răspunde cu unul sau mai multe apeluri de funcții. Aplicația le rulează local
   (`runTool` din `logic/ai-tools.ts`), pe `finData()` și pe luna selectată, și trimite rezultatele înapoi.
3. Bucla se repetă de **maximum 5 ori**. Dacă se depășește, se folosește textul primit până atunci sau un
   mesaj scurt de tipul „Nu am reușit să termin analiza; încercați o întrebare mai simplă.”
4. Răspunsul final (text) plus **lista de propuneri** colectate pe drum ajung la pagină.
5. Dacă Gemini nu e disponibil: motorul local răspunde, ca acum, fără unelte și fără propuneri.

### 5.2 Uneltele de citire

Toate primesc argumente simple și întorc JSON mic, cu sumele rotunjite la 2 zecimale. Calculele refolosesc
`logic/finance.ts`.

| Unealtă | Argumente | Întoarce |
|---|---|---|
| `listaCategoriiSiMembri` | – | categoriile (nume, tip, grup) și membrii (nume), ca modelul să folosească nume corecte |
| `cautaTranzactii` | `luna` (YYYY-MM, implicit luna selectată), opțional `categorie`, `text` (caută în descriere, fără diacritice și fără litere mari), `membru`, `tip` | numărul total, suma totală și cel mult 30 de tranzacții (data, sumă, tip, categorie, membru, descriere), cele mai mari întâi |
| `totaluriLuna` | `luna` | venituri, cheltuieli de consum, economii, pe categorii (din `monthTotals`) |
| `stareBugete` | `luna` | pe categorie: limită, cheltuit, procent, stare, proiecție (din `budgetStatus`) |
| `obiective` | – | obiectivele cu țintă, strâns, termen și suma lunară necesară (din `goalsWithPlan`) |

Categoriile și membrii se caută după **nume**, fără diacritice și fără litere mari. Dacă numele nu există,
unealta întoarce `{ eroare: "Categoria «X» nu există. Categorii disponibile: ..." }`, ca modelul să se corecteze.

### 5.3 Uneltele de propunere

Nu scriu nimic. Validează argumentele cu aceleași reguli ca formularele și adaugă o propunere în listă.

| Unealtă | Argumente | Validare |
|---|---|---|
| `propuneTranzactie` | `tip` (venit / cheltuială), `suma`, `categorie`, opțional `data` (implicit azi; nu în viitor), `descriere`, `membru` | categoria există și are același tip; suma > 0; data validă |
| `propuneBuget` | `categorie`, `suma` (0 = scoate bugetul) | categoria e de cheltuieli și nu e „Economii” |
| `propuneContributie` | `obiectiv` (nume), `suma`, opțional `membru` | obiectivul există; suma > 0 |

Rezultatul trimis modelului: `{ ok: true, mesaj: "Propunerea a fost afișată; se execută doar dacă utilizatorul o confirmă." }`
sau `{ eroare: "..." }`.

Fiecare propunere conține:
- un `id` local;
- tipul;
- datele **deja rezolvate** (id-uri de categorie, membru, obiectiv);
- un rezumat în română pentru card, de exemplu „Cheltuială 50 lei · Restaurante și livrări · 16.12.2026 · cafea”;
- pentru buget, și limita veche: „Restaurante: 450 lei → 600 lei”.

### 5.4 Promptul

`SYSTEM_PROMPT` primește un paragraf nou:
- pentru cifre detaliate, folosește uneltele; nu inventa sume și nu aduna singur din memorie;
- pentru acțiuni, folosește uneltele `propune...` și spune-i utilizatorului că trebuie să confirme;
- nu spune niciodată că ai salvat ceva.

Rezumatul JSON de acum (`snapshotForLLM`) rămâne. Uneltele îl completează, nu îl înlocuiesc.

### 5.5 Interfața (pagina Asistent)

Sub mesajul asistentului apare câte un card pentru fiecare propunere:

```
┌──────────────────────────────────────────────┐
│ [receipt_long]  Tranzacție nouă               │
│ Cheltuială 50 lei · Restaurante și livrări    │
│ 16.12.2026 · cafea                            │
│                     [ Renunț ]  [ Confirm ]   │
└──────────────────────────────────────────────┘
```

- Iconițe: `receipt_long` pentru tranzacție, `account_balance_wallet` pentru buget, `savings` pentru contribuție.
- Stări:
  - **în așteptare**: butoanele active;
  - **salvat**: iconiță `check_circle` + textul „Salvat”, fără butoane;
  - **anulat**: textul „Anulat”;
  - **eroare**: mesajul din `errorMessage`, iar butonul „Confirm” rămâne activ.
- „Confirm” apelează metoda potrivită din `DataService` și arată un toast de succes. Butonul e dezactivat cât timp se salvează.
- Propunerile stau doar în memorie, legate de mesaj. După reîncărcarea paginii, mesajul rămâne în istoric doar ca text.
- Pe 375 px: cardul pe toată lățimea, butoanele pe același rând, aliniate la dreapta, textul se rupe pe mai multe rânduri.

### 5.6 Confidențialitate

Până acum Gemini primea doar sume agregate. Cu uneltele, `cautaTranzactii` trimite și **descrierile**
tranzacțiilor găsite, dar doar când întrebarea are nevoie de ele.
- E-mailurile tot nu se trimit niciodată.
- Se actualizează comentariile din `advisor.ts` / `assistant.service.ts`, tema din `app-guide.ts` și textul de sub titlul paginii Asistent.

## 6. Fișiere atinse

| Fișier | Ce se schimbă |
|---|---|
| `client/src/app/logic/ai-tools.ts` (nou) | declarațiile uneltelor (schemă JSON simplă), `runTool(name, args, ctx)` pentru citire și propuneri, căutarea după nume fără diacritice, tipul `ActionProposal` |
| `client/src/app/core/assistant.service.ts` | chat cu `tools`, bucla de apeluri (max 5), întoarce `{ reply, source, notice, proposals }`, `confirm(proposal)` care apelează `DataService` |
| `client/src/app/pages/assistant.page.ts` | cardurile de propunere și stările lor |
| `client/src/app/logic/advisor.ts` | paragraful nou din `SYSTEM_PROMPT` |
| `client/src/app/logic/app-guide.ts` | temă nouă: „Ce poate face asistentul” |
| `client/src/styles.scss` | stilul `.proposal-card` |
| `client/tests/logic.test.ts` | teste pentru `runTool`: căutare, totaluri, propuneri valide și invalide, nume fără diacritice |
| `AGENTS.md`, `ROADMAP.md` | descrierea nouă a asistentului; etapa 1 mutată la „Făcut” |

## 7. Lăsat la decizia celui care implementează

- Forma exactă a schemelor pentru `firebase/ai` (`Schema` sau JSON), după API-ul din SDK-ul 13.5.
- Dacă modelul cere mai multe unelte într-un singur pas, toate se rulează și se trimit împreună.
- Textul exact al mesajelor de eroare, în stilul celor din `errors.ts`.

## 8. Cum verificăm

- `npm test`: testele noi din `logic.test.ts` trec, iar cele 25 existente rămân verzi.
- `npx ng build` fără erori.
- Manual, pe site-ul real, după deploy, cu familia demo:
  - „cât am cheltuit la restaurante luna asta?” dă suma egală cu cea din pagina Tranzacții filtrată;
  - „adaugă 50 lei la cafea” arată cardul; „Confirm” face tranzacția să apară în Tranzacții;
  - „Renunț” nu salvează nimic;
  - pe 375 px cardul încape în ecran.
- Cu internetul oprit: motorul local răspunde ca înainte, fără carduri.
