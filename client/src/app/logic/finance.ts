/**
 * finance.ts — „creierul” aplicației: toate calculele financiare.
 *
 * Primește listele de date ale familiei (tranzacții, categorii, bugete, obiective...)
 * și calculează: totalurile pe lună, evoluția pe 6 luni, regula 50/30/20, starea bugetelor,
 * planul obiectivelor și observațiile automate („insight-uri”) pe care le folosește și asistentul.
 *
 * Sunt funcții „pure”: nu citesc din baza de date și nu modifică nimic, doar primesc date și
 * întorc rezultate. De aceea le putem testa ușor (vezi folderul tests/).
 */
import type {
  Budget,
  BudgetRow,
  BudgetState,
  BudgetSuggestion,
  CatTotal,
  Category,
  Contribution,
  FamilyStats,
  Goal,
  GoalDoc,
  Insight,
  InsightLevel,
  Member,
  MemberStat,
  MonthTotals,
  Overview,
  RecurringDoc,
  RecurringTemplate,
  Report,
  ReportRow,
  Rule503020,
  Subscription,
  Transaction,
  TrendPoint,
  TxDoc,
  WindowAverages,
} from '../core/models';

/** Toate datele familiei, de care au nevoie calculele. */
export interface FinData {
  categories: Category[];
  members: Member[];
  transactions: Transaction[];
  budgets: Budget[];
  goals: GoalDoc[];
  contributions: Contribution[];
}

// ---------- Utilitare pentru luni și sume ----------

/** Pentru „2026-12” întoarce ["2026-12-01", "2027-01-01"]: prima zi a lunii și prima zi a lunii următoare. */
export function monthBounds(month: string): [string, string] {
  const [y, m] = month.split('-').map(Number);
  const ny = m === 12 ? y + 1 : y; // după decembrie urmează ianuarie din anul următor
  const nm = m === 12 ? 1 : m + 1;
  return [`${month}-01`, `${ny}-${String(nm).padStart(2, '0')}-01`];
}

/** Mută o lună înainte sau înapoi: shiftMonth("2026-01", -1) = "2025-12". */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1)); // Date se ocupă singur de trecerea peste an
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Luna de azi, în formatul AAAA-LL. */
export function currentMonth(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** Data de azi, în formatul AAAA-LL-ZZ (după ora locală, nu UTC). */
export function todayIso(now = new Date()): string {
  return `${currentMonth(now)}-${String(now.getDate()).padStart(2, '0')}`;
}

/** Câte zile are luna (28–31). Ziua 0 a lunii următoare = ultima zi a lunii date. */
export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Câte luni sunt între două date (ex. de azi până la termenul unui obiectiv). */
export function monthsBetween(fromIso: string, toIso: string): number {
  const a = new Date(fromIso);
  const b = new Date(toIso);
  return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
}

const MONTH_NAMES = [
  'ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie',
  'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie',
];
/** „2026-12” → „decembrie 2026”. */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

const nf = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 0 });
/** Formatează o sumă: 1234.5 → „1.235 lei”. */
export const lei = (n: number): string => `${nf.format(Math.round(n))} lei`;
/** Formatează un procent: 0.234 → „23%”. */
export const pct = (x: number): string => `${Math.round(x * 100)}%`;
const nf1 = new Intl.NumberFormat('ro-RO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** Număr de luni cu o zecimală, în stil românesc: 2.45 → „2,5 luni”, 1 → „1,0 lună”. */
export const monthsText = (n: number): string => `${nf1.format(n)} ${nf1.format(n) === '1,0' ? 'lună' : 'luni'}`;
/** Rotunjește la 2 zecimale (bani). */
export const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Tranzacțiile dintr-o lună (comparăm datele ca text, merge pentru că sunt AAAA-LL-ZZ). */
function inMonth(transactions: Transaction[], month: string): Transaction[] {
  const [start, end] = monthBounds(month);
  return transactions.filter((t) => t.date >= start && t.date < end);
}

/** O cheltuială „de consum” = orice cheltuială care nu e transfer la economii. */
const isConsumption = (t: Transaction) => t.type === 'cheltuiala' && t.category_grp !== 'economii';

// ---------- Unirea datelor (echivalentul unui JOIN din SQL) ----------

/**
 * Completează fiecare tranzacție cu numele și pictograma categoriei și ale membrului,
 * apoi le sortează de la cea mai nouă la cea mai veche.
 */
export function joinTransactions(docs: TxDoc[], categories: Category[], members: Member[]): Transaction[] {
  const cats = new Map(categories.map((c) => [c.id, c])); // căutare rapidă după id
  const mems = new Map(members.map((m) => [m.id, m]));
  const out: Transaction[] = [];
  for (const t of docs) {
    const c = cats.get(t.category_id);
    if (!c) continue; // categoria a fost ștearsă între timp: nu afișăm tranzacția
    const m = t.member_id ? mems.get(t.member_id) : undefined;
    out.push({
      ...t,
      category_name: c.name,
      category_icon: c.icon,
      category_grp: c.grp,
      category_code: c.code,
      member_name: m?.name ?? null,
      member_color: m?.color ?? null,
    });
  }
  // Sortare: întâi după dată (descrescător), apoi după momentul adăugării.
  out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.created_at ?? 0) - (a.created_at ?? 0)));
  return out;
}

