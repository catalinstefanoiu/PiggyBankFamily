/**
 * onboarding.ts — „Hai să pornim în 2 minute”: estimarea bugetului unei familii noi.
 *
 * Utilizatorul trece doar câteva cifre (câți sunt în familie, veniturile și cheltuielile mari).
 * Aici completăm restul categoriilor cu estimări, pe reguli simple și explicabile:
 *  - nevoile de bază (alimente, utilități, transport...) cresc cu numărul de persoane;
 *  - dorințele (restaurante, cumpărături...) primesc ce rămâne după nevoi și 20% economii, între 10% și 30% din venit;
 *  - dacă totalul ar depăși venitul, micșorăm doar estimările, niciodată cifrele date de utilizator;
 *  - ce rămâne merge la economii, cel mult 20% din venit;
 *  - bonurile de masă sunt venit, dar se pot cheltui doar pe mâncare, deci bugetul de alimente
 *    estimat nu scade sub valoarea lor (oricum se vor cheltui pe alimente).
 *
 * Rezultatul NU sunt tranzacții (n-ar fi cheltuieli reale), ci bugete lunare și tranzacții recurente.
 * Cod pur, fără Angular sau Firebase, deci se testează direct (tests/logic.test.ts).
 */
import type { Grp, TxType } from '../core/models';

/** Cheltuielile mari pe care le poate trece utilizatorul în pasul 3. */
export const FIXED_CODES = ['locuinta', 'utilitati', 'alimente', 'transport', 'telefon', 'abonamente'] as const;
export type FixedCode = (typeof FIXED_CODES)[number];

/** Ce a completat utilizatorul în fereastra de pornire. */
export interface OnboardingInput {
  adults: number;
  children: number;
  /** Venituri nete lunare (0 = nu are). */
  salaryMine: number;
  salaryPartner: number;
  allowances: number;
  /** Bonurile (tichetele) de masă primite lunar de toată familia, în lei. */
  mealVouchers?: number;
  otherIncome: number;
  /** Cheltuielile mari; lipsă sau 0 = „nu știu, estimați voi” (în afară de locuință, vezi mai jos). */
  fixed: Partial<Record<FixedCode, number>>;
}

/** Un rând din previzualizare; devine buget, tranzacție recurentă sau ambele. */
export interface PlanRow {
  code: string; // codul categoriei implicite (ex. „alimente”)
  type: TxType;
  grp: Grp | null;
  amount: number;
  /** „tu” = cifra dată de utilizator; „estimat” = calculată de aplicație. */
  source: 'tu' | 'estimat';
  /** Se repetă lunar cu aceeași sumă (salariu, chirie, abonamente) → șablon recurent. */
  recurring: boolean;
  /** Ziua din lună pentru șablonul recurent. */
  day: number;
  /** Venitul cui: „eu” (membrul utilizatorului) sau null (comun / partener). */
  owner: 'eu' | null;
  /** Textul șablonului recurent (ex. „Salariu”). */
  description: string;
}

/** Rotunjim la 10 lei: estimările nu au nevoie de precizie la leu. */
const round10 = (n: number) => Math.max(0, Math.round(n / 10) * 10);

/** Ponderile dorințelor din bugetul de ~30% (suma = 1). */
const WANTS_SHARE: [string, number][] = [
  ['restaurante', 0.24],
  ['cumparaturi', 0.24],
  ['divertisment', 0.1],
  ['vacante', 0.16],
  ['cadouri', 0.08],
  ['sport', 0.08],
  ['ingrijire', 0.1],
];

/** Plățile fixe care se repetă lunar cu aceeași sumă și ziua lor obișnuită. */
const RECURRING_DAY: Record<string, number> = { locuinta: 5, telefon: 20, abonamente: 15 };

/** Textul șabloanelor recurente pentru cheltuieli. */
const RECURRING_TEXT: Record<string, string> = { locuinta: 'Chirie / rată', telefon: 'Telefon și internet', abonamente: 'Abonamente' };

/** Un număr valid și pozitiv, altfel 0 (câmpurile goale din formular vin ca null sau „”). */
function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Calculează bugetul de pornire. Întoarce rândurile pentru previzualizare:
 * întâi veniturile, apoi nevoile, dorințele și la final economiile.
 */
