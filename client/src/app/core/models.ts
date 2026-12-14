/**
 * models.ts — „forma” datelor din aplicație (doar tipuri TypeScript, fără cod care rulează).
 *
 * Datele stau în Firestore (baza de date Firebase). Fiecare document are un `id` text,
 * generat automat de Firestore. Câmpurile păstrează numele din vechea bază SQL
 * (ex. `category_id`, `member_id`), ca paginile să rămână ușor de citit.
 */

/** Tipul unei tranzacții: bani intrați (venit) sau bani ieșiți (cheltuială). */
export type TxType = 'venit' | 'cheltuiala';
/** Grupul unei cheltuieli în regula 50/30/20: nevoi, dorințe sau economii. */
export type Grp = 'nevoi' | 'dorinte' | 'economii';
export type Role = 'admin' | 'membru';

/** Profilul utilizatorului autentificat (documentul `users/{uid}`). */
export interface User {
  id: string; // uid-ul din Firebase Authentication
  household_id: string; // familia din care face parte
  name: string;
  email: string;
  role: Role; // „admin” = cel care a creat familia
}

/** Familia (gospodăria): documentul `households/{id}`. */
export interface Household {
  id: string;
  name: string;
  currency: string;
  invite_code: string; // codul pe care îl dai celorlalți ca să se alăture
  owner_uid: string;
}

export interface Category {
  id: string;
  code: string | null; // cod fix pentru categoriile implicite (ex. „alimente”); null la cele create de voi
  name: string;
  type: TxType;
  grp: Grp | null; // doar cheltuielile au grup
  icon: string;
  tx_count?: number; // câte tranzacții folosesc categoria (calculat în aplicație)
}

export interface Member {
  id: string;
  name: string;
  kind: 'adult' | 'copil';
  birth_year: number | null;
  color: string;
  user_id: string | null; // dacă membrul are cont în aplicație
}

/** Tranzacția așa cum e salvată în Firestore. */
export interface TxDoc {
  id: string;
  type: TxType;
  amount: number;
  date: string; // AAAA-LL-ZZ, ca să poată fi sortată și filtrată ca text
  description: string;
  category_id: string;
  member_id: string | null; // null = cheltuială comună a familiei
  created_by: string; // uid-ul celui care a adăugat-o
  created_at: number; // momentul adăugării (milisecunde), folosit la sortare
}

/** Tranzacția „completată” pentru afișare: are și numele/pictograma categoriei și ale membrului. */
export interface Transaction extends TxDoc {
  category_name: string;
  category_icon: string;
  category_grp: Grp | null;
  category_code: string | null;
  member_name: string | null;
  member_color: string | null;
}

/** Limita lunară pe o categorie (documentul are ca id chiar id-ul categoriei). */
export interface Budget {
  category_id: string;
  amount: number;
}

export type GoalKind = 'urgenta' | 'vacanta' | 'locuinta' | 'educatie' | 'investitii' | 'altul';

/** Obiectivul de economisire așa cum e salvat. */
export interface GoalDoc {
  id: string;
  name: string;
  kind: GoalKind;
  target_amount: number;
  saved_amount: number;
  deadline: string | null;
}

/** O sumă adăugată la un obiectiv. */
export interface Contribution {
  id: string;
  goal_id: string;
  member_id: string | null;
  transaction_id: string | null;
  amount: number;
  date: string;
  note: string;
}

/** Un mesaj din conversația cu asistentul. */
export interface ChatMessage {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  source?: 'gemini' | 'local' | null; // cine a răspuns: Gemini (AI) sau motorul local
  created_at?: number;
}

// ---------- Rezultatele calculelor (făcute în logic/finance.ts) ----------

export interface CatTotal {
  id: string;
  code: string | null;
  name: string;
  icon: string;
  type: TxType;
  grp: Grp | null;
  total: number;
  count: number;
}

export interface MonthTotals {
  month: string;
  income: number;
  /** Cheltuieli de consum = nevoi + dorințe (fără banii puși deoparte). */
  expenses: number;
  needs: number;
  wants: number;
  /** Bani mutați explicit la economii / investiții. */
  saved: number;
  /** Ce a rămas necheltuit și nealocat. */
  balance: number;
  /** (venituri - consum) / venituri; null dacă nu există venituri. */
  savingsRate: number | null;
  byCategory: CatTotal[];
  incomeByCategory: CatTotal[];
  txCount: number;
}

