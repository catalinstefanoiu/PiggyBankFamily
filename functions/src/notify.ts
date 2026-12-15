/**
 * notify.ts — logica „pură” a notificărilor: ce prag de buget a fost atins, ce plăți
 * recurente cad azi și ce text are fiecare notificare.
 *
 * Aici nu există acces la Firestore sau la rețea, doar calcule, ca să poată fi testate
 * ușor (vezi test/notify.test.ts). Funcțiile Firebase din index.ts le folosesc.
 */

/** Pragurile la care trimitem alertă de buget: 85% (aproape de limită) și 100% (depășit). */
export const BUDGET_THRESHOLDS = [85, 100] as const;
export type Threshold = (typeof BUDGET_THRESHOLDS)[number];

const money = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 0 });
/** Sumă în stil românesc, fără zecimale: 2000 → „2.000 lei”. */
export const lei = (n: number): string => `${money.format(Math.round(n))} lei`;

const MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];

/** Data de azi în România, ca text AAAA-LL-ZZ (funcțiile rulează pe servere cu ora UTC). */
export function todayInRomania(now: Date = new Date()): string {
  // „sv-SE” scrie data exact în formatul AAAA-LL-ZZ.
  return now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Bucharest' });
}

/** Câte zile are luna „AAAA-LL”. */
export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Luna dinaintea lunii „AAAA-LL” (ex. 2027-01 → 2026-12). */
export function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** Numele lunii „AAAA-LL” în română, cu majusculă: „Noiembrie 2026”. */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const name = MONTHS[m - 1];
  return `${name[0].toUpperCase()}${name.slice(1)} ${y}`;
}

/** Pragurile atinse de cheltuiala `spent` față de limita `limit` (ex. 90% → [85]). */
export function reachedThresholds(spent: number, limit: number): Threshold[] {
  if (!(limit > 0)) return [];
  const pct = (spent / limit) * 100;
  return BUDGET_THRESHOLDS.filter((t) => pct >= t);
}

/** Textul alertei de buget pentru o categorie. */
export function budgetAlert(category: string, spent: number, limit: number, threshold: Threshold, today: string): { title: string; body: string } {
  const pct = Math.round((spent / limit) * 100);
  const daysLeft = daysInMonth(today.slice(0, 7)) - Number(today.slice(8, 10));
  if (threshold === 100) {
    return {
      title: `${category}: buget depășit`,
      body: `Ați cheltuit ${lei(spent)} din ${lei(limit)} (${pct}%), cu ${lei(spent - limit)} peste limită.`,
    };
  }
  const left = daysLeft === 1 ? 'mai e o zi' : daysLeft === 0 ? 'e ultima zi' : `mai sunt ${daysLeft} zile`;
  return {
    title: `${category}: ${pct}% din buget`,
    body: `Ați cheltuit ${lei(spent)} din ${lei(limit)} și ${left} din lună. Mai aveți ${lei(Math.max(0, limit - spent))}.`,
  };
}

/** Un șablon recurent, cu câmpurile de care avem nevoie aici. */
export interface RecurringLite {
  amount: number;
  day: number;
  description: string;
  active: boolean;
  last_generated_month: string | null;
}

/**
 * Plățile recurente care cad azi și n-au fost încă trecute luna asta.
 * O zi mai mare decât lungimea lunii (ex. 31 în noiembrie) cade în ultima zi a lunii.
 */
export function dueToday<T extends RecurringLite>(items: T[], today: string): T[] {
  const month = today.slice(0, 7);
  const day = Number(today.slice(8, 10));
  const last = daysInMonth(month);
  return items.filter((r) => r.active && r.last_generated_month !== month && Math.min(r.day, last) === day);
}

/** Textul mementoului pentru plățile recurente de azi (una sau mai multe într-o singură notificare). */
export function recurringReminder(items: { amount: number; description: string; category: string }[]): { title: string; body: string } {
  const name = (r: { description: string; category: string }) => r.description.trim() || r.category;
  if (items.length === 1) {
    return { title: `Azi: ${name(items[0])}`, body: `${lei(items[0].amount)}. Deschideți Tranzacții → Recurente ca s-o treceți.` };
  }
  const total = items.reduce((s, r) => s + r.amount, 0);
  return {
    title: `Azi aveți ${items.length} plăți recurente (${lei(total)})`,
    body: `${items.map(name).join(', ')}. Deschideți Tranzacții → Recurente ca să le treceți.`,
  };
}

/** Textul rezumatului lunar. `saved` = banii puși deoparte (categoriile din grupul „economii”). */
export function monthlySummary(month: string, income: number, consumption: number, saved: number): { title: string; body: string } {
  const label = monthLabel(month);
  if (income <= 0) {
    return { title: `${label}: rezumatul lunii`, body: `Cheltuieli: ${lei(consumption)}. Nu ați trecut niciun venit luna trecută.` };
  }
  const rate = Math.round(((income - consumption) / income) * 100);
  const verdict = rate >= 20 ? 'Bravo, ați atins ținta de 20%!' : rate >= 0 ? 'Ținta recomandată e de cel puțin 20%.' : 'Ați cheltuit mai mult decât ați câștigat.';
  return {
    title: `${label}: ați economisit ${rate}%`,
    body: `Venituri ${lei(income)}, cheltuieli ${lei(consumption)}${saved > 0 ? `, puși deoparte ${lei(saved)}` : ''}. ${verdict}`,
  };
}
