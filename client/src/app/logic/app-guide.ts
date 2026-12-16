/**
 * app-guide.ts — ghidul aplicației pentru asistent („Unde găsesc...?”, „Cum adaug...?”).
 *
 * Asistentul nu răspunde doar despre bani, ci și despre folosirea aplicației.
 * Fiecare subiect are cuvinte-cheie și un răspuns scurt cu drumul exact până la opțiune.
 * Funcțiile de aici sunt cod pur (fără Angular sau Firebase), deci se testează direct.
 */

/** Un subiect de ajutor: când se potrivește și ce răspundem. */
interface GuideTopic {
  /** Cuvinte-cheie, aplicate pe întrebarea fără diacritice și cu litere mici. */
  match: RegExp;
  answer: string;
}

/** Subiectele, de la cel mai specific la cel mai general (primul care se potrivește câștigă). */
const TOPICS: GuideTopic[] = [
  {
    match: /asistent.*\b(poate|stie|face)\b|\b(poate|stie) (sa )?(face )?asistent|^ce (poti|stii sa) face(ti|i)?\W*$/,
    answer: 'În pagina **Asistent**, asistentul caută singur în datele voastre (de exemplu „cât am dat la restaurante în noiembrie?”) și poate **propune** o tranzacție nouă, un buget sau bani puși la un obiectiv („adaugă 50 lei la cafea”, „pune bugetul la restaurante pe 600 lei”). Propunerea apare ca un card și se salvează doar după ce apăsați **Confirm**; cu **Renunț** nu se schimbă nimic.',
  },
  {
    match: /recurent|lunar automat|in fiecare luna|se repeta|sablon/,
    answer: 'Tranzacțiile recurente (salariu, chirie, abonamente) sunt în pagina **Tranzacții** → butonul **Recurente**. Acolo adăugați un **Șablon nou** (ziua din lună, suma, categoria). La începutul fiecărei luni, același buton vă arată ce e de generat și le adăugați pe toate cu un clic.',
  },
  {
    match: /pornire rapida|incep|de la inceput|estim|nu stiu (ce|cat)|configur|primii pasi|sila|prea mult de (scris|completat)/,
    answer: 'Cu **Pornire rapidă** nu trebuie să treceți toate cheltuielile: dați veniturile și câteva cheltuieli mari, iar aplicația estimează restul și propune bugetele lunare, pe care le verificați înainte de salvare. O găsiți în **Tablou de bord** → **Începe acum** (cât timp nu aveți date) sau oricând în **Setări** → **Pornire rapidă (buget estimat)**.',
  },
  {
    match: /bonur|tichet|card de masa|edenred|pluxee/,
    answer: 'Bonurile de masă au categoria de venit **Bonuri de masă**. Cel mai simplu le treceți o dată, ca tranzacție recurentă: **Tranzacții** → **Recurente** → **Șablon nou** (tip venit, categoria Bonuri de masă). La **Pornire rapidă** au un câmp separat, iar bugetul de alimente estimat nu scade sub valoarea lor, pentru că se pot folosi doar pe mâncare. Cumpărăturile plătite cu cardul de masă le treceți ca cheltuieli la **Alimente**.',
  },
  {
    match: /import|extras|csv|banca|fisier/,
    answer: 'Extrasul de cont se importă din **Tranzacții** → **Importă extras CSV**. Alegeți fișierul exportat din aplicația băncii (sau lipiți conținutul), apoi verificați în previzualizare categoria fiecărui rând înainte de salvare. Duplicatele sunt sărite automat. Regulile „comerciant → categorie” se văd în **Setări** → **Reguli automate import CSV**.',
  },
  {
    match: /export|descarc|copie de siguranta|backup|restaur/,
    answer: 'În **Tranzacții** → **Exportă CSV** descărcați tranzacțiile lunii. O copie completă a datelor familiei se face din **Setări** → **Exportă backup JSON**, iar tot acolo, cu **Restaurează backup JSON**, o încărcați înapoi.',
  },
  {
    match: /tranzacti|cheltuial|venit|adaug.*(bani|suma|plata)|plata|cumparatur/,
    answer: 'O tranzacție nouă se adaugă cu butonul **+ Tranzacție** din bara de sus (pe telefon, butonul rotund **+** din bara de jos). Completați suma, tipul (venit sau cheltuială), categoria, membrul și data. Lista completă, cu filtre și căutare, e în pagina **Tranzacții**; acolo modificați sau ștergeți o tranzacție cu iconițele de pe rândul ei.',
  },
  {
    match: /buget|limita|plafon/,
    answer: 'Bugetele sunt în pagina **Bugete** (pe telefon, în bara de jos). Setați o limită lunară pe fiecare categorie, sau apăsați **Propune bugete** ca aplicația să le calculeze din media ultimelor 3 luni. Bara se colorează la 85% (Aproape) și peste 100% (Depășit).',
  },
  {
    match: /obiectiv|contributi|strang|simulator|dobanda compusa/,
    answer: 'Obiectivele sunt în pagina **Obiective și investiții** (pe telefon: meniul ☰ din stânga sus). **Obiectiv nou** creează unul, **Adaugă bani** pune o sumă deoparte, iar iconița de istoric arată contribuțiile și permite anularea uneia greșite. Mai jos pe pagină e simulatorul de dobândă compusă.',
  },
  {
    match: /membr|copil|sotie|sot |partener|famili.*(adaug|nou)/,
    answer: 'Membrii familiei se adaugă din pagina **Familie** → **Adaugă membru** (de exemplu copiii, care nu au cont). Pentru un adult cu cont propriu, trimiteți-i **codul de invitație** din **Setări**; el alege „Am cod de invitație” când își face contul.',
  },
  {
    match: /invit|cod|alatur|intre in familie/,
    answer: 'Codul de invitație e în **Setări** → **Cod de invitație**, cu butonul **Copiază codul**. Cine se înregistrează (cu Google sau cu e-mail) alege „Am cod de invitație” și intră în familia voastră. Administratorul poate genera un cod nou oricând.',
  },
  {
    match: /categori/,
    answer: 'Categoriile se gestionează din **Setări** → **Categorii**: **Categorie nouă** (cu nume, tip, grup 50/30/20 și iconiță), iar pe fiecare rând le modificați sau ștergeți. **Categorii implicite** readaugă categoriile standard care lipsesc.',
  },
  {
    match: /raport|pdf|tipar|print|comparati/,
    answer: 'Raportul lunar e în pagina **Rapoarte**: compară fiecare categorie cu luna trecută și cu media pe 3 luni. Butonul **Tipărește / PDF** îl salvează ca PDF.',
  },
  {
    match: /sterg.*(tot|date)|restart|de la zero|reseta|demo/,
    answer: 'Din **Setări**: **Încarcă date demo** adaugă o familie exemplu, **Șterge toate datele** șterge tranzacțiile, bugetele și obiectivele, iar **Restart total** (doar administratorul) aduce familia la starea unui cont nou. Faceți întâi **Exportă backup JSON**, ca să puteți reveni.',
  },
  {
    match: /luna|perioad|anul trecut|alta luna/,
    answer: 'Luna analizată se schimbă din bara de sus, cu săgețile de lângă numele lunii. Toate paginile (tablou de bord, tranzacții, bugete, rapoarte) arată datele lunii alese.',
  },
  {
    match: /intunecat|dark|tema|culoare|luminos/,
    answer: 'Modul întunecat se pornește din iconița cu luna din bara de sus, lângă avatar. Același buton revine la modul luminos.',
  },
  {
    match: /instal|telefon|ecran principal|aplicatie pe/,
    answer: 'Pe Android sau în Chrome: meniul contului (avatarul din dreapta sus) → **Instalează aplicația**. Pe iPhone: în Safari apăsați **Partajează** → **Adaugă pe ecranul principal**. Aplicația merge și fără internet.',
  },
  {
    match: /parol|cont|iesi|deconect|logout|nume/,
    answer: 'Contul e în meniul de la avatarul din dreapta sus: de acolo ajungeți la **Setări** sau **Ieșire din cont**. Parola uitată se resetează din pagina de autentificare → **Am uitat parola**.',
  },
  {
    match: /tur|tutorial|ghid|cum (se )?foloses/,
    answer: 'Turul ghidat vă arată pe rând funcțiile principale. Îl porniți din meniul contului (avatarul din dreapta sus) → **Tur ghidat**, sau din **Setări** → **Pornește turul ghidat**.',
  },
];

