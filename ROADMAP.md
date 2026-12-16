# ROADMAP.md — Pușculița (PiggyBank Family): dezvoltări viitoare

> Planul funcțiilor de după prezentarea din 15.12.2026. Agenții AI (Antigravity, Claude Code etc.)
> citesc întâi **[AGENTS.md](AGENTS.md)** (cum e construită aplicația și regulile de cod), apoi acest fișier
> (ce urmează de făcut). Când o funcție e gata, mutați-o la „Făcut” și actualizați AGENTS.md.
>
> Reguli valabile pentru tot ce e mai jos: interfață în română cu diacritice, doar iconițe Angular Material
> (fără emoji), merge pe telefon la 375 px, comentarii în română pentru începători, logica în `logic/` cu teste,
> orice colecție sau câmp nou intră în `firestore.rules` și în `tests/rules.test.ts`.

Scris pe 14.12.2026. Ultima actualizare: 16.12.2026 (secțiunea 5: asistentul devine un sistem cu mai mulți agenți AI, la sugestia profesorului).

---

## Ordinea recomandată

| # | Funcție | De ce acum | Plan Firebase | Efort estimat |
|---|---|---|---|---|
| 1 | **Echipa de agenți AI** (coordonator + specialiști + verificator) în Cloud Functions cu Genkit | răspunsul la „asistentul e cam limitat”; secțiunea 5, etapa 2 | Blaze | 2–3 zile |
| 2 | Scanarea bonului fiscal cu Gemini (devine agentul „Contabil”) | cel mai mare efect pentru cel mai puțin efort; arată foarte bine la demonstrație | Blaze | 3–4 ore |
| 3 | **App Check** cu reCAPTCHA | Google îl forțează automat pentru AI Logic pe **21.01.2027**; fără el asistentul trece pe motorul local | Blaze | 1–2 ore |
| 4 | Conturi cu sold (inclusiv cardul de masă) + calendarul plăților | urmare firească după bonurile de masă și tranzacțiile recurente | Blaze | 1 zi |
| 5 | GitHub Actions | proiect „ca la carte”: verificare automată la fiecare modificare | gratuit | 1–2 ore |

Notificările (15.12.2026) și asistentul cu unelte (16.12.2026, etapa 1 din secțiunea 5.4) sunt gata: vezi „Făcut” la final.

Restul ideilor sunt grupate mai jos, fără ordine strictă.

---

## 1. Notificări (Firebase Cloud Messaging)

### Cost și plan
- Trimiterea notificărilor (FCM) e gratuită și pe planul Spark.
- Logica de „când trimitem” are nevoie de **Cloud Functions** (declanșate de Firestore sau programate), deci de planul **Blaze**.
- Cost estimat pentru o familie: practic 0 (Functions: 2 milioane de apeluri gratuite pe lună; Cloud Scheduler: 3 sarcini programate gratuite).
- **Obligatoriu înainte de trecerea pe Blaze:**
  - alertă de buget în Google Cloud Billing (ex. 1 $);
  - regulă de ștergere a imaginilor vechi ale funcțiilor (Artifact Registry): Firebase CLI o propune la primul deploy, se acceptă.
- iPhone: notificările web merg doar dacă aplicația e instalată pe ecranul principal (iOS 16.4+). Permisiunea se cere doar după un clic al utilizatorului.

### Notificări propuse
1. **Alertă de buget:** „Alimente: ați ajuns la 87% din buget, mai sunt 9 zile din lună.” La 85% și la 100%, câte o dată pe lună și categorie, pentru toți membrii familiei.
2. **Memento pentru plățile recurente:** „Azi e ziua chiriei (2.000 lei). O trec?” Atingerea deschide aplicația cu tranzacția pregătită (`/tranzactii?nou=1&...`).
3. **Rezumatul lunii,** pe 1 ale lunii: „Noiembrie: ați economisit 2.260 lei (20%). Cea mai mare creștere: Restaurante, +35%.”
4. **Obiective:** „Fondul de urgență a ajuns la 50%!” (praguri 25/50/75/100%).
5. **Activitatea familiei,** opțional, implicit oprită: „Ana a adăugat 450 lei la Cumpărături.”
6. **Imbold:** „N-ați mai trecut nicio cheltuială de 5 zile.”