export function estimatePlan(input: OnboardingInput): PlanRow[] {
  const adults = Math.min(Math.max(Math.round(num(input.adults)) || 1, 1), 8);
  const children = Math.min(Math.max(Math.round(num(input.children)), 0), 10);
  const persons = adults + children;
  // Scara OECD: primul adult = 1, ceilalți adulți = 0,5, fiecare copil = 0,3 (o familie nu costă cât suma persoanelor).
  const units = 1 + 0.5 * (adults - 1) + 0.3 * children;

  const rows: PlanRow[] = [];
  const income = (code: string, amount: number, owner: 'eu' | null, day: number, description: string) => {
    if (amount > 0) rows.push({ code, type: 'venit', grp: null, amount: Math.round(amount), source: 'tu', recurring: true, day, owner, description });
  };
  income('salariu', num(input.salaryMine), 'eu', 10, 'Salariu');
  income('salariu', adults > 1 ? num(input.salaryPartner) : 0, null, 10, 'Salariu partener');
  income('alocatii', children > 0 ? num(input.allowances) : 0, null, 8, 'Alocații copii');
  income('bonuri_masa', num(input.mealVouchers), null, 10, 'Bonuri de masă');
  income('alte_venituri', num(input.otherIncome), null, 15, 'Alte venituri');
  const totalIncome = rows.reduce((s, r) => s + r.amount, 0);

  // Ce a trecut utilizatorul rămâne exact cum a scris. Locuința nu se estimează: gol = fără chirie sau rată.
  const given = new Map<string, number>();
  for (const code of FIXED_CODES) if (num(input.fixed[code]) > 0) given.set(code, Math.round(num(input.fixed[code])));

  // Nevoile de bază, estimate pentru prețurile din România (lei pe lună).
  const needs: [string, number][] = [
    ['alimente', 1300 * units],
    ['utilitati', 300 + 110 * persons],
    ['transport', 300 * adults],
    ['telefon', 60 + 40 * persons],
    ['sanatate', 100 * persons],
    ['educatie', 300 * children],
    ['asigurari', Math.min(0.02 * totalIncome, 300)],
  ];
  // Dorințele primesc ce rămâne după nevoi și după 20% economii, între 10% și 30% din venit (regula 50/30/20),
  // minus abonamentele date deja de utilizator.
  const needsTotal = needs.reduce((s, [code, v]) => s + (given.has(code) ? 0 : v), 0)
    + [...given].filter(([code]) => code !== 'abonamente').reduce((s, [, v]) => s + v, 0);
  const freeForWants = 0.95 * totalIncome - needsTotal - 0.2 * totalIncome;
  const wantsPot = Math.max(0, Math.min(Math.max(freeForWants, 0.1 * totalIncome), 0.3 * totalIncome) - (given.get('abonamente') ?? 0));
  const wants: [string, number][] = WANTS_SHARE.map(([code, share]) => [code, wantsPot * share]);
  wants.push(['altele', 0.03 * totalIncome]);

  // Estimările sunt doar pentru categoriile pe care utilizatorul nu le-a completat.
  const estimates = [...needs, ...wants].filter(([code, v]) => !given.has(code) && v > 0);
  const givenTotal = [...given.values()].reduce((s, v) => s + v, 0);
  const estimatedTotal = estimates.reduce((s, [, v]) => s + v, 0);
  // Dacă estimările nu încap în venit (lăsăm 5% rezervă), le micșorăm proporțional.
  const room = Math.max(0, 0.95 * totalIncome - givenTotal);
  const scale = totalIncome > 0 && estimatedTotal > room ? room / estimatedTotal : 1;

  const grpOf = (code: string): Grp => (needs.some(([c]) => c === code) || ['locuinta', 'utilitati', 'alimente', 'transport', 'telefon'].includes(code) ? 'nevoi' : 'dorinte');
  const expense = (code: string, amount: number, source: PlanRow['source']) => {
    if (amount <= 0 || (source === 'estimat' && amount < 20)) return; // sub 20 lei estimarea e doar zgomot
    const recurring = source === 'tu' && code in RECURRING_DAY;
    rows.push({ code, type: 'cheltuiala', grp: grpOf(code), amount, source, recurring, day: RECURRING_DAY[code] ?? 1, owner: null, description: RECURRING_TEXT[code] ?? '' });
  };
  // Ordinea din listă: întâi ce a dat utilizatorul (în ordinea pașilor), apoi estimările.
  for (const [code, v] of given) expense(code, v, 'tu');
  const vouchers = num(input.mealVouchers);
  for (const [code, v] of estimates) {
    // Alimentele estimate acoperă cel puțin bonurile de masă (se pot folosi doar pe mâncare).
    const amount = code === 'alimente' ? Math.max(round10(v * scale), round10(vouchers)) : round10(v * scale);
    expense(code, amount, 'estimat');
  }
  rows.sort((a, b) => (a.type === b.type ? (a.grp === b.grp ? 0 : a.grp === 'nevoi' ? -1 : 1) : a.type === 'venit' ? -1 : 1));

  // Economiile: ce rămâne, dar cel mult 20% din venit (restul e rezervă pentru neprevăzute).
  const spent = rows.filter((r) => r.type === 'cheltuiala').reduce((s, r) => s + r.amount, 0);
  const savings = round10(Math.min(totalIncome - spent, 0.2 * totalIncome));
  if (savings > 0) rows.push({ code: 'economii', type: 'cheltuiala', grp: 'economii', amount: savings, source: 'estimat', recurring: false, day: 1, owner: null, description: 'Economii' });
  return rows;
}

/**
 * Cât din bugetul de alimente plătesc bonurile de masă (restul vine din salariu).
 * Exemplu: alimente 2.300 lei, bonuri 800 lei → { vouchers: 800, covered: 800, fromCash: 1.500 }.
 */
export function voucherCover(rows: PlanRow[]): { vouchers: number; covered: number; fromCash: number; unused: number } {
  const vouchers = rows.filter((r) => r.code === 'bonuri_masa').reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const food = rows.filter((r) => r.code === 'alimente').reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const covered = Math.min(vouchers, food);
  return { vouchers, covered, fromCash: food - covered, unused: vouchers - covered };
}

/** Totalurile din previzualizare (recalculate după fiecare modificare a utilizatorului). */
export function planTotals(rows: PlanRow[]): { income: number; expenses: number; savings: number; left: number } {
  const sum = (f: (r: PlanRow) => boolean) => rows.filter(f).reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const income = sum((r) => r.type === 'venit');
  const savings = sum((r) => r.grp === 'economii');
  const expenses = sum((r) => r.type === 'cheltuiala' && r.grp !== 'economii');
  return { income, expenses, savings, left: income - expenses - savings };
}

/**
 * Data pentru tranzacția din luna curentă a unui șablon recurent: ziua lui, dar nu în viitor
 * (o chirie din 5 decembrie, adăugată pe 3 decembrie, primește data de azi).
 */
export function recurringDateThisMonth(day: number, now = new Date()): string {
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const d = Math.min(day, last, now.getDate());
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  return `${now.getFullYear()}-${mm}-${String(d).padStart(2, '0')}`;
}
