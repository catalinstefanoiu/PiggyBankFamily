# Asistentul cu unelte și acțiuni cu confirmare — plan de implementare

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gemini primește unelte prin care cere date exacte și propune 3 acțiuni (tranzacție, buget, contribuție), executate doar după ce utilizatorul apasă „Confirm”.

**Architecture:** Logica uneltelor stă în `logic/ai-tools.ts` și e pură (fără Angular sau Firebase), deci se poate testa. `AssistantService` rulează bucla de function calling din `firebase/ai` (maximum 5 pași) și întoarce răspunsul împreună cu propunerile. Pagina Asistent afișează propunerile ca niște carduri; „Confirm” apelează `DataService`.

**Tech Stack:** Angular 22 (signals, standalone), Firebase JS SDK 13.5 (`firebase/ai`), teste `node:test` + `tsx`.

**Spec:** `docs/superpowers/specs/2026-12-16-asistent-unelte-design.md`

## Global Constraints

- Interfață și mesaje în română cu diacritice; doar iconițe Angular Material; fără emoji; fără `alert()`/`confirm()`/`prompt()`.
- Fiecare fișier nou are un antet în română; fiecare funcție are un comentariu scurt deasupra.
- `logic/ai-tools.ts` nu importă nimic din Angular, Firebase sau `core/*.service.ts`. Tipurile se iau doar din `core/models.ts`.
- Nicio scriere în Firestore fără clic pe „Confirm”. Scrierile trec doar prin `DataService.addTransaction` / `setBudget` / `contribute`.
- Bucla de unelte are maximum **5** pași. `cautaTranzactii` întoarce maximum **30** de tranzacții, cele mai mari întâi. Sumele sunt rotunjite la 2 zecimale.
- Propuneri:
  - tranzacția nu are dată în viitor;
  - bugetul nu se pune pe o categorie de venit și nici pe categoria cu `grp === 'economii'`;
  - suma e > 0, cu excepția bugetului, unde 0 înseamnă „scoate bugetul”.
- Fără colecții sau câmpuri noi în Firestore.
- Totul trebuie să încapă la 375 px lățime.
- Proiectul nu are git: pașii de „commit” sunt înlocuiți cu rularea testelor.

## Review Focus

1. **Nume de categorie scrise altfel:** „restaurante”, „Restaurante si livrari”, „mancare în oraș”. Ordinea căutării:
   - potrivire exactă cu `norm()`;
   - altfel, o singură categorie al cărei nume normalizat conține textul;
   - altfel, `{ eroare }` cu lista categoriilor disponibile.
   - Test în Task 1.
2. **Suma trimisă ca text:** `"50"`, `"50,5"`, `"1.200 lei"` trebuie acceptate (prin `parseAmount` din `csv.ts`, după ce se scoate „lei”). Textul fără număr dă `{ eroare }`. Test în Task 2.
3. **Luna lipsă sau greșită:** dacă lipsește, se folosește `ctx.month`. Formatul greșit (`"noiembrie"`, `"2026-13"`) dă `{ eroare }`, nu o excepție. Test în Task 1.
4. **Nume de unealtă necunoscut** sau argumente care nu sunt obiect: `{ eroare }`, fără excepție. Test în Task 1.
5. **Dublu clic pe „Confirm”:** o singură scriere. Butonul se dezactivează cât timp se salvează, iar starea `salvat` îl ascunde. Se verifică manual în Task 5.

---

### Task 1: Unelte de citire în `logic/ai-tools.ts`

**Files:**
- Create: `client/src/app/logic/ai-tools.ts`
- Test: `client/tests/logic.test.ts` (bloc nou `describe('Unelte AI — citire')`)

**Interfaces:**
- Consumes: `FinData`, `monthTotals`, `budgetStatus`, `goalsWithPlan`, `round2` din `logic/finance.ts`; `norm`, `parseAmount` din `logic/csv.ts`.
- Produces:
  ```ts
  export interface ToolCtx { data: FinData; month: string; now: Date; nextId: () => string }
  export interface ToolResult { response: Record<string, unknown>; proposal?: ActionProposal }
  export function runTool(name: string, args: unknown, ctx: ToolCtx): ToolResult
  export function findCategory(data: FinData, name: string, type?: TxType): Category | { eroare: string }
  export function findMember(data: FinData, name: string): Member | { eroare: string }
  ```
  `ActionProposal` se definește în Task 2. În Task 1, numele `propune*` întorc încă eroarea pentru unealtă necunoscută.