### Schiță tehnică
- `firebase-messaging-sw.js` lângă service worker-ul Angular (sau integrat în acesta); token-ul FCM se salvează în `users/{uid}/devices/{token}` cu `created_at`, `platform`.
- Preferințe în `users/{uid}` → `notifications: { budget: true, recurring: true, monthly: true, goals: true, family: false, nudge: true }`, editabile în **Setări** → card nou „Notificări”.
- Folder nou `functions/` (TypeScript, Functions 2nd gen, regiunea `europe-west1` sau `europe-central2`):
  - `onTransactionWritten` (trigger Firestore pe `households/{hid}/transactions/{id}`): recalculează totalul categoriei pe luna tranzacției și trimite alerta dacă trece pragul; ține minte alertele trimise în `households/{hid}/alerts/{YYYY-MM_categoryId_prag}` ca să nu repete.
  - `dailyReminders` (programat zilnic la 08:00, ora României): recurente cu `day` = azi, imbold de inactivitate.
  - `monthlySummary` (programat pe 1 ale lunii la 09:00): reutilizează `monthTotals` / `computeInsights` din `client/src/app/logic/finance.ts` (codul pur se poate importa și în funcții).
- Token-urile invalide (eroare `messaging/registration-token-not-registered`) se șterg automat.
- Reguli: `users/{uid}/devices` doar pentru proprietar; `alerts` scrise doar de funcții (Admin SDK), citite de membri.
- Teste: logica pragurilor în `logic/` cu teste unitare; regulile noi în `rules.test.ts`.

### Bonus după trecerea pe Blaze
- Apelurile la Gemini mutate într-o funcție (`askAssistant`), cu limită de folosire pe utilizator și zi.
- Cloud Storage pentru poze (bonuri, garanții): pentru proiectele noi, Storage cere acum planul Blaze.

---

## 2. Mai puțină muncă manuală la introducere

| Idee | Ce face | Plan | Efort |
|---|---|---|---|
| **Scanarea bonului fiscal** | Buton „Scanează bonul” în formularul de tranzacție. Faci o poză (`<input type="file" accept="image/*" capture="environment">`), Gemini prin Firebase AI Logic primește imaginea și întoarce JSON: `{ total, merchant, date, category_code }`, iar formularul se completează. Categoria trece întâi prin regulile CSV existente (`MerchantRule`). | Spark | 3–4 ore |
| **Adăugare din text liber** | „Am dat 120 lei pe benzină la OMV” devine o tranzacție pregătită. Varianta locală (expresii regulate + `guessCategoryCode`), cu Gemini ca rezervă. | Spark | 2–3 ore |
| **Dictare vocală în română („Spune cheltuiala”)** | Buton cu iconița `mic` în formularul de tranzacție: spui „145 de lei la Lidl pe alimente” când ieși cu plasele din magazin. Folosește `Web Speech API` (`ro-RO`, nativ și gratuit în Safari/Chrome) + parserul de text liber pentru a precompleta suma, comerciantul și categoria. | Spark | ~2 ore |
| **Împărțirea unui bon mixt („Split Transaction”)** | Un singur bon de hipermarket (ex. 420 lei la Kaufland) poate fi împărțit în 2–3 categorii (280 lei *Alimente*, 90 lei *Locuință*, 50 lei *Copii*), fără să strici bugetele sau să introduci 3 tranzacții separate. La scanarea cu Gemini, AI-ul poate grupa automat produsele de pe bon pe categorii. | Spark | 3–4 ore |
| **Scurtătura pe iPhone** | Automatizarea „Tranzacție” din aplicația Scurtături (iOS 17+) pornește la fiecare plată cu Apple Pay și deschide `https://piggybank-family.web.app/tranzactii?nou=1&suma=45,90&comerciant=Kaufland`. Aplicația precompletează formularul și alege categoria din reguli; utilizatorul apasă Salvează. Trebuie suport în `transactions.page.ts` pentru `suma` și `comerciant` + o pagină de ajutor cu pașii de configurare. Pe Android ceva asemănător merge doar cu aplicații ca MacroDroid, care citesc notificările băncii. | Spark | ~1 oră |
| **Open Banking (PSD2)** | Tranzacțiile vin singure din bancă (BT, BCR, ING, BRD, Raiffeisen...), printr-un intermediar autorizat (Tink, Salt Edge, Enable Banking, GoCardless; prețurile și ofertele gratuite se verifică la momentul respectiv). | **Blaze** + backend | câteva zile |

