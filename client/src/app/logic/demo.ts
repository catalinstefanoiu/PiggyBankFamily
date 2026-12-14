/**
 * demo.ts — generează date demonstrative realiste pentru o familie
 * (2 adulți, 2 copii): tranzacții pe ultimele 6 luni + luna curentă, bugete și obiective.
 *
 * Folosit de butonul „Încarcă date demo” (Setări / Tablou de bord), ca aplicația să poată fi
 * prezentată imediat, fără să introduci luni întregi de cheltuieli.
 * Generatorul doar CREEAZĂ obiectele; salvarea în Firestore o face StoreService.
 */
import type { GoalKind, TxType } from '../core/models';
import { daysInMonth, currentMonth, shiftMonth } from './finance';

/** Generator pseudo-aleator „cu sămânță”: aceeași sămânță dă mereu aceleași numere (date reproductibile). */
function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; // număr între 0 și 1
  };
}

/** Membrii folosiți de generator: utilizatorul curent + partenerul + doi copii (id-uri din Firestore). */
export interface DemoMembers {
  me: string;
  partner: string;
  kid1: string;
  kid2: string;
}

export interface DemoTx {
  type: TxType;
  amount: number;
  date: string;
  description: string;
  categoryCode: string; // codul categoriei; StoreService îl transformă în id
  member_id: string | null;
}

export interface DemoData {
  transactions: DemoTx[];
  budgets: { categoryCode: string; amount: number }[];
  goals: { name: string; kind: GoalKind; target_amount: number; saved_amount: number; deadline: string | null; lastContribution: number }[];
  recurring: { type: TxType; amount: number; day: number; categoryCode: string; member_id: string | null; description: string; last_generated_month: string }[];
  contributionDate: string;
}

/** Membrii suplimentari creați de demo (utilizatorul curent există deja). */
export const DEMO_EXTRA_MEMBERS = [
  { key: 'partner', name: 'Maria', kind: 'adult' as const, birth_year: 1994, color: '#f47230' },
  { key: 'kid1', name: 'Ana', kind: 'copil' as const, birth_year: 2019, color: '#00b894' },
  { key: 'kid2', name: 'Luca', kind: 'copil' as const, birth_year: 2023, color: '#6a4ce2' },
];