- [ ] **Step 1: Scrie testele care pică.** Pe `dataWith(...)` cu `restaurante` 120 (2026-06-03, m1), `restaurante` 80 (2026-06-10), `alimente` 300 (2026-06-05) și `ctx = { data, month: '2026-06', now: NOW, nextId }`:
  - `runTool('cautaTranzactii', { categorie: 'restaurante' }, ctx).response` are `numar === 2`, `total === 200`, iar `tranzactii[0].suma === 120` (cele mai mari întâi);
  - `cautaTranzactii` cu `{ membru: 'ana' }` întoarce doar tranzacția lui m1;
  - `cautaTranzactii` cu `{ text: 'PIATA' }` găsește descrierea „Piața Obor” (fără diacritice și fără litere mari);
  - `totaluriLuna` cu `{}` întoarce cheltuielile de consum ale lunii 2026-06 egale cu `monthTotals(data,'2026-06').consumption`;
  - `stareBugete` întoarce un rând pe fiecare categorie cu buget, cu `limita`, `cheltuit`, `procent` și `stare`;
  - `obiective` întoarce numele obiectivelor din `data.goals`;
  - `listaCategoriiSiMembri` întoarce toate cele 25 de categorii și cei 2 membri;
  - `findCategory(data, 'Restaurante si livrari')`, `findCategory(data, 'restaurante')` și `findCategory(data, 'RESTAURANTE')` întorc toate categoria `restaurante`;
  - `findCategory(data, 'xyz')` are `eroare` care conține „nu există”;
  - `runTool('cautaTranzactii', { luna: 'noiembrie' }, ctx).response.eroare` există;
  - `runTool('nuExista', {}, ctx).response.eroare` există; `runTool('totaluriLuna', null, ctx)` nu aruncă excepție.

  Dacă `dataWith` nu permite descriere, testul cu text construiește `TxDoc`-ul direct.

- [ ] **Step 2: Rulează testele.** Comanda: `cd client && npm test`. Rezultatul așteptat: pică la import (`ai-tools` nu există).

- [ ] **Step 3: Implementează.**
  - `runTool` face un `switch` pe nume, iar fiecare unealtă e o funcție privată în fișier.
  - Luna se validează cu `/^\d{4}-(0[1-9]|1[0-2])$/`.
  - Câmpurile din răspunsuri sunt în română: `suma`, `data`, `categorie`, `membru`, `descriere`, `tip`.
  - Membrul lipsă apare ca `"comun"`.
  - Datele se afișează ca `DD.MM.YYYY`.

- [ ] **Step 4: Rulează testele din nou.** Comanda: `cd client && npm test`. Rezultatul așteptat: toate trec (cele 25 vechi + cele noi).

---

### Task 2: Unelte de propunere

**Files:**
- Modify: `client/src/app/logic/ai-tools.ts`
- Test: `client/tests/logic.test.ts` (bloc nou `describe('Unelte AI — propuneri')`)

**Interfaces:**
- Consumes: `runTool`, `findCategory`, `findMember` (Task 1).
- Produces:
  ```ts
  export type ActionProposal =
    | { id: string; kind: 'tranzactie'; title: string; summary: string;
        input: { type: TxType; amount: number; date: string; category_id: string; member_id: string | null; description: string } }
    | { id: string; kind: 'buget'; title: string; summary: string; categoryId: string; amount: number }
    | { id: string; kind: 'contributie'; title: string; summary: string; goalId: string; amount: number; memberId: string | null };
  ```
  Titlurile cardurilor: `'Tranzacție nouă'`, `'Buget nou'`, `'Contribuție la obiectiv'`.

- [ ] **Step 1: Scrie testele care pică.**
  - `propuneTranzactie` cu `{ tip: 'cheltuiala', suma: '50', categorie: 'restaurante', descriere: 'cafea' }`:
    - `response.ok === true`;
    - `proposal.kind === 'tranzactie'`;
    - `proposal.input.amount === 50`, `proposal.input.category_id === 'restaurante'`;
    - `proposal.input.date === todayIso(NOW)` (`'2026-06-15'`);
    - `proposal.summary` conține „50 lei” și „15.06.2026”.
  - Aceeași propunere cu `suma: '1.200 lei'` dă `amount === 1200`; cu `suma: 'mult'` dă `response.eroare`, fără `proposal`.
  - `propuneTranzactie` cu `tip: 'venit'` și o categorie de cheltuieli dă `eroare`; cu `data: '2026-07-01'` (în viitor) dă `eroare`.
  - `propuneBuget` cu `{ categorie: 'restaurante', suma: 600 }`, când bugetul vechi e 450: `proposal.amount === 600`, iar `summary` conține „450 lei” și „600 lei”. Cu `suma: 0` dă `ok`, iar `summary` conține „fără buget”.
  - `propuneBuget` pe `economii` și pe `salariu` dă `eroare`.
  - `propuneContributie` cu `{ obiectiv: 'fond de urgenta', suma: 200 }` dă `proposal.goalId` = id-ul obiectivului „Fond de urgență”. Un obiectiv inexistent dă `eroare` cu lista obiectivelor.
  - Două propuneri la rând primesc `id`-uri diferite (din `ctx.nextId`).