export interface TrendPoint {
  month: string;
  label: string;
  income: number;
  expenses: number;
  saved: number;
  savingsRate: number | null;
}

export interface WindowAverages {
  months: string[];
  monthsWithData: number;
  income: number;
  expenses: number;
  needs: number;
  wants: number;
  saved: number;
  savingsRate: number | null;
  byCategory: CatTotal[];
}

export interface RulePart {
  amount: number;
  share: number;
  target: number;
}
export interface Rule503020 {
  income: number;
  needs: RulePart;
  wants: RulePart;
  savings: RulePart;
}

export type BudgetState = 'fara' | 'ok' | 'aproape' | 'depasit';
export interface BudgetRow {
  category_id: string;
  code: string | null;
  name: string;
  icon: string;
  grp: Grp | null;
  limit: number | null;
  spent: number;
  pct: number | null;
  projected: number | null; // estimarea la final de lună (doar pentru luna curentă)
  status: BudgetState;
}

export type InsightLevel = 'critical' | 'warning' | 'tip' | 'good';
export interface Insight {
  id: string;
  level: InsightLevel;
  title: string;
  text: string;
  impactYear?: number; // economia estimată pe an dacă se aplică sfatul
}

export interface Overview {
  month: string;
  label: string;
  current: MonthTotals;
  previous: MonthTotals;
  trend: TrendPoint[];
  rule: Rule503020 | null;
  ruleAverage: Rule503020 | null;
  budgets: BudgetRow[];
  insights: Insight[];
  recent: Transaction[];
}

export interface MemberStat extends Member {
  income: number;
  expenses: number;
}

export interface FamilyStats {
  month: string;
  members: MemberStat[];
  sharedExpenses: number;
  count: number;
  adults: number;
  children: number;
  totalExpenses: number;
  perPerson: number;
}

/** O contribuție înregistrată pentru un obiectiv (cu detalii pentru afișare). */
export interface GoalContributionItem {
  id: string;
  transaction_id: string | null;
  member_id: string | null;
  amount: number;
  date: string;
  note: string;
  member_name: string | null;
}

/** Obiectivul împreună cu planul calculat (cât mai trebuie, cât pe lună). */
export interface Goal extends GoalDoc {
  progress: number;
  remaining: number;
  monthsLeft: number | null;
  monthlyNeeded: number | null;
  contributions: GoalContributionItem[];
}

/** Șablon de tranzacție recurentă lunară (salariu, chirie, abonament etc.). */
export interface RecurringDoc {
  id: string;
  type: TxType;
  amount: number;
  day: number; // ziua din lună (1..31)
  category_id: string;
  member_id: string | null;
  description: string;
  active: boolean;
  last_generated_month: string | null; // AAAA-LL, ultima lună pentru care s-a generat
}

/** Șablon recurent completat cu numele categoriei și membrului. */
export interface RecurringTemplate extends RecurringDoc {
  category_name: string;
  category_icon: string;
  member_name: string | null;
  member_color: string | null;
}

/** Regulă personalizată pentru încadrarea automată a extraselor CSV. */
export interface MerchantRule {
  id: string;
  keyword: string; // cuvânt-cheie normalizat (litere mici, fără diacritice)
  type: TxType;
  category_id: string;
}

export interface BudgetSuggestion {
  category_id: string;
  name: string;
  icon: string;
  average: number;
  suggested: number;
}

export interface Subscription {
  name: string;
  monthly: number;
  yearly: number;
}

export interface ReportRow {
  id: string;
  name: string;
  icon: string;
  grp: Grp | null;
  current: number;
  previous: number;
  average3: number;
  change: number | null;
  share: number;
}

export interface Report {
  month: string;
  label: string;
  current: MonthTotals;
  previous: MonthTotals;
  rows: ReportRow[];
  rule: Rule503020 | null;
}

export interface ImportResult {
  imported: number;
  duplicates: number;
  skipped: { line: number; reason: string }[];
}
