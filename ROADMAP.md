# ROADMAP.md — Pușculița (PiggyBank Family): dezvoltări viitoare

> Planul funcțiilor de după prezentarea din 15.12.2026. Agenții AI (Antigravity, Claude Code etc.)
> citesc întâi **[AGENTS.md](AGENTS.md)** (cum e construită aplicația și regulile de cod), apoi acest fișier
> (ce urmează de făcut). Când o funcție e gata, mutați-o la „Făcut” și actualizați AGENTS.md.
>
> Reguli valabile pentru tot ce e mai jos: interfață în română cu diacritice, doar iconițe Angular Material
> (fără emoji), merge pe telefon la 375 px, comentarii în română pentru începători, logica în `logic/` cu teste,
> orice colecție sau câmp nou intră în `firestore.rules` și în `tests/rules.test.ts`.

Scris pe 14.12.2026. Ultima actualizare: 14.12.2026.

---

## Ordinea recomandată

| # | Funcție | De ce acum | Plan Firebase | Efort estimat |
|---|---|---|---|---|
| 1 | Scanarea bonului fiscal cu Gemini | cel mai mare efect pentru cel mai puțin efort; arată foarte bine la demonstrație | Spark (gratuit) | 3–4 ore |
| 2 | Notificări (FCM + Cloud Functions) | alerte de buget, mementouri pentru plăți, rezumatul lunii | **Blaze** | 1–2 zile |
| 3 | Conturi cu sold (inclusiv cardul de masă) + calendarul plăților | urmare firească după bonurile de masă și tranzacțiile recurente | Spark | 1 zi |
| 4 | GitHub Actions + App Check | proiect „ca la carte”: verificare automată și protecția cotei Gemini | Spark | 2–3 ore |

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

## 5. Asistentul AI

- **Asistentul poate face acțiuni** (Gemini function calling): „Adaugă 50 lei la cafea”, „Setează bugetul la restaurante pe 600 lei”. Asistentul propune acțiunea, iar ea se execută doar după confirmarea utilizatorului.
- **Analiza lunară proactivă,** trimisă ca notificare (vezi secțiunea 1).
- **Context mai bun:** obiectivele, recurentele și bonurile de masă trimise în rezumatul pentru Gemini (`snapshotForLLM`).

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