**Ce trebuie știut despre Open Banking** (bun și pentru secțiunea „Dezvoltări viitoare” din documentație):
- **Fără intermediar e nevoie de licență:** conectarea directă la bănci cere licență de la BNR (AISP), deci se trece printr-un intermediar.
- **Cheile secrete nu pot sta în browser:** ale intermediarului rămân pe server, în Cloud Functions + Secret Manager.
- **Acordul expiră:** utilizatorul îl reconfirmă în aplicația băncii cam o dată la 180 de zile.
- **Tranzacțiile vin cu întârziere:** de la câteva minute până la o zi.
- **Bonurile de masă nu intră aici:** cardurile Edenred și Pluxee nu sunt conturi bancare, deci nu au acces Open Banking.
- **Date sensibile:** cer atenție la GDPR (ce stocăm, cât timp, ștergerea la cerere).

---

## 3. Buget și analiză

- **Conturi cu sold:** cont curent, numerar, economii, **card de masă**. Fiecare tranzacție are un `account_id` opțional; soldul = sold inițial + venituri − cheltuieli. Transferurile între conturi (ex. retragere numerar) nu sunt nici venit, nici cheltuială.
- **Calendarul plăților:** „În următoarele 7 zile: chirie 2.000 lei, Netflix 60 lei”, din tranzacțiile recurente. Card pe tabloul de bord + pagină de calendar.
- **Cheltuieli anuale împărțite pe luni:** RCA, impozite, vacanța, cadourile de Crăciun. „RCA 1.200 lei pe an = 100 lei puși deoparte lunar.”
- **Credite și datorii:** rata, dobânda, soldul rămas, data finală; plan de rambursare mai rapidă (metoda „avalanșă”: întâi dobânda cea mai mare; metoda „bulgăre de zăpadă”: întâi soldul cel mai mic).
- **Simulator românesc de rambursare anticipată (Scăderea perioadei vs Scăderea ratei):** dedicat creditelor ipotecare / de nevoi personale din România (IRCC / dobândă fixă). Arată vizual, în `logic/`, câte luni tai din credit și câți lei de dobândă economisești dacă rambursezi anticipat (ex. +1.000 lei luna aceasta cu reducerea perioadei).
- **Indicator „Bani liberi pe zi” (*Safe-to-Spend*):** calculat în `logic/finance.ts` ca `(Venituri − Recurente rămase de plătit luna asta − Ținta de economii − Cheltuit deja) ÷ Zile rămase din lună`. Arată pe Tabloul de bord o sumă zilnică clară fără griji (ex. „85 lei / zi”), care crește automat mâine dacă azi cheltui mai puțin.
- **Rebalansare inteligentă a bugetelor cu un clic:** când o categorie e depășită spre finalul lunii (ex. *Alimente* +180 lei), dar altele au surplus necheltuit (*Transport*, *Haine*), butonul „Reechilibrează bugetul lunii” propune acoperirea depășirii din surplus, păstrând bugetul total al familiei intact.
- **Detector de „scumpiri tăcute” (*Price Creep*) și inflația personală a familiei:** observație automată în `computeInsights` care compară abonamentele și utilitățile recurente cu ultimele 6 luni („Factura X a crescut de la 55 lei la 69 lei, +168 lei/an”) și măsoară evoluția coșului de *Alimente* al familiei.
- **Simulator „Ne permitem asta?”:** mini-calculator în Obiective / Asistent unde introduci o cheltuială viitoare („Concediu 4.500 lei în august” sau „Rată nouă 650 lei/lună”) și vezi instant impactul asupra regulii 50/30/20 și a Fondului de urgență.
- **Registru de garanții și expirări (RCA, ITP, Rovinietă, centrală, electrocasnice) + Export `.ics`:** atașezi o dată de expirare unei tranzacții sau unei polițe și descarci pe un clic un fișier standard `.ics` care pune alarme native în Apple Calendar / Google Calendar cu 7 zile înainte — mementouri gratuite pe telefon chiar și pe planul Spark, fără Cloud Functions.
- **Etichete:** ex. „Vacanța Grecia 2026”, ca să vezi costul total al unei excursii din toate categoriile.
- **Bugete care se reportează:** ce nu s-a cheltuit dintr-o categorie trece în luna următoare (opțional, pe categorie).
- **Raport anual:** comparație cu anul trecut, export PDF.
- **Mai multe valute:** EUR pentru vacanțe, cu conversie în lei la cursul zilei.