// ---------- Totaluri lunare ----------

/** Totalurile unei luni: venituri, nevoi, dorințe, economii, sold și totalul pe fiecare categorie. */
export function monthTotals(data: FinData, month: string): MonthTotals {
  const byId = new Map<string, CatTotal>();
  let txCount = 0;
  for (const t of inMonth(data.transactions, month)) {
    txCount++;
    // Adunăm suma la categoria ei (o creăm prima dată când apare).
    let ct = byId.get(t.category_id);
    if (!ct) {
      ct = { id: t.category_id, code: t.category_code, name: t.category_name, icon: t.category_icon, type: t.type, grp: t.category_grp, total: 0, count: 0 };
      byId.set(t.category_id, ct);
    }
    ct.total += t.amount;
    ct.count++;
  }

  let income = 0, needs = 0, wants = 0, saved = 0;
  const byCategory: CatTotal[] = [];
  const incomeByCategory: CatTotal[] = [];
  for (const c of byId.values()) {
    c.total = round2(c.total);
    if (c.type === 'venit') {
      income += c.total;
      incomeByCategory.push(c);
    } else if (c.grp === 'economii') {
      saved += c.total; // banii puși deoparte nu sunt „consum”
    } else {
      if (c.grp === 'nevoi') needs += c.total;
      else wants += c.total; // fără grup = tratat ca dorință
      byCategory.push(c);
    }
  }
  byCategory.sort((a, b) => b.total - a.total); // cele mai mari cheltuieli primele
  incomeByCategory.sort((a, b) => b.total - a.total);
  const expenses = needs + wants;
  return {
    month,
    income: round2(income),
    expenses: round2(expenses),
    needs: round2(needs),
    wants: round2(wants),
    saved: round2(saved),
    balance: round2(income - expenses - saved),
    savingsRate: income > 0 ? (income - expenses) / income : null,
    byCategory,
    incomeByCategory,
    txCount,
  };
}

/** Evoluția pe ultimele `count` luni (pentru graficul venituri vs. cheltuieli). */
export function trend(data: FinData, month: string, count = 6): TrendPoint[] {
  const out: TrendPoint[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const m = shiftMonth(month, -i);
    const t = monthTotals(data, m);
    out.push({ month: m, label: monthLabel(m), income: t.income, expenses: t.expenses, saved: t.saved, savingsRate: t.savingsRate });
  }
  return out;
}

// ---------- Medii pe ultimele luni (baza analizelor) ----------