- [ ] **Step 2: Rulează testele.** Comanda: `cd client && npm test`. Rezultatul așteptat: testele noi pică.

- [ ] **Step 3: Implementează cele trei unelte.**
  - Suma: numerele se folosesc direct, textele trec prin `parseAmount(text.replace(/lei/i,'').trim())`.
  - Răspunsul de succes este exact `{ ok: true, mesaj: 'Propunerea a fost afișată; se execută doar dacă utilizatorul o confirmă.' }`.
  - Obiectivele se caută cu aceeași regulă ca în `findCategory` (exact, apoi o singură potrivire parțială).

- [ ] **Step 4: Rulează testele din nou.** Comanda: `cd client && npm test`. Rezultatul așteptat: toate trec.

---

### Task 3: Declarațiile uneltelor, promptul și tema de ajutor

**Files:**
- Modify: `client/src/app/logic/ai-tools.ts`, `client/src/app/logic/advisor.ts` (`SYSTEM_PROMPT`), `client/src/app/logic/app-guide.ts` (`TOPICS`)
- Test: `client/tests/logic.test.ts`

**Interfaces:**
- Produces: `export const AI_TOOL_DECLARATIONS: { name: string; description: string; parameters?: { type: 'object'; properties: Record<string, { type: 'string' | 'number'; description: string; enum?: string[] }>; required?: string[] } }[]`. Structura e aceeași ca `FunctionDeclaration` din `firebase/ai`; serviciul face un cast.

- [ ] **Step 1: Scrie testele care pică.**
  - `AI_TOOL_DECLARATIONS.map(d => d.name)` este exact lista celor 8 unelte: `listaCategoriiSiMembri`, `cautaTranzactii`, `totaluriLuna`, `stareBugete`, `obiective`, `propuneTranzactie`, `propuneBuget`, `propuneContributie`.
  - Fiecare nume din listă, apelat prin `runTool` cu `{}`, nu dă eroarea „Unealtă necunoscută”.
  - `SYSTEM_PROMPT` conține „unelte” și „confirm”.
  - `appHelp('ce poate face asistentul?')` nu e `null` și conține „Confirm”.

- [ ] **Step 2: Rulează testele.** Comanda: `cd client && npm test`. Rezultatul așteptat: pică.

- [ ] **Step 3: Implementează.**
  - Descrierile uneltelor, în română, spun când se folosește fiecare.
  - `tip` are `enum ['venit','cheltuiala']`; `luna` e descrisă ca „YYYY-MM”.
  - În `SYSTEM_PROMPT` se adaugă un paragraf cu trei reguli:
    1. pentru cifre detaliate folosește uneltele, nu inventa și nu aduna singur;
    2. pentru acțiuni folosește uneltele `propune…` și spune-i utilizatorului să apese „Confirm”;
    3. nu spune niciodată că ai salvat ceva.
  - Se adaugă o temă în `TOPICS`: asistentul poate căuta tranzacții și poate propune tranzacții, bugete și contribuții, care se salvează doar după „Confirm”.

- [ ] **Step 4: Rulează testele din nou.** Comanda: `cd client && npm test`. Rezultatul așteptat: toate trec.

---

### Task 4: Bucla de unelte și confirmarea în `AssistantService`

**Files:**
- Modify: `client/src/app/core/assistant.service.ts`

**Interfaces:**
- Consumes: `runTool`, `AI_TOOL_DECLARATIONS`, `ActionProposal` (Task 1–3); `DataService.addTransaction(input: TxInput)`, `setBudget(categoryId, value)`, `contribute(goalId, { amount, member_id })`.
- Produces:
  - `ChatReply` primește câmpul `proposals: ActionProposal[]` (gol pentru motorul local);
  - `async confirm(p: ActionProposal): Promise<void>` aruncă eroarea de la `DataService`, iar pagina o afișează.

- [ ] **Step 1: `askGemini` întoarce `{ text: string | null; proposals: ActionProposal[] }`.**
  - `getGenerativeModel` primește și `tools: [{ functionDeclarations: AI_TOOL_DECLARATIONS as FunctionDeclaration[] }]`.
  - Bucla:
    - `res = await chat.sendMessage(message)`;
    - cât timp `res.response.functionCalls()` are elemente și pașii sunt mai puțini de 5: rulează `runTool` pentru fiecare apel, strânge `proposal`-urile și trimite `chat.sendMessage(calls.map(c => ({ functionResponse: { name: c.name, response: r.response } })))`.
  - Dacă bucla se oprește la 5 pași fără text, răspunsul este „Nu am reușit să termin analiza; încercați o întrebare mai simplă.”
  - `ctx` folosește `this.data.finData()`, luna primită, `new Date()` și un contor local pentru id-uri.