---

## 4. Familie și motivație

- **Bani de buzunar pentru copii:** profil de copil cu suma lunară, un obiectiv propriu („bicicletă”) și acces limitat (rol nou `copil` în reguli).
- **Provocări în familie:** „o lună fără livrări de mâncare”, serii de luni sub buget, mici insigne (iconițe Material, nu emoji).
- **Permisiuni:** un membru poate modifica doar tranzacțiile lui (`created_by`), cheltuieli private vizibile doar autorului.
- **Echilibrare echitabilă între parteneri (Proporțional cu venitul vs 50/50):** pentru cuplurile cu carduri separate și cheltuieli comune; calculează contribuția corectă a fiecăruia raportat la venitul net (ex. 60% / 40% sau 50% / 50%) și afișează pe `/familie` o singură sumă de regularizare la final de lună („Andrei îi transferă Anei 320 lei”).
- **„Ședința de buget în 3 minute” (*Monthly Wrapped* de familie):** la început de lună, o recapitulare ghidată în 4 carduri scurte (cât s-a economisit luna trecută, unde s-a făcut economie / depășire, ce cheltuieli anuale urmează și confirmarea bugetelor pe luna nouă).
- **„Mod Discret” (*Privacy Blur*) și blocare cu Face ID / amprentă:** buton `visibility_off` în bara de sus care ascunde temporar (`••• lei`) salariile și economiile totale când adaugi o cheltuială în public (autobuz, birou, casă de marcat), plus blocare biometrică opțională în PWA prin standardul gratuit `WebAuthn`.

---

## 5. Asistentul AI: de la un singur chatbot la o echipă de agenți

> Sugestia profesorului (15.12.2026): asistentul actual e „cam limitat”; direcția propusă este un
> sistem cu **mai mulți agenți AI**.

### 5.1 Ce face asistentul acum și de ce e limitat

Acum asistentul este **un singur model** (Gemini), cu **un singur prompt** și **o singură cerere** per întrebare.
Primește un rezumat JSON cu sume agregate (`snapshotForLLM`) și răspunde în text.

| Limita | Ce înseamnă pentru utilizator |
|---|---|
| **Doar vorbește, nu face nimic** | Îți spune „reduceți restaurantele”, dar nu poate seta bugetul și nici adăuga o tranzacție. |
| **Vede doar totaluri** | Nu poate răspunde la „cât am dat la Lidl în noiembrie?” sau „ce abonamente noi am?”. |
| **Un generalist pentru toate** | Același prompt pentru buget, economii, credite și ajutor în aplicație: răspunsuri generale. |
| **Doar reactiv** | Lucrează doar când îl întrebi; nu observă singur o cheltuială dublată sau o factură mai mare. |
| **Nimeni nu verifică cifrele** | Dacă modelul greșește o sumă, utilizatorul nu află. |
| **Fără memorie** | Uită preferințele familiei („vrem să strângem pentru mașină”) după 12 mesaje. |