/** Fereastra de analiză: ultimele 3 luni complete (luna curentă, încă neterminată, nu intră). */
export function windowMonths(month: string, now = new Date()): string[] {
  const base = month >= currentMonth(now) ? shiftMonth(currentMonth(now), -1) : month;
  return [shiftMonth(base, -2), shiftMonth(base, -1), base];
}

/** Media lunară pe fereastra de 3 luni (doar lunile care au tranzacții). */
export function windowAverages(data: FinData, month: string, now = new Date()): WindowAverages {
  const months = windowMonths(month, now);
  const totals = months.map((m) => monthTotals(data, m)).filter((t) => t.txCount > 0);
  const n = totals.length || 1; // evităm împărțirea la zero
  const avgOf = (k: 'income' | 'expenses' | 'needs' | 'wants' | 'saved') => totals.reduce((s, t) => s + t[k], 0) / n;
  // Adunăm fiecare categorie peste toate lunile, apoi împărțim la numărul de luni.
  const cats = new Map<string, CatTotal>();
  for (const t of totals) {
    for (const c of t.byCategory) {
      const e = cats.get(c.id) ?? { ...c, total: 0, count: 0 };
      e.total += c.total;
      e.count += c.count;
      cats.set(c.id, e);
    }
  }
  const income = avgOf('income');
  const expenses = avgOf('expenses');
  return {
    months,
    monthsWithData: totals.length,
    income: round2(income),
    expenses: round2(expenses),
    needs: round2(avgOf('needs')),
    wants: round2(avgOf('wants')),
    saved: round2(avgOf('saved')),
    savingsRate: income > 0 ? (income - expenses) / income : null,
    byCategory: [...cats.values()].map((c) => ({ ...c, total: round2(c.total / n) })).sort((a, b) => b.total - a.total),
  };
}

/** Media pe categorie în cele `count` luni dinaintea lunii date (ca să observăm creșteri bruște). */
export function categoryAveragesBefore(data: FinData, month: string, count = 3): Map<string, number> {
  const [start] = monthBounds(shiftMonth(month, -count));
  const [end] = monthBounds(month);
  const sums = new Map<string, number>();
  for (const t of data.transactions) {
    if (t.type !== 'cheltuiala' || t.date < start || t.date >= end) continue;
    sums.set(t.category_id, (sums.get(t.category_id) ?? 0) + t.amount);
  }
  return new Map([...sums].map(([id, total]) => [id, total / count]));
}

// ---------- Regula 50/30/20 ----------

/** Cât din venit merge pe nevoi (țintă 50%), dorințe (30%) și ce rămâne (20%). */
export function rule503020(t: { income: number; needs: number; wants: number }): Rule503020 | null {
  if (t.income <= 0) return null;
  const savings = t.income - t.needs - t.wants;
  return {
    income: t.income,
    needs: { amount: t.needs, share: t.needs / t.income, target: 0.5 },
    wants: { amount: t.wants, share: t.wants / t.income, target: 0.3 },
    savings: { amount: savings, share: savings / t.income, target: 0.2 },
  };
}

// ---------- Bugete ----------