/** Creează toate datele demo pentru luna de azi și cele 6 luni dinainte. */
export function generateDemo(M: DemoMembers, today = new Date()): DemoData {
  const rnd = mulberry32(2026);
  const between = (a: number, b: number) => Math.round(a + rnd() * (b - a)); // număr întreg între a și b
  const pick = <T>(arr: T[]) => arr[Math.floor(rnd() * arr.length)]; // un element la întâmplare

  const transactions: DemoTx[] = [];
  const thisMonth = currentMonth(today);

  for (let back = 6; back >= 0; back--) {
    const month = shiftMonth(thisMonth, -back);
    const mIdx = Number(month.slice(5, 7)); // 1..12
    const lastDay = back === 0 ? today.getDate() : daysInMonth(month); // luna curentă: doar până azi
    const winter = [11, 12, 1, 2, 3].includes(mIdx); // iarna: facturi la gaze mai mari
    const recent = back <= 2; // ultimele luni: obiceiuri mai scumpe (ca analiza să aibă ce găsi)

    /** Adaugă o tranzacție în ziua `day` a lunii (dacă ziua nu e în viitor). */
    const add = (day: number, categoryCode: string, type: TxType, amount: number, description: string, member: string | null = null) => {
      const d = Math.min(day, daysInMonth(month));
      if (d > lastDay) return;
      transactions.push({ type, amount: Math.round(amount * 100) / 100, date: `${month}-${String(d).padStart(2, '0')}`, description, categoryCode, member_id: member });
    };

    // --- Venituri ---
    add(10, 'salariu', 'venit', 9200, 'Salariu — TechSoft SRL', M.me);
    add(12, 'salariu', 'venit', 6300, 'Salariu — Contabil Expert SRL', M.partner);
    add(15, 'alocatii', 'venit', 300, 'Alocație de stat — Ana', M.kid1);
    add(15, 'alocatii', 'venit', 300, 'Alocație de stat — Luca', M.kid2);
    if (back % 2 === 1) add(21, 'freelance', 'venit', between(800, 1500), 'Proiect contabilitate — colaborare', M.partner);
    if (mIdx === 12) add(8, 'bonus', 'venit', 3000, 'Bonus de sfârșit de an', M.me);
    if (mIdx === 7) add(9, 'bonus', 'venit', 1500, 'Primă de vacanță', M.me);

    // --- Nevoi ---
    add(5, 'locuinta', 'cheltuiala', 2650, 'Rată credit ipotecar');
    add(18, 'utilitati', 'cheltuiala', winter ? between(340, 420) : between(70, 110), 'Factură gaze — Engie');
    add(20, 'utilitati', 'cheltuiala', between(210, 290), 'Factură energie — Enel');
    add(22, 'utilitati', 'cheltuiala', between(100, 130), 'Apă și salubritate');
    add(25, 'utilitati', 'cheltuiala', winter ? 260 : 210, 'Întreținere bloc');
    add(7, 'telefon', 'cheltuiala', 165, 'Digi — internet, TV și mobil');
    for (const day of [2, 6, 9, 13, 16, 20, 23, 27, 30]) {
      add(day, 'alimente', 'cheltuiala', between(170, 420), `Cumpărături — ${pick(['Kaufland', 'Lidl', 'Mega Image', 'Carrefour', 'Profi', 'Piața Obor'])}`);
    }
    for (const day of [4, 14, 24]) add(day, 'transport', 'cheltuiala', between(270, 340), `Carburant — ${pick(['OMV', 'Petrom', 'MOL', 'Rompetrol'])}`, M.me);
    add(11, 'transport', 'cheltuiala', 80, 'Abonament transport în comun', M.partner);
    if (mIdx === 9) add(19, 'transport', 'cheltuiala', 640, 'Revizie + ITP', M.me);
    add(17, 'sanatate', 'cheltuiala', between(60, 260), `Farmacia ${pick(['Catena', 'Dona', 'Sensiblu'])}`);
    if (mIdx === 10 || mIdx === 1) add(26, 'sanatate', 'cheltuiala', 250, 'Consultație pediatru', M.kid2);
    add(3, 'educatie', 'cheltuiala', 950, 'After-school Ana', M.kid1);
    add(3, 'educatie', 'cheltuiala', 750, 'Grădiniță Luca', M.kid2);
    if (mIdx === 9) add(1, 'educatie', 'cheltuiala', 460, 'Rechizite și uniformă', M.kid1);
    add(8, 'asigurari', 'cheltuiala', 135, 'Asigurare locuință + RCA (rată)');

    // --- Dorințe ---
    const meals = recent ? between(13, 16) : between(8, 11);
    for (let i = 0; i < meals; i++) {
      add(between(1, 28), 'restaurante', 'cheltuiala', between(recent ? 70 : 55, recent ? 240 : 190), pick(['Glovo — livrare', 'Tazz — livrare', 'Bolt Food', 'Restaurant — cină în oraș', 'Pizzerie', 'Starbucks']), pick([M.me, M.partner, null]));
    }
    for (let i = 0; i < between(2, 4); i++) {
      add(between(1, 28), 'cumparaturi', 'cheltuiala', between(120, 520), pick(['eMAG', 'Zara', 'H&M', 'Decathlon', 'IKEA', 'Pepco']), pick([M.me, M.partner, M.kid1, M.kid2]));
    }
    if (mIdx === 11) add(27, 'cumparaturi', 'cheltuiala', 2350, 'eMAG — Black Friday: televizor');
    for (let i = 0; i < between(2, 3); i++) {
      add(between(1, 28), 'divertisment', 'cheltuiala', between(80, 260), pick(['Cinema City', 'Teatru', 'Ieșire în oraș', 'Loc de joacă copii', 'Concert']));
    }
    const subs: [number, number, string, string | null][] = [
      [2, 59, 'Netflix', null],
      [4, 30, 'HBO Max', null],
      [6, 35, 'Spotify Family', null],
      [9, 45, 'Disney+', null],
      [1, 220, 'Abonament sală — Andrei', M.me],
      [1, 220, 'Abonament sală — Maria', M.partner],
      [12, 15, 'iCloud 200 GB', null],
      [14, 30, 'YouTube Premium', null],
    ];
    for (const [day, value, name, member] of subs) add(day, 'abonamente', 'cheltuiala', value, name, member);
    if (mIdx === 7) add(19, 'vacante', 'cheltuiala', 1100, 'Weekend la munte — pensiune');
    if (mIdx === 8) {
      add(2, 'vacante', 'cheltuiala', 1900, 'Bilete avion — Grecia');
      add(10, 'vacante', 'cheltuiala', 4200, 'Cazare Grecia — 7 nopți');
    }
    if (mIdx === 12) {
      add(6, 'cadouri', 'cheltuiala', 650, 'Cadouri Moș Nicolae');
      add(12, 'cadouri', 'cheltuiala', 780, 'Cadouri de Crăciun — familie');
    } else if (rnd() > 0.5) add(between(5, 25), 'cadouri', 'cheltuiala', between(100, 250), 'Cadou zi de naștere');
    add(6, 'sport', 'cheltuiala', 200, 'Cursuri de înot — Ana', M.kid1);
    add(between(10, 26), 'ingrijire', 'cheltuiala', between(80, 220), pick(['Coafor', 'Frizerie']), pick([M.me, M.partner]));
    add(between(5, 25), 'ingrijire', 'cheltuiala', between(90, 160), 'Cosmetice — Notino', M.partner);

    // --- Economii ---
    add(11, 'economii', 'cheltuiala', 1000, 'Transfer lunar în contul de economii');
  }

  // --- Bugete lunare ---
  const budgets = (
    [
      ['alimente', 2700],
      ['restaurante', 1200],
      ['cumparaturi', 1000],
      ['divertisment', 450],
      ['abonamente', 500],
      ['transport', 1100],
      ['utilitati', 800],
      ['cadouri', 800],
      ['ingrijire', 350],
    ] as const
  ).map(([categoryCode, amount]) => ({ categoryCode, amount }));

  // --- Obiective de economisire ---
  const year = today.getFullYear();
  const goals: DemoData['goals'] = [
    { name: 'Fond de urgență', kind: 'urgenta', target_amount: 54000, saved_amount: 23500, deadline: null, lastContribution: 1000 },
    { name: `Vacanță de vară ${year + 1}`, kind: 'vacanta', target_amount: 8000, saved_amount: 2400, deadline: `${year + 1}-06-30`, lastContribution: 1000 },
    { name: 'Avans apartament cu 3 camere', kind: 'locuinta', target_amount: 60000, saved_amount: 12000, deadline: `${year + 3}-12-31`, lastContribution: 1000 },
    { name: 'Fond pentru educația copiilor', kind: 'educatie', target_amount: 30000, saved_amount: 4500, deadline: `${year + 8}-09-01`, lastContribution: 1000 },
  ];

  const recurring: DemoData['recurring'] = [
    { type: 'venit', amount: 9200, day: 10, categoryCode: 'salariu', member_id: M.me, description: 'Salariu — TechSoft SRL', last_generated_month: thisMonth },
    { type: 'venit', amount: 6300, day: 12, categoryCode: 'salariu', member_id: M.partner, description: 'Salariu — Contabil Expert SRL', last_generated_month: thisMonth },
    { type: 'cheltuiala', amount: 2650, day: 5, categoryCode: 'locuinta', member_id: null, description: 'Rată credit ipotecar', last_generated_month: thisMonth },
    { type: 'cheltuiala', amount: 950, day: 3, categoryCode: 'educatie', member_id: M.kid1, description: 'After-school Ana', last_generated_month: thisMonth },
    { type: 'cheltuiala', amount: 750, day: 3, categoryCode: 'educatie', member_id: M.kid2, description: 'Grădiniță Luca', last_generated_month: thisMonth },
    { type: 'cheltuiala', amount: 165, day: 7, categoryCode: 'telefon', member_id: null, description: 'Digi — internet, TV și mobil', last_generated_month: thisMonth },
    { type: 'cheltuiala', amount: 59, day: 2, categoryCode: 'abonamente', member_id: null, description: 'Netflix', last_generated_month: thisMonth },
    { type: 'cheltuiala', amount: 1000, day: 11, categoryCode: 'economii', member_id: null, description: 'Transfer lunar în contul de economii', last_generated_month: thisMonth },
  ];

  return { transactions, budgets, goals, recurring, contributionDate: `${shiftMonth(thisMonth, -1)}-11` };
}