### 5.2 Ce înseamnă „mai mulți agenți AI” (sistem multi-agent)

Un **agent** este un model AI care are **un rol**, **un set de unelte** (funcții pe care le poate apela,
de exemplu „citește tranzacțiile din noiembrie” sau „setează bugetul”) și **un obiectiv**. Decide singur
ce unealtă folosește, primește rezultatul și continuă până termină sarcina.

Un **sistem multi-agent** pune mai mulți astfel de agenți să lucreze împreună, ca o echipă. Tiparele folosite:

| Tipar | Pe scurt | La noi |
|---|---|---|
| **Coordonator + specialiști** (orchestrator / router) | Un agent primește întrebarea, o împarte și cheamă specialiștii potriviți, apoi combină răspunsurile. | „Consilierul” cheamă Analistul, Bugetarul sau Planificatorul. |
| **Unelte** (function calling / tool use) | Modelul nu ghicește cifrele: cere date exacte prin funcții. | Funcțiile din `logic/finance.ts`, deja testate. |
| **Om în buclă** (human-in-the-loop) | Agentul **propune** o acțiune; ea se execută doar după „Confirm”. | „Setez bugetul la Restaurante pe 600 lei?” → Confirm / Renunț. |
| **Verificator** (critic / reflection) | Un al doilea agent verifică răspunsul înainte să ajungă la utilizator. | Compară sumele din răspuns cu cele calculate de cod. |
| **Agenți proactivi, pe evenimente** | Pornesc singuri la un eveniment sau la o oră fixă. | La fiecare tranzacție nouă (Cloud Functions, ca alertele de buget). |
| **Memorie comună** | Agenții citesc și scriu în același loc. | Firestore: datele familiei + o colecție nouă de „memorie”. |

**Regula de aur:** calculele le face **codul** (`logic/`, cu teste), iar **AI-ul doar alege, interpretează și explică**.
Așa răspunsurile au cifre corecte, chiar dacă modelul greșește uneori la aritmetică.

### 5.3 Echipa propusă pentru Pușculița

| Agent | Rol | Unelte (funcții) | Când lucrează |
|---|---|---|---|
| **Consilierul** (coordonator) | Primește întrebarea, decide ce specialiști cheamă, scrie răspunsul final în română. | ceilalți agenți, folosiți ca unelte | la fiecare întrebare din chat |
| **Analistul** | „Unde se duc banii?”: cheltuieli pe categorii, comercianți, comparații între luni, tendințe. | `getTransactions(filtru)`, `getCategoryTotals(lună)`, `compareMonths`, `findSubscriptions` | chemat de Consilier |
| **Bugetarul** | Bugete, regula 50/30/20, propuneri și reechilibrare. | `getBudgets`, `proposeBudgets`, `rebalance`, **`setBudget`** (cu confirmare) | chemat de Consilier |
| **Planificatorul** | Obiective, fond de urgență, „ne permitem asta?”, dobândă compusă, credite. | `getGoals`, `goalPlan`, `simulatePurchase`, **`addContribution`** (cu confirmare) | chemat de Consilier |
| **Contabilul** | Transformă text liber, voce sau **poza bonului** într-o tranzacție (Gemini citește imaginea). | `guessCategory` (regulile CSV existente), **`addTransaction`** (cu confirmare) | buton „Scanează bonul”, mesaj în chat, bot Telegram |
| **Paznicul** | Observă anomalii: tranzacție dublată, sumă neobișnuită, abonament nou, factură scumpită („scumpiri tăcute”). | `recentTransactions`, `categoryHistory`, `notifyHousehold` | Cloud Function la fiecare tranzacție nouă (lângă `budgetAlerts`) |
| **Raportorul** | Scrie „ședința de buget” lunară în limbaj natural și o trimite ca notificare. | `monthlyReport`, `insights` | pe 1 ale lunii (lângă `monthlySummaryJob`) |
| **Verificatorul** | Verifică răspunsul final: sumele se potrivesc cu datele, nu recomandă produse financiare anume, fără emoji, sub 200 de cuvinte. Dacă nu trece, îl trimite înapoi Consilierului o singură dată. | `checkNumbers(răspuns, date)` (cod, nu AI) + o verificare AI scurtă | după fiecare răspuns |