/** Pentru fiecare categorie de cheltuieli: limita, cât s-a cheltuit, procentul și starea (ok / aproape / depășit). */
export function budgetStatus(data: FinData, month: string, now = new Date()): BudgetRow[] {
  const limits = new Map(data.budgets.map((b) => [b.category_id, b.amount]));
  const spentBy = new Map<string, number>();
  for (const t of inMonth(data.transactions, month)) spentBy.set(t.category_id, (spentBy.get(t.category_id) ?? 0) + t.amount);

  const isCurrent = month === currentMonth(now);
  const day = now.getDate();
  const dim = daysInMonth(month);
  const order = { nevoi: 0, dorinte: 1, economii: 2 } as const;

  return data.categories
    .filter((c) => c.type === 'cheltuiala' && c.grp !== 'economii') // nu punem buget pe economii
    .sort((a, b) => order[a.grp ?? 'dorinte'] - order[b.grp ?? 'dorinte'] || a.name.localeCompare(b.name, 'ro'))
    .map((c) => {
      const limit = limits.get(c.id) ?? null;
      const spent = round2(spentBy.get(c.id) ?? 0);
      // Ritmul de cheltuire: în luna curentă estimăm unde ajungem la final de lună.
      const projected = isCurrent && day < dim ? round2((spent / day) * dim) : null;
      let status: BudgetState = 'fara';
      if (limit) status = spent > limit ? 'depasit' : spent >= 0.85 * limit ? 'aproape' : 'ok';
      return { category_id: c.id, code: c.code, name: c.name, icon: c.icon, grp: c.grp, limit, spent, pct: limit ? spent / limit : null, projected, status };
    });
}

/** Propune bugete după media ultimelor 3 luni; dacă dorințele trec de 30% din venit, le reduce proporțional. */
export function suggestBudgets(data: FinData, month: string, now = new Date()): BudgetSuggestion[] {
  const avg = windowAverages(data, month, now);
  const wantsCap = avg.income * 0.3;
  const wantsFactor = avg.wants > wantsCap && avg.wants > 0 ? Math.max(0.7, wantsCap / avg.wants) : 1;
  return avg.byCategory
    .filter((c) => c.total > 0)
    .map((c) => {
      const factor = c.grp === 'nevoi' ? 1.05 : wantsFactor; // nevoi: mică rezervă; dorințe: ajustate spre 30%
      const suggested = Math.max(50, Math.round((c.total * factor) / 50) * 50); // rotunjit la 50 lei
      return { category_id: c.id, name: c.name, icon: c.icon, average: round2(c.total), suggested };
    });
}

// ---------- Membri, obiective, abonamente ----------

/** Venitul și cheltuielile atribuite fiecărui membru într-o lună + cheltuielile comune. */
export function memberStats(data: FinData, month: string): { members: MemberStat[]; sharedExpenses: number } {
  const stats = new Map<string, { income: number; expenses: number }>();
  let shared = 0;
  for (const t of inMonth(data.transactions, month)) {
    if (!t.member_id) {
      if (isConsumption(t)) shared += t.amount; // fără membru = cheltuială comună
      continue;
    }
    const s = stats.get(t.member_id) ?? { income: 0, expenses: 0 };
    if (t.type === 'venit') s.income += t.amount;
    else if (isConsumption(t)) s.expenses += t.amount;
    stats.set(t.member_id, s);
  }
  const members = sortMembers(data.members).map((m) => ({
    ...m,
    income: round2(stats.get(m.id)?.income ?? 0),
    expenses: round2(stats.get(m.id)?.expenses ?? 0),
  }));
  return { members, sharedExpenses: round2(shared) };
}

/** Adulții primii, apoi copiii; în rest, ordinea alfabetică. */
export function sortMembers<T extends Member>(members: T[]): T[] {
  return [...members].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, 'ro') : a.kind === 'adult' ? -1 : 1));
}

/** Statisticile pentru pagina Familie. */
export function familyStats(data: FinData, month: string): FamilyStats {
  const stats = memberStats(data, month);
  const totalExpenses = stats.members.reduce((s, x) => s + x.expenses, 0) + stats.sharedExpenses;
  const count = stats.members.length || 1;
  return {
    month,
    ...stats,
    count: stats.members.length,
    adults: stats.members.filter((x) => x.kind === 'adult').length,
    children: stats.members.filter((x) => x.kind === 'copil').length,
    totalExpenses: round2(totalExpenses),
    perPerson: round2(totalExpenses / count),
  };
}