- [ ] **Step 2: `ask()`** pune `proposals` în `ChatReply`; pe ramura motorului local trimite `proposals: []`. Salvarea istoricului rămâne la fel: doar textul.

- [ ] **Step 3: `confirm(p)`** face un `switch` pe `p.kind`:
  - `tranzactie` → `addTransaction(p.input)`;
  - `buget` → `setBudget(p.categoryId, p.amount)`;
  - `contributie` → `contribute(p.goalId, { amount: p.amount, member_id: p.memberId })`.

- [ ] **Step 4: Verifică build-ul.** Comanda: `cd client && npx ng build`. Rezultatul așteptat: fără erori de compilare.

---

### Task 5: Cardurile de propunere pe pagina Asistent

**Files:**
- Modify: `client/src/app/pages/assistant.page.ts`, `client/src/styles.scss` (secțiune nouă `/* ---- Asistent: propuneri ---- */`)

**Interfaces:**
- Consumes: `ChatReply.proposals`, `AssistantService.confirm` (Task 4).
- Produces: semnalul `proposals = signal<Map<number, ProposalView[]>>`, cu cheia = indexul mesajului asistentului. Tipul este `ProposalView = { p: ActionProposal; state: 'asteptare' | 'salvare' | 'salvat' | 'anulat' | 'eroare'; error?: string }`.

- [ ] **Step 1: Atașează propunerile la mesaj.** După `ask()`, propunerile se leagă de indexul mesajului asistentului abia adăugat.

- [ ] **Step 2: Șablonul.** Sub fiecare mesaj al asistentului, pentru fiecare `ProposalView`, se afișează:
  - un `div.proposal-card` cu iconița după tip (`receipt_long` / `account_balance_wallet` / `savings`), titlul și rezumatul;
  - în starea `asteptare` sau `eroare`: butoanele „Renunț” (`mat-button`) și „Confirm” (`mat-flat-button`, dezactivat în starea `salvare`);
  - în starea `salvat`: `check_circle` + textul „Salvat”;
  - în starea `anulat`: textul „Anulat”;
  - în starea `eroare`: mesajul din `errorMessage(err)`.

  La confirmare reușită apare toastul „Salvat.” Subtitlul paginii devine: „Întreabă orice despre bugetul familiei. Asistentul caută în datele voastre și poate propune tranzacții, bugete sau contribuții, pe care le confirmați voi.”

- [ ] **Step 3: Stilurile.**
  - `.proposal-card`: bordură 1px cu culoarea de contur din temă, colțuri rotunjite de 12px, `padding: 12px`, `margin-top: 8px`, `max-width: 100%`, `min-width: 0`.
  - Rândul de butoane: `display:flex; justify-content:flex-end; gap:8px; flex-wrap:wrap`.
  - Textul se rupe pe mai multe rânduri (`overflow-wrap:anywhere`).
  - Cardul trebuie să fie lizibil și în tema întunecată.

- [ ] **Step 4: Build și teste.** Comanda: `cd client && npx ng build && npm test`. Rezultatul așteptat: build fără erori, toate testele trec.

- [ ] **Step 5: Verificare manuală pe site-ul real** (după `npm run deploy`, făcut de utilizator), cu familia demo:
  1. „cât am cheltuit la restaurante luna asta?” dă aceeași sumă ca pagina Tranzacții filtrată pe Restaurante;
  2. „adaugă 50 lei la cafea” arată un card; după „Confirm” (cu dublu clic rapid), apare **o singură** tranzacție nouă;
  3. „Renunț” nu salvează nimic;
  4. pe un ecran de 375×812, cardul nu iese din ecran;
  5. cu internetul oprit, motorul local răspunde fără carduri.

---

### Task 6: Documentație

**Files:**
- Modify: `AGENTS.md` (§2: Blaze și Cloud Functions; §5: uneltele asistentului; §3: `logic/ai-tools.ts` în tabel), `ROADMAP.md` (etapa 1 mutată la „Făcut” cu data), `client/package.json` (versiunea `1.3.0`).

- [ ] **Step 1: Actualizează textele de mai sus.**
- [ ] **Step 2: Rulează din nou build-ul și testele.** Comanda: `cd client && npx ng build && npm test`. Rezultatul așteptat: build fără erori, toate testele trec.