Exemplu de drum al unei întrebări: „Putem merge în concediu de 4.500 lei în august?”

1. **Consilierul** cheamă **Analistul**: media cheltuielilor pe ultimele 3 luni.
2. **Consilierul** cheamă **Planificatorul**: cât trebuie pus deoparte pe lună până în august și ce se întâmplă cu fondul de urgență.
3. **Bugetarul** propune de unde se pot lua banii (de exemplu −150 lei/lună la Restaurante).
4. **Verificatorul** confirmă cifrele.
5. Utilizatorul primește răspunsul și un buton „Creează obiectivul «Concediu august» (4.500 lei)”.

În chat apare și cine a lucrat (de exemplu „Analist · Planificator · Bugetar”), ca să fie transparent.

### 5.4 Etapele de implementare

**Etapa 1: asistentul primește unelte (function calling), în browser. 1–2 zile.**
- Firebase AI Logic suportă **function calling** din SDK-ul web, în modul chat: modelul întoarce numele funcției și argumentele, aplicația o rulează și trimite rezultatul înapoi.
- Uneltele de **citire** apelează funcțiile existente din `logic/finance.ts` pe datele din `DataService` (fără cod nou de calcul).
- Uneltele de **scriere** (`addTransaction`, `setBudget`, `addContribution`) nu scriu direct: întorc o **propunere** afișată în chat ca un card cu „Confirm” / „Renunț”. Scrierea se face prin `DataService`, deci trec prin validare și prin `firestore.rules`.
- Fișiere: `logic/ai-tools.ts` (definițiile uneltelor + teste), `assistant.service.ts` (bucla de apeluri, maximum 5 pași), `assistant.page.ts` (cardul de confirmare).

**Etapa 2: echipa de agenți pe server, cu Genkit, în Cloud Functions. 2–3 zile.**
- **Genkit** este framework-ul Firebase pentru aplicații AI (Node.js). Are suport pentru sisteme multi-agent: specialiștii sunt definiți ca prompturi separate, iar coordonatorul îi primește ca unelte.
- Funcție nouă `askAssistant` (callable, `europe-west1`), lângă cele de notificări. Clientul trimite doar întrebarea; serverul citește datele familiei cu Admin SDK, după ce verifică `isMember`.
- Avantaje față de etapa 1:
  - cheia și cota Gemini rămân pe server;
  - limită de întrebări pe utilizator pe zi;
  - **Genkit Developer UI** arată pas cu pas ce agent a chemat ce unealtă (foarte bun pentru demonstrație);
  - același cod poate fi folosit și de agenții proactivi.
- Acțiunile cu confirmare rămân în client: serverul întoarce propunerea, clientul o execută după „Confirm”.

**Etapa 3: agenții proactivi. 1–2 zile.**
- **Paznicul:** extinde trigger-ul de la `budgetAlerts`. Întâi reguli în cod (duplicat = aceeași sumă și același comerciant în 48 de ore; sumă > 3 × media categoriei; abonament nou), apoi Gemini scrie mesajul notificării.
- **Raportorul:** extinde `monthlySummaryJob` cu un text scris de AI.
- **Contabilul:** „Scanează bonul” (secțiunea 2) și, opțional, botul de Telegram (secțiunea 7).