/** Formulări care arată că întrebarea e despre folosirea aplicației, nu despre bani. */
const HOW_TO = /\b(unde|de unde|cum)\b.*\b(gasesc|gasim|adaug|adaugam|pun|fac|facem|setez|setam|schimb|sterg|import|export|instalez|invit|vad|vedem|este|e|se afla|pornesc|activez|descarc)\b|\boptiune|\bbuton|\bmeniu|\bsetar|\bnu gasesc|\bcum functioneaza aplicatia|\btutorial|\btur ghidat|\bce (poate|stie sa) face asistentul|^ce (poti|stii sa) face(ti|i)?\W*$/;

/** Textul fără diacritice și cu litere mici, ca expresiile să prindă orice variantă. */
function plain(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * Răspunsul pentru o întrebare despre aplicație, sau null dacă întrebarea e despre bani.
 * Exemplu: „De unde adaug o cheltuială?” → explicația cu butonul „+ Tranzacție”.
 */
export function appHelp(message: string): string | null {
  const q = plain(message);
  if (!HOW_TO.test(q)) return null;
  const topic = TOPICS.find((t) => t.match.test(q));
  if (topic) return topic.answer;
  // Fără subiect clar răspundem cu lista generală doar dacă e limpede că întreabă de aplicație
  // (altfel „Cum ne facem un fond de urgență?” e o întrebare despre bani, pentru motorul financiar).
  if (!/optiune|buton|meniu|aplicati|gasesc|gasim|tutorial|functii/.test(q)) return null;
  return [
    'Vă spun unde găsiți principalele funcții:',
    '- **+ Tranzacție** (sus; pe telefon **+** jos): un venit sau o cheltuială nouă',
    '- **Tranzacții**: lista, filtrele, importul CSV și tranzacțiile recurente',
    '- **Bugete**: limite lunare pe categorii',
    '- **Obiective și investiții**: economii pentru un scop și simulatorul',
    '- **Familie**: membrii și cheltuielile fiecăruia',
    '- **Setări**: codul de invitație, categoriile, backup-ul și turul ghidat',
    'Întrebați-mă concret, de exemplu „Unde importez extrasul de cont?”.',
  ].join('\n');
}

/** Același ghid, ca text pentru instrucțiunea modelului Gemini. */
export const APP_GUIDE_FOR_LLM = TOPICS.map((t) => `- ${t.answer.replace(/\*\*/g, '')}`).join('\n');