/** Obiectivele + planul fiecăruia: progresul, cât mai trebuie, câte luni au rămas și cât pe lună. */
export function goalsWithPlan(data: FinData, now = new Date()): Goal[] {
  const today = todayIso(now);
  const names = new Map(data.members.map((m) => [m.id, m.name]));
  return [...data.goals]
    // fără termen = la final; apoi după termen, cel mai apropiat primul
    .sort((a, b) => (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999') || a.name.localeCompare(b.name, 'ro'))
    .map((g) => {
      const remaining = Math.max(0, g.target_amount - g.saved_amount);
      const monthsLeft = g.deadline ? Math.max(0, monthsBetween(today, g.deadline)) : null;
      const monthlyNeeded = monthsLeft !== null && remaining > 0 ? round2(remaining / Math.max(1, monthsLeft)) : remaining > 0 ? null : 0;
      const contributions = data.contributions
        .filter((c) => c.goal_id === g.id)
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((c) => ({
          id: c.id,
          transaction_id: c.transaction_id,
          member_id: c.member_id,
          amount: c.amount,
          date: c.date,
          note: c.note,
          member_name: c.member_id ? (names.get(c.member_id) ?? null) : null,
        }));
      return { ...g, progress: Math.min(1, g.saved_amount / g.target_amount), remaining: round2(remaining), monthsLeft, monthlyNeeded, contributions };
    });
}

/** Completează șabloanele recurente cu numele categoriei și membrului, sortate după ziua din lună. */
export function joinRecurring(docs: RecurringDoc[], categories: Category[], members: Member[]): RecurringTemplate[] {
  const cats = new Map(categories.map((c) => [c.id, c]));
  const mems = new Map(members.map((m) => [m.id, m]));
  const out: RecurringTemplate[] = [];
  for (const r of docs) {
    const c = cats.get(r.category_id);
    if (!c) continue;
    const m = r.member_id ? mems.get(r.member_id) : undefined;
    out.push({
      ...r,
      category_name: c.name,
      category_icon: c.icon,
      member_name: m?.name ?? null,
      member_color: m?.color ?? null,
    });
  }
  out.sort((a, b) => a.day - b.day || a.description.localeCompare(b.description, 'ro'));
  return out;
}

/** Șabloanele recurente active care încă nu au fost generate în luna `month`. */
export function pendingRecurringForMonth(
  templates: RecurringTemplate[],
  transactions: Transaction[],
  month: string,
): { template: RecurringTemplate; date: string }[] {
  const monthTxs = inMonth(transactions, month);
  const dim = daysInMonth(month);
  return templates
    .filter((t) => t.active && t.last_generated_month !== month)
    .filter((t) => {
      const desc = t.description.trim().toLowerCase();
      return !monthTxs.some(
        (tx) =>
          tx.type === t.type &&
          tx.category_id === t.category_id &&
          Math.abs(tx.amount - t.amount) < 0.01 &&
          tx.description.trim().toLowerCase() === desc,
      );
    })
    .map((template) => {
      const day = Math.min(Math.max(1, template.day), dim);
      return { template, date: `${month}-${String(day).padStart(2, '0')}` };
    });
}

/** Abonamentele recurente din ultimele 3 luni, grupate după descriere (ex. „Netflix”). */
export function subscriptions(data: FinData, month: string, now = new Date()): Subscription[] {
  const months = windowMonths(month, now);
  const [start] = monthBounds(months[0]);
  const [, end] = monthBounds(months[2]);
  const groups = new Map<string, { name: string; total: number; months: Set<string> }>();
  for (const t of data.transactions) {
    if (t.category_code !== 'abonamente' || t.date < start || t.date >= end) continue;
    const key = t.description.toLowerCase();
    const g = groups.get(key) ?? { name: t.description, total: 0, months: new Set<string>() };
    g.total += t.amount;
    g.months.add(t.date.slice(0, 7)); // luna în care a apărut
    groups.set(key, g);
  }
  return [...groups.values()]
    .sort((a, b) => b.total - a.total)
    .map((g) => {
      const monthly = round2(g.total / Math.max(1, g.months.size));
      return { name: g.name || 'Abonament', monthly, yearly: round2(monthly * 12) };
    });
}

// ---------- Observații automate ----------

const LEVEL_ORDER: Record<InsightLevel, number> = { critical: 0, warning: 1, tip: 2, good: 3 };

/** Analizează datele și scrie sfaturi concrete, cu sume, ordonate după importanță. */
export function computeInsights(data: FinData, month: string, now = new Date()): Insight[] {
  const out: Insight[] = [];
  const avg = windowAverages(data, month, now);
  const cur = monthTotals(data, month);

  if (avg.monthsWithData === 0 && cur.txCount === 0) {
    return [
      {
        id: 'start',
        level: 'tip',
        title: 'Începeți prin a adăuga veniturile și cheltuielile',
        text: 'După câteva săptămâni de tranzacții (sau un extras de cont importat din CSV), Pușculița vă arată unde se duc banii și ce puteți îmbunătăți.',
      },
    ];
  }

  // Dacă avem luni complete folosim media lor; altfel, luna curentă.
  const base = avg.monthsWithData > 0 ? avg : { ...avg, income: cur.income, needs: cur.needs, wants: cur.wants, expenses: cur.expenses, byCategory: cur.byCategory };
  const income = base.income;
  const period = avg.monthsWithData > 0 ? `în ultimele ${avg.monthsWithData} luni` : 'luna aceasta';

  // 1. Rata de economisire
  if (income > 0) {
    const rate = (income - base.expenses) / income;
    if (rate < 0) {
      out.push({
        id: 'rate-negative',
        level: 'critical',
        title: 'Cheltuiți mai mult decât câștigați',
        text: `${period[0].toUpperCase()}${period.slice(1)}, cheltuielile medii (${lei(base.expenses)}/lună) depășesc veniturile (${lei(income)}/lună) cu ${lei(base.expenses - income)}. Prioritatea e să tăiați din dorințe până ajungeți pe plus.`,
      });
    } else if (rate < 0.1) {
      out.push({
        id: 'rate-low',
        level: 'warning',
        title: `Economisiți doar ${pct(rate)} din venit`,
        text: `Rămân în medie ${lei(income - base.expenses)} pe lună. Ținta sănătoasă este 20% (${lei(income * 0.2)}/lună). Diferența de ${lei(income * 0.2 - (income - base.expenses))} se poate recupera din categoriile de dorințe.`,
        impactYear: (income * 0.2 - (income - base.expenses)) * 12,
      });
    } else if (rate < 0.2) {
      out.push({
        id: 'rate-mid',
        level: 'tip',
        title: `Rata de economisire: ${pct(rate)} (ținta: 20%)`,
        text: `Sunteți aproape. Încă ${lei(income * 0.2 - (income - base.expenses))} pe lună puse deoparte v-ar aduce la 20%, adică ${lei(income * 0.2 * 12)} economisiți pe an.`,
        impactYear: (income * 0.2 - (income - base.expenses)) * 12,
      });
    } else {
      out.push({
        id: 'rate-good',
        level: 'good',
        title: `Economisiți ${pct(rate)} din venit`,
        text: `Peste ținta de 20%. În medie rămân ${lei(income - base.expenses)} pe lună: puneți-i automat la lucru (fond de urgență, apoi obiective și investiții pe termen lung).`,
      });
    }

    // 2. Regula 50/30/20
    const wantsShare = base.wants / income;
    if (wantsShare > 0.3) {
      const over = base.wants - 0.3 * income;
      out.push({
        id: 'wants-high',
        level: 'warning',
        title: `Dorințele iau ${pct(wantsShare)} din venit (recomandat: max. 30%)`,
        text: `Cheltuielile „de plăcere” sunt în medie ${lei(base.wants)} pe lună, cu ${lei(over)} peste pragul de 30%. Readucerea lor la prag înseamnă ${lei(over * 12)} în plus pe an.`,
        impactYear: over * 12,
      });
    }
    const needsShare = base.needs / income;
    if (needsShare > 0.55) {
      out.push({
        id: 'needs-high',
        level: 'tip',
        title: `Cheltuielile esențiale sunt ${pct(needsShare)} din venit`,
        text: 'Costurile fixe sunt mari (recomandat ~50%). Merită verificate: refinanțarea creditului, oferte la utilități și telefonie, asigurări comparate anual.',
      });
    }
  }

  // 3. Unde se poate tăia cel mai ușor: cele mai mari 3 categorii de dorințe
  const wantsCats = base.byCategory.filter((c) => c.grp !== 'nevoi' && c.total > 0).slice(0, 3);
  if (wantsCats.length > 0) {
    const save = wantsCats.reduce((s, c) => s + c.total * 0.2, 0);
    out.push({
      id: 'cut-top-wants',
      level: 'tip',
      title: 'Unde puteți tăia cel mai ușor',
      text: `Cele mai mari cheltuieli neesențiale ${period}: ${wantsCats.map((c) => `${c.name} (${lei(c.total)}/lună)`).join(', ')}. O reducere de 20% la acestea înseamnă ${lei(save)} pe lună, adică ${lei(save * 12)} pe an.`,
      impactYear: save * 12,
    });
  }

  // 4. Restaurante comparate cu alimentele
  const rest = base.byCategory.find((c) => c.code === 'restaurante');
  const food = base.byCategory.find((c) => c.code === 'alimente');
  if (rest && food && rest.total > 0.45 * food.total && rest.total > 400) {
    const save = rest.total * 0.35;
    out.push({
      id: 'restaurants',
      level: 'tip',
      title: 'Livrările și restaurantele cântăresc mult',
      text: `Dați ${lei(rest.total)}/lună pe restaurante și livrări, adică ${pct(rest.total / food.total)} din cât dați pe alimente. Dacă gătiți acasă 2–3 seri în plus pe săptămână, puteți economisi aproximativ ${lei(save)}/lună (${lei(save * 12)}/an).`,
      impactYear: save * 12,
    });
  }

  // 5. Abonamente
  const subs = subscriptions(data, month, now);
  const subsTotal = subs.reduce((s, x) => s + x.monthly, 0);
  if (subs.length >= 3) {
    out.push({
      id: 'subscriptions',
      level: 'tip',
      title: `${subs.length} abonamente active: ${lei(subsTotal)}/lună`,
      text: `Adică ${lei(subsTotal * 12)} pe an. Verificați-le pe cele pe care nu le-ați folosit luna trecută; renunțarea la 2 dintre ele economisește de obicei 500–1.000 lei pe an.`,
      impactYear: Math.min(subsTotal * 12 * 0.3, 1000),
    });
  }

  // 6. Creșteri bruște în luna selectată (cu 30% și cu peste 200 lei peste media de dinainte)
  const prevAvg = categoryAveragesBefore(data, month, 3);
  for (const c of cur.byCategory) {
    const before = prevAvg.get(c.id) ?? 0;
    if (before > 0 && c.total > before * 1.3 && c.total - before > 200) {
      out.push({
        id: `spike-${c.id}`,
        level: 'warning',
        title: `${c.name}: +${pct(c.total / before - 1)} față de media lunilor trecute`,
        text: `Luna aceasta ${lei(c.total)}, față de o medie de ${lei(before)}. Verificați dacă a fost o cheltuială excepțională sau un obicei nou.`,
      });
    }
  }

  // 7. Bugete depășite
  for (const b of budgetStatus(data, month, now)) {
    if (b.status === 'depasit' && b.limit) {
      out.push({
        id: `budget-${b.category_id}`,
        level: 'warning',
        title: `Buget depășit: ${b.name}`,
        text: `Cheltuit ${lei(b.spent)} din ${lei(b.limit)} (${pct(b.spent / b.limit)}).`,
      });
    }
  }

  // 8. Fondul de urgență (recomandat: 3–6 luni de cheltuieli esențiale)
  const ef = goalsWithPlan(data, now).find((g) => g.kind === 'urgenta');
  const needsMonthly = base.needs;
  if (needsMonthly > 0) {
    if (!ef) {
      out.push({
        id: 'ef-missing',
        level: 'tip',
        title: 'Nu aveți încă un fond de urgență',
        text: `Recomandarea uzuală: 3–6 luni de cheltuieli esențiale, adică între ${lei(needsMonthly * 3)} și ${lei(needsMonthly * 6)} pentru familia voastră. Creați un obiectiv de tip „Fond de urgență”.`,
      });
    } else {
      const monthsCovered = ef.saved_amount / needsMonthly;
      if (monthsCovered < 3) {
        out.push({
          id: 'ef-low',
          level: 'tip',
          title: `Fondul de urgență acoperă ${monthsText(monthsCovered)}`,
          text: `Aveți ${lei(ef.saved_amount)}; pentru 3 luni de cheltuieli esențiale vă trebuie ${lei(needsMonthly * 3)}. Completați-l înainte de investiții cu risc.`,
        });
      } else {
        out.push({
          id: 'ef-ok',
          level: 'good',
          title: `Fond de urgență solid: ${monthsText(monthsCovered)} acoperite`,
          text: 'Aveți o plasă de siguranță. Economiile în plus pot merge spre obiective pe termen lung și investiții diversificate.',
        });
      }
    }
  }

  // Cele mai grave primele; la egalitate, cele cu economia anuală cea mai mare.
  out.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || (b.impactYear ?? 0) - (a.impactYear ?? 0));
  return out;
}

// ---------- Rezultatele complete pentru pagini ----------

/** Tot ce afișează Tabloul de bord pentru o lună. */
export function overview(data: FinData, month: string, now = new Date()): Overview {
  const cur = monthTotals(data, month);
  return {
    month,
    label: monthLabel(month),
    current: cur,
    previous: monthTotals(data, shiftMonth(month, -1)),
    trend: trend(data, month, 6),
    rule: rule503020(cur),
    ruleAverage: rule503020(windowAverages(data, month, now)),
    budgets: budgetStatus(data, month, now).filter((b) => b.limit),
    insights: computeInsights(data, month, now),
    recent: data.transactions.slice(0, 7), // tranzacțiile sunt deja sortate: cele mai noi primele
  };
}

/** Raportul lunar: fiecare categorie comparată cu luna trecută și cu media ultimelor 3 luni. */
export function report(data: FinData, month: string): Report {
  const cur = monthTotals(data, month);
  const prev = monthTotals(data, shiftMonth(month, -1));
  const avg3 = categoryAveragesBefore(data, month, 3);
  const prevMap = new Map(prev.byCategory.map((c) => [c.id, c.total]));
  const all = new Map([...prev.byCategory, ...cur.byCategory].map((c) => [c.id, c])); // fiecare categorie o singură dată
  const rows: ReportRow[] = [...all.values()].map((c) => {
    const now = cur.byCategory.find((x) => x.id === c.id)?.total ?? 0;
    const before = prevMap.get(c.id) ?? 0;
    return {
      id: c.id,
      name: c.name,
      icon: c.icon,
      grp: c.grp,
      current: round2(now),
      previous: round2(before),
      average3: round2(avg3.get(c.id) ?? 0),
      change: before > 0 ? (now - before) / before : null, // null = nu putem compara (luna trecută 0)
      share: cur.expenses > 0 ? now / cur.expenses : 0,
    };
  });
  rows.sort((a, b) => b.current - a.current);
  return { month, label: monthLabel(month), current: cur, previous: prev, rows, rule: rule503020(cur) };
}