**Etapa 4: memorie și evaluare. 1 zi.**
- **Memoria familiei:** colecție nouă `households/{hid}/ai_memory/{id}` (de exemplu „obiectiv principal: mașină în 2027”, „nu vrem sfaturi despre investiții”). Agentul propune salvarea, utilizatorul confirmă; se vede și se șterge din Setări.
- **Jurnalul agenților:** `users/{uid}/agent_runs/{id}` cu ce agenți au lucrat, ce unelte au folosit și cât a durat (fără datele familiei).
- **Set de evaluare:** 20–30 de întrebări de test pe familia demo, cu răspunsul așteptat (de exemplu „cât am cheltuit la Alimente în noiembrie” → suma exactă). Rulează la fiecare modificare a prompturilor și arată dacă asistentul s-a îmbunătățit sau s-a stricat.
- Reguli noi în `firestore.rules` + teste în `rules.test.ts`; temă nouă în `logic/app-guide.ts`.

### 5.5 Cost, siguranță și limite

- **Cost:** o întrebare pentru echipa de agenți înseamnă 2–5 apeluri la Gemini în loc de unul. Cu un model rapid (clasa „Flash”), cei 5 $ de credit ajung pentru mii de întrebări. Recomandat: limită zilnică per utilizator și alertă de buget în Google Cloud.
- **Confidențialitate:** agenții primesc doar ce cer prin unelte, nu toată baza. E-mailurile nu se trimit niciodată. Descrierile tranzacțiilor se trimit doar când întrebarea are nevoie de ele (de exemplu „cât am dat la Lidl?”).
- **Siguranță:** nicio scriere fără confirmarea utilizatorului; uneltele de scriere trec prin `DataService` și `firestore.rules`; fără recomandări de produse financiare anume; fallback la motorul local dacă Gemini nu răspunde.
- **App Check** trebuie configurat până pe **21.01.2027**, când Google îl forțează pentru AI Logic.

### 5.6 Ce se poate spune la prezentare

„Asistentul actual e un singur model care primește un rezumat și răspunde. Următorul pas este o echipă de agenți:
- un **coordonator** care împarte întrebarea către specialiști (analiză, bugete, economii, introducerea datelor);
- specialiștii folosesc **unelte**, adică funcțiile mele testate, ca să ia cifre exacte;
- un **verificator** controlează răspunsul;
- agenți **proactivi** pornesc singuri la evenimente, ca alertele de buget de acum.

Acțiunile, cum ar fi setarea unui buget, se fac doar după confirmarea utilizatorului.”

---

## 6. Calitate tehnică

- **GitHub Actions:** la fiecare push rulează `npm ci`, `ng build`, `npm test` și testele de reguli (cu emulatorul). Opțional, previzualizare pe Firebase Hosting pentru fiecare pull request (gratuit; `FirebaseExtended/action-hosting-deploy`).
- **App Check** activat cu adevărat (reCAPTCHA Enterprise sau v3; `APP_CHECK_SITE_KEY` din `firebase.config.ts`), apoi forțat pentru Firestore și AI Logic: doar aplicația noastră poate folosi baza de date și cota Gemini.
- **Versiune în engleză** a interfeței (Angular i18n), din moment ce numele e deja „PiggyBank Family”.
- **Teste end-to-end** (Playwright, pe emulatoare): autentificare → pornire rapidă → tranzacție → buget depășit → asistent.
- **Accesibilitate:** verificare cu Lighthouse / axe (contrast, etichete, navigare din tastatură).

---

## 7. Funcții suplimentare pe planul Blaze (cu plată după consum, cost real ~0 $ / lună)

> **Notă despre costurile Blaze:** Planul Blaze păstrează **toate cotele gratuite lunare** (2 milioane de apeluri Cloud Functions, 3 joburi Cloud Scheduler, 5 GB Cloud Storage, 50.000 citiri și 20.000 scrieri/zi în Firestore). Pentru o familie — sau chiar câteva zeci de familii — factura lunară reală rămâne **0,00 $ – câțiva cenți**, cu condiția setării unei alerte de buget de 1–2 $ în Google Cloud Billing.

- **Bot privat de Telegram (sau WhatsApp) al familiei:** o singură Cloud Function conectată ca webhook gratuit la Telegram Bot API. Trimiți în grupul privat al familiei un mesaj scurt („85 lei Mega”) sau direct **poza bonului fiscal**, funcția îl procesează cu Gemini, salvează tranzacția în Firestore și răspunde instant („Salvat la Alimente! Mai aveți 410 lei din buget luna asta”). Este cea mai rapidă metodă de introducere, în 3 secunde.
- **Arhivă foto pentru bonuri și certificate de garanție (Cloud Storage):** bonurile termice din hârtie se șterg în câteva luni; comprimând pozele în format WebP (~80–120 KB/poză) înainte de încărcare, în cei **5 GB gratuiți** din Cloud Storage încap peste **40.000 de bonuri și garanții** atașate direct la tranzacții, protejate de `storage.rules` (`isMember(hid)`).
- **Forward pe e-mail la facturi și comenzi online (*Inbound Email → Tranzacție*):** redirecționezi pe e-mail factura PDF de la curent/gaze/internet sau confirmarea eMAG/Glovo către o adresă dedicată familiei (ex. prin Cloudflare Email Routing gratuit → Cloud Function → Gemini), iar cheltuiala sau scadența intră singură în aplicație.
- **Curs valutar oficial BNR sincronizat automat zilnic:** un job Cloud Scheduler rulează în zilele lucrătoare după ora 13:15, citește XML-ul oficial BNR (`nbrfxrates.xml`) fără restricții CORS și salvează cursurile EUR / USD / GBP în Firestore (`rates/{YYYY-MM-DD}`), pentru conversia exactă a cheltuielilor din vacanțe și a economiilor în valută.
- **Backup automat săptămânal în cloud + restaurare la un moment anterior:** funcție programată duminică noaptea care salvează un snapshot JSON al familiei în Cloud Storage (păstrând ultimele 8 săptămâni, cu ștergere automată a celor mai vechi prin *Lifecycle Rules*), astfel încât familia poate reveni oricând la starea dintr-o săptămână anterioară.
- **Ștergere completă a contului și pregătire App Store / Google Play (Capacitor):** Cloud Function `deleteAccountCompletely` (Admin SDK) care curăță atomic documentele utilizatorului, fișierele din Storage și contul Firebase Auth — cerință obligatorie Apple App Store (Guideline 5.1.1), alături de *Sign in with Apple*.

---

## Făcut (pentru context)

- 13–14.12.2026:
  - autentificare Google;
  - Firebase Hosting, PWA, aplicația optimizată pentru telefon;
  - tranzacții recurente, previzualizare la importul CSV, istoricul contribuțiilor cu anulare;
  - consum vs economii, backup JSON, mod întunecat, iconițe Material;
  - tur ghidat, „Restart total” (inclusiv conversația cu asistentul), asistentul răspunde și la „unde găsesc...”;
  - pornire rapidă cu buget estimat, bonuri de masă.
- 14–15.12.2026:
  - **notificări** (FCM + Cloud Functions în `europe-west1`, planul Blaze): alerte de buget la 85% și 100%, mementouri pentru plățile recurente, rezumatul lunii, test din Setări; merg și pe iPhone, cu aplicația instalată;
  - versiunea aplicației afișată în meniu + mesaj „Există o versiune nouă”;
  - bară de progres la importul CSV.
- 15.12.2026, configurare (nu cod): App Check pentru AI Logic trecut pe „Monitoring” (era forțat și bloca Gemini); credit preplătit de 5 $ în AI Studio pentru Gemini, cerut de planul Blaze.
- 16.12.2026: **asistentul cu unelte** (etapa 1 din secțiunea 5.4): `logic/ai-tools.ts` cu 8 unelte (5 de citire, 3 de propunere), bucla de function calling în `assistant.service.ts`, carduri „Confirm” / „Renunț” în pagina Asistent, 15 teste noi. Design: `docs/superpowers/specs/2026-12-16-asistent-unelte-design.md`.
