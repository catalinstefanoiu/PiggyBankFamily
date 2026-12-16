/**
 * logic.test.ts — teste automate pentru logica aplicației (calcule, import CSV, asistent, date demo).
 *
 * Rulare: `npm test` (din folderul principal sau din client/).
 * Testele folosesc `node:test` (inclus în Node.js) și rulează cu `tsx`, care înțelege TypeScript.
 * Nu au nevoie de Firebase: verifică doar funcțiile pure din src/app/logic/.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Category, Member, MerchantRule, RecurringDoc, TxDoc } from '../src/app/core/models';
import { SYSTEM_PROMPT, buildContext, detectIntent, localAnswer, snapshotForLLM } from '../src/app/logic/advisor';
import { appHelp } from '../src/app/logic/app-guide';
import { estimatePlan, planTotals, recurringDateThisMonth, voucherCover } from '../src/app/logic/onboarding';
import { exportCsv, guessCategoryCode, parseAmount, parseCsv, parseDate, planImport, suggestRuleKeyword } from '../src/app/logic/csv';
import { DEFAULT_CATEGORIES, newInviteCode } from '../src/app/logic/defaults';
import { generateDemo } from '../src/app/logic/demo';
import { AI_TOOL_DECLARATIONS, findCategory, finalReply, runTool, type ToolCtx } from '../src/app/logic/ai-tools';
import {
  budgetStatus,
  computeInsights,
  goalsWithPlan,
  joinRecurring,
  joinTransactions,
  monthBounds,
  monthTotals,
  pendingRecurringForMonth,
  report,
  rule503020,
  shiftMonth,
  suggestBudgets,
  type FinData,
} from '../src/app/logic/finance';

// ---------- Date de test ----------

/** Categoriile implicite, cu id-ul egal cu codul (ca testele să fie ușor de citit). */
const categories: Category[] = DEFAULT_CATEGORIES.map((c) => ({ ...c, id: c.code as string }));
const members: Member[] = [
  { id: 'm1', name: 'Ana', kind: 'adult', birth_year: 1990, color: '#257de0', user_id: 'u1' },
  { id: 'm2', name: 'Ioana', kind: 'copil', birth_year: 2018, color: '#f47230', user_id: null },
];

/** Construiește pachetul de date pentru calcule dintr-o listă scurtă de tranzacții. */
function dataWith(rows: [code: string, amount: number, date: string, member?: string][], extra: Partial<FinData> = {}): FinData {
  const docs: TxDoc[] = rows.map(([code, amount, date, member], i) => ({
    id: `t${i}`,
    type: categories.find((c) => c.id === code)!.type,
    amount,
    date,
    description: code,
    category_id: code,
    member_id: member ?? null,
    created_by: 'u1',
    created_at: i,
  }));
  return { categories, members, transactions: joinTransactions(docs, categories, members), budgets: [], goals: [], contributions: [], ...extra };
}

// O zi fixă „de azi”, ca rezultatele să nu depindă de data la care rulează testele.
const NOW = new Date(2026, 5, 15); // 15 iunie 2026

describe('Calcule pe luni', () => {
  it('calculează corect limitele lunii, inclusiv decembrie', () => {
    assert.deepEqual(monthBounds('2026-12'), ['2026-12-01', '2027-01-01']);
    assert.equal(shiftMonth('2026-01', -1), '2025-12');
    assert.equal(shiftMonth('2026-11', 3), '2027-02');
  });

  it('separă nevoile, dorințele și economiile', () => {
    const data = dataWith([
      ['salariu', 10000, '2026-05-10'],
      ['locuinta', 4000, '2026-05-05'],
      ['restaurante', 3500, '2026-05-12'],
      ['economii', 1000, '2026-05-11'],
      ['alimente', 999, '2026-06-01'], // altă lună: nu se adună
    ]);
    const t = monthTotals(data, '2026-05');
    assert.equal(t.income, 10000);
    assert.equal(t.needs, 4000);
    assert.equal(t.wants, 3500);
    assert.equal(t.saved, 1000);
    assert.equal(t.expenses, 7500);
    assert.equal(t.balance, 1500);
    assert.equal(t.savingsRate, 0.25);
    assert.equal(rule503020(t)!.wants.share, 0.35);

    const insights = computeInsights(data, '2026-05', NOW);
    assert.ok(insights.some((i) => i.id === 'wants-high'), 'semnalează dorințele peste 30%');
    assert.ok(insights.some((i) => i.id === 'ef-missing'), 'recomandă un fond de urgență');
  });

  it('sortează tranzacțiile de la cea mai nouă și le completează cu categoria și membrul', () => {
    const data = dataWith([
      ['alimente', 100, '2026-05-01', 'm2'],
      ['alimente', 200, '2026-05-20'],
    ]);
    assert.equal(data.transactions[0].amount, 200);
    assert.equal(data.transactions[1].member_name, 'Ioana');
    assert.equal(data.transactions[1].category_name, 'Alimente');
  });
});

describe('Bugete și obiective', () => {
  it('marchează bugetele depășite și pe cele aproape de limită', () => {
    const data = dataWith(
      [
        ['alimente', 950, '2026-05-03'],
        ['restaurante', 700, '2026-05-04'],
      ],
      { budgets: [{ category_id: 'alimente', amount: 1000 }, { category_id: 'restaurante', amount: 500 }] },
    );
    const rows = budgetStatus(data, '2026-05', NOW);
    assert.equal(rows.find((r) => r.category_id === 'alimente')!.status, 'aproape');
    assert.equal(rows.find((r) => r.category_id === 'restaurante')!.status, 'depasit');
    assert.ok(!rows.some((r) => r.category_id === 'economii'), 'economiile nu au buget');
  });

  it('propune bugete rotunjite la 50 de lei, din media ultimelor luni', () => {
    const data = dataWith([
      ['salariu', 10000, '2026-03-10'],
      ['salariu', 10000, '2026-04-10'],
      ['salariu', 10000, '2026-05-10'],
      ['alimente', 1980, '2026-03-05'],
      ['alimente', 2020, '2026-04-05'],
      ['alimente', 2000, '2026-05-05'],
    ]);
    const s = suggestBudgets(data, '2026-06', NOW);
    assert.equal(s.length, 1);
    assert.equal(s[0].suggested % 50, 0);
    assert.equal(s[0].suggested, 2100); // 2000 + 5% rezervă la nevoi
  });

  it('calculează cât trebuie pus deoparte lunar pentru un obiectiv', () => {
    const data = dataWith([], { goals: [{ id: 'g1', name: 'Vacanță', kind: 'vacanta', target_amount: 6000, saved_amount: 1000, deadline: '2026-11-15' }] });
    const [g] = goalsWithPlan(data, NOW);
    assert.equal(g.remaining, 5000);
    assert.equal(g.monthsLeft, 5);
    assert.equal(g.monthlyNeeded, 1000);
  });

  it('raportul compară fiecare categorie cu luna trecută', () => {
    const data = dataWith([
      ['alimente', 1000, '2026-04-05'],
      ['alimente', 1500, '2026-05-05'],
    ]);
    const row = report(data, '2026-05').rows.find((r) => r.id === 'alimente')!;
    assert.equal(row.previous, 1000);
    assert.equal(row.current, 1500);
    assert.equal(row.change, 0.5);
  });
});

describe('Asistent', () => {
  it('înțelege întrebările frecvente, cu sau fără diacritice', () => {
    assert.equal(detectIntent('Unde cheltuim prea mult?'), 'overspend');
    assert.equal(detectIntent('Ce am putea reduce luna asta?'), 'reduce');
    assert.equal(detectIntent('Merită să investim în ETF-uri?'), 'invest');
    assert.equal(detectIntent('Cum ne facem un fond de urgenta'), 'emergency');
    assert.equal(detectIntent('Câți bani dăm pe abonamente?'), 'subscriptions');
    assert.equal(detectIntent('Cât ar trebui să economisim lunar?'), 'savingsTarget');
  });

  it('motorul local răspunde cu cifrele familiei', () => {
    const data = dataWith([
      ['salariu', 8000, '2026-05-10'],
      ['restaurante', 1200, '2026-05-12'],
    ]);
    const ctx = buildContext(data, { name: 'Familia Test', currency: 'RON' }, '2026-05', NOW);
    const answer = localAnswer(ctx, 'Unde cheltuim prea mult?');
    assert.match(answer, /8\.000 lei/);
    assert.match(answer, /Restaurante/);
  });
});

describe('Import și export CSV', () => {
  it('înțelege sumele și datele în formate românești', () => {
    assert.equal(parseAmount('-1.234,56'), -1234.56);
    assert.equal(parseAmount('1,234.56'), 1234.56);
    assert.equal(parseAmount('89,00 lei'), 89);
    assert.equal(parseAmount('2.500'), 2500);
    assert.equal(parseDate('05.03.2026'), '2026-03-05');
    assert.equal(parseDate('2026-03-05'), '2026-03-05');
  });

  it('încadrează automat comercianții cunoscuți', () => {
    assert.equal(guessCategoryCode('KAUFLAND 1234 BRASOV', 'cheltuiala'), 'alimente');
    assert.equal(guessCategoryCode('BOLT FOOD *ORDER', 'cheltuiala'), 'restaurante');
    assert.equal(guessCategoryCode('BOLT RIDES', 'cheltuiala'), 'transport');
    assert.equal(guessCategoryCode('ceva necunoscut', 'cheltuiala'), 'altele');
    assert.equal(guessCategoryCode('Salariu luna mai', 'venit'), 'salariu');
  });

  it('pregătește importul, sare peste rândurile greșite și peste dubluri', () => {
    const existing = dataWith([['alimente', 120.5, '2026-05-02']]).transactions;
    existing[0].description = 'Lidl Brasov';
    const csv = 'Data;Descriere;Suma\n02.05.2026;Lidl Brasov;-120,50\n03.05.2026;Netflix;-59\nxx;Gresit;-1\n10.05.2026;Salariu mai;9.200,00';
    const { rows, result } = planImport(csv, categories, existing);
    assert.equal(result.duplicates, 1);
    assert.equal(result.skipped.length, 1);
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.map((r) => r.category_id), ['abonamente', 'salariu']);
    assert.equal(rows[1].type, 'venit');
  });

  it('exportul poate fi citit înapoi', () => {
    const data = dataWith([['alimente', 99.9, '2026-05-02']]);
    const back = parseCsv(exportCsv(data.transactions));
    assert.deepEqual(back[0], ['data', 'tip', 'categorie', 'membru', 'descriere', 'suma']);
    assert.equal(back[1][5], '99,90');
  });
});

describe('Date demo și coduri de invitație', () => {
  it('generează 7 luni de date, fără tranzacții în viitor', () => {
    const demo = generateDemo({ me: 'a', partner: 'b', kid1: 'c', kid2: 'd' }, NOW);
    const months = new Set(demo.transactions.map((t) => t.date.slice(0, 7)));
    assert.equal(months.size, 7);
    assert.ok(demo.transactions.every((t) => t.date <= '2026-06-15'));
    assert.ok(demo.transactions.every((t) => categories.some((c) => c.code === t.categoryCode)), 'toate categoriile există');
    assert.equal(demo.goals.length, 4);
  });

  it('codul de invitație are 6 caractere ușor de citit', () => {
    const code = newInviteCode();
    assert.match(code, /^[A-HJ-NP-Z2-9]{6}$/);
  });
});

describe('Tranzacții recurente și reguli CSV personalizate', () => {
  it('filtrează șabloanele recurente active negenerate și ajustează ziua pentru februarie', () => {
    const docs: RecurringDoc[] = [
      { id: 'r1', type: 'cheltuiala', amount: 2000, day: 31, category_id: 'locuinta', member_id: null, description: 'Chirie', active: true, last_generated_month: null },
      { id: 'r2', type: 'cheltuiala', amount: 59, day: 2, category_id: 'abonamente', member_id: null, description: 'Netflix', active: false, last_generated_month: null },
      { id: 'r3', type: 'venit', amount: 9000, day: 10, category_id: 'salariu', member_id: 'm1', description: 'Salariu', active: true, last_generated_month: '2026-02' },
    ];
    const templates = joinRecurring(docs, categories, members);
    const pending = pendingRecurringForMonth(templates, [], '2026-02');
    assert.equal(pending.length, 1);
    assert.equal(pending[0].template.id, 'r1');
    assert.equal(pending[0].date, '2026-02-28');
  });

  it('folosește regulile personalizate de comerciant la importul CSV și sugerează cuvinte-cheie', () => {
    const rules: MerchantRule[] = [{ id: 'rl1', keyword: 'brutaria', type: 'cheltuiala', category_id: 'alimente' }];
    const csv = 'Data;Descriere;Suma\n05.05.2026;BRUTARIA ARTIZANALA SRL;-35,00';
    const { rows } = planImport(csv, categories, [], rules);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].category_id, 'alimente');
    assert.equal(rows[0].matchedBy, 'rule');
    assert.equal(suggestRuleKeyword('BRUTARIA ARTIZANALA 123 SRL'), 'brutaria artizanala');
  });
});

describe('Ghidul aplicației (asistent)', () => {
  it('explică unde se găsesc funcțiile, cu sau fără diacritice', () => {
    assert.match(appHelp('De unde adaug o cheltuială?') ?? '', /\+ Tranzacție/);
    assert.match(appHelp('unde gasesc optiunea de import extras?') ?? '', /Importă extras CSV/);
    assert.match(appHelp('Cum invit pe sotia mea in familie?') ?? '', /cod/);
    assert.match(appHelp('Unde găsesc tranzacțiile recurente?') ?? '', /Recurente/);
  });
  it('lasă întrebările despre bani motorului financiar', () => {
    assert.equal(appHelp('Unde cheltuim prea mult?'), null);
    assert.equal(appHelp('Cum ne facem un fond de urgenta'), null);
    assert.equal(appHelp('Ce am putea reduce luna asta?'), null);
  });
});

describe('Pornirea rapidă (estimarea bugetului)', () => {
  const base = { adults: 2, children: 1, salaryMine: 6000, salaryPartner: 5000, allowances: 300, otherIncome: 0, fixed: { locuinta: 2000, abonamente: 100 } };

  it('păstrează exact cifrele utilizatorului și estimează restul', () => {
    const rows = estimatePlan(base);
    assert.equal(rows.find((r) => r.code === 'locuinta')?.amount, 2000);
    assert.equal(rows.find((r) => r.code === 'locuinta')?.source, 'tu');
    assert.equal(rows.find((r) => r.code === 'alimente')?.source, 'estimat');
    assert.ok(rows.some((r) => r.code === 'educatie'), 'cu un copil estimăm și educația');
    assert.equal(rows.filter((r) => r.type === 'venit').length, 3);
  });

  it('nu cheltuie mai mult decât venitul și economisește cel mult 20%', () => {
    const t = planTotals(estimatePlan(base));
    assert.equal(t.income, 11300);
    assert.ok(t.expenses + t.savings <= t.income);
    assert.ok(t.savings <= 0.2 * t.income);
    // Venit mic: estimările se micșorează, dar cifrele date rămân.
    const small = estimatePlan({ ...base, salaryMine: 3000, salaryPartner: 0, allowances: 0, fixed: { locuinta: 1500 } });
    const ts = planTotals(small);
    assert.ok(ts.expenses <= ts.income);
    assert.equal(small.find((r) => r.code === 'locuinta')?.amount, 1500);
  });

  it('marchează ca recurente doar sumele fixe date de utilizator', () => {
    const rows = estimatePlan(base);
    assert.deepEqual(rows.filter((r) => r.recurring).map((r) => r.code).sort(), ['abonamente', 'alocatii', 'locuinta', 'salariu', 'salariu']);
    assert.equal(rows.find((r) => r.description === 'Salariu')?.owner, 'eu');
  });

  it('data din luna curentă nu e în viitor', () => {
    assert.equal(recurringDateThisMonth(10, new Date(2026, 11, 3)), '2026-12-03');
    assert.equal(recurringDateThisMonth(5, new Date(2026, 11, 14)), '2026-12-05');
    assert.equal(recurringDateThisMonth(31, new Date(2026, 1, 28)), '2026-02-28');
  });
});

describe('Bonuri de masă', () => {
  it('sunt venit și acoperă bugetul de alimente', () => {
    const rows = estimatePlan({ adults: 1, children: 0, salaryMine: 4000, salaryPartner: 0, allowances: 0, mealVouchers: 2000, otherIncome: 0, fixed: {} });
    assert.equal(rows.find((r) => r.code === 'bonuri_masa')?.amount, 2000);
    assert.ok(rows.find((r) => r.code === 'bonuri_masa')?.recurring);
    // Estimarea pentru un adult ar fi 1.300 lei, dar bonurile de 2.000 lei se cheltuie oricum pe mâncare.
    assert.equal(rows.find((r) => r.code === 'alimente')?.amount, 2000);
    assert.deepEqual(voucherCover(rows), { vouchers: 2000, covered: 2000, fromCash: 0, unused: 0 });
  });
  it('importul CSV recunoaște tichetele de masă', () => {
    assert.equal(guessCategoryCode('Edenred alimentare card tichete', 'venit'), 'bonuri_masa');
    assert.equal(guessCategoryCode('Tichete de masa aferente salariului', 'venit'), 'bonuri_masa');
  });
});

// ---------- Uneltele asistentului AI (logic/ai-tools.ts) ----------

/** Contextul uneltelor pentru teste: luna iunie 2026, id-uri de propunere p1, p2... */
function toolCtx(data: FinData): ToolCtx {
  let n = 0;
  return { data, month: '2026-06', now: NOW, nextId: () => `p${++n}` };
}

/** Familie de test pentru unelte: 2 mese în oraș, o cumpărătură la piață, un buget și un obiectiv. */
function toolData(): FinData {
  const data = dataWith(
    [
      ['restaurante', 120, '2026-06-03', 'm1'],
      ['restaurante', 80, '2026-06-10'],
      ['alimente', 300, '2026-06-05'],
    ],
    {
      budgets: [{ category_id: 'restaurante', amount: 450 }],
      goals: [{ id: 'g1', name: 'Fond de urgență', kind: 'urgenta', target_amount: 10000, saved_amount: 2000, deadline: null }],
    },
  );
  data.transactions[2] = { ...data.transactions[2], description: 'Piața Obor' };
  return data;
}

describe('Unelte AI — citire', () => {
  it('caută tranzacțiile unei categorii, cele mai mari întâi', () => {
    const r = runTool('cautaTranzactii', { categorie: 'restaurante' }, toolCtx(toolData())).response as any;
    assert.equal(r.numar, 2);
    assert.equal(r.total, 200);
    assert.equal(r.tranzactii[0].suma, 120);
  });

  it('caută după membru și după text, fără diacritice și fără litere mari', () => {
    const ctx = toolCtx(toolData());
    const byMember = runTool('cautaTranzactii', { membru: 'ana' }, ctx).response as any;
    assert.equal(byMember.numar, 1);
    assert.equal(byMember.tranzactii[0].suma, 120);
    const byText = runTool('cautaTranzactii', { text: 'PIATA' }, ctx).response as any;
    assert.equal(byText.numar, 1);
    assert.equal(byText.tranzactii[0].descriere, 'Piața Obor');
  });

  it('dă totalurile lunii din aceleași calcule ca restul aplicației', () => {
    const data = toolData();
    const r = runTool('totaluriLuna', {}, toolCtx(data)).response as any;
    assert.equal(r.cheltuieli_consum, monthTotals(data, '2026-06').expenses);
  });

  it('arată starea bugetelor, obiectivele și listele de categorii și membri', () => {
    const ctx = toolCtx(toolData());
    const b = runTool('stareBugete', {}, ctx).response as any;
    const rest = b.bugete.find((x: any) => x.categorie === 'Restaurante și livrări');
    assert.equal(rest.limita, 450);
    assert.equal(rest.cheltuit, 200);
    assert.ok('procent' in rest && 'stare' in rest);
    const g = runTool('obiective', {}, ctx).response as any;
    assert.deepEqual(g.obiective.map((x: any) => x.nume), ['Fond de urgență']);
    const l = runTool('listaCategoriiSiMembri', {}, ctx).response as any;
    assert.equal(l.categorii.length, DEFAULT_CATEGORIES.length);
    assert.equal(l.membri.length, 2);
  });

  it('găsește categoria oricum ar fi scrisă', () => {
    const data = toolData();
    for (const name of ['Restaurante si livrari', 'restaurante', 'RESTAURANTE']) {
      const c = findCategory(data, name);
      assert.ok(!('eroare' in c), name);
      assert.equal((c as Category).id, 'restaurante');
    }
    const missing = findCategory(data, 'xyz') as { eroare: string };
    assert.match(missing.eroare, /nu există/);
  });

  it('nu aruncă excepții la luni greșite, unelte necunoscute sau argumente lipsă', () => {
    const ctx = toolCtx(toolData());
    assert.ok((runTool('cautaTranzactii', { luna: 'noiembrie' }, ctx).response as any).eroare);
    assert.ok((runTool('cautaTranzactii', { luna: '2026-13' }, ctx).response as any).eroare);
    assert.ok((runTool('nuExista', {}, ctx).response as any).eroare);
    assert.doesNotThrow(() => runTool('totaluriLuna', null, ctx));
  });
});

describe('Unelte AI — propuneri', () => {
  it('propune o tranzacție cu data de azi, fără să o salveze', () => {
    const r = runTool('propuneTranzactie', { tip: 'cheltuiala', suma: '50', categorie: 'restaurante', descriere: 'cafea' }, toolCtx(toolData()));
    assert.equal((r.response as any).ok, true);
    assert.equal(r.proposal?.kind, 'tranzactie');
    if (r.proposal?.kind !== 'tranzactie') return;
    assert.equal(r.proposal.input.amount, 50);
    assert.equal(r.proposal.input.category_id, 'restaurante');
    assert.equal(r.proposal.input.date, '2026-06-15');
    assert.equal(r.proposal.input.description, 'cafea');
    assert.match(r.proposal.summary, /50 lei/);
    assert.match(r.proposal.summary, /15\.06\.2026/);
  });

  it('înțelege sumele scrise ca text și refuză textul fără număr', () => {
    const ctx = toolCtx(toolData());
    const r = runTool('propuneTranzactie', { tip: 'cheltuiala', suma: '1.200 lei', categorie: 'alimente' }, ctx);
    assert.equal(r.proposal?.kind === 'tranzactie' && r.proposal.input.amount, 1200);
    const bad = runTool('propuneTranzactie', { tip: 'cheltuiala', suma: 'mult', categorie: 'alimente' }, ctx);
    assert.ok((bad.response as any).eroare);
    assert.equal(bad.proposal, undefined);
  });

  it('refuză tipul nepotrivit cu categoria și datele din viitor', () => {
    const ctx = toolCtx(toolData());
    assert.ok((runTool('propuneTranzactie', { tip: 'venit', suma: 50, categorie: 'restaurante' }, ctx).response as any).eroare);
    assert.ok((runTool('propuneTranzactie', { tip: 'cheltuiala', suma: 50, categorie: 'alimente', data: '2026-07-01' }, ctx).response as any).eroare);
  });

  it('propune un buget nou și arată limita veche', () => {
    const ctx = toolCtx(toolData());
    const r = runTool('propuneBuget', { categorie: 'restaurante', suma: 600 }, ctx);
    assert.equal(r.proposal?.kind === 'buget' && r.proposal.amount, 600);
    assert.match(r.proposal!.summary, /450 lei/);
    assert.match(r.proposal!.summary, /600 lei/);
    const off = runTool('propuneBuget', { categorie: 'restaurante', suma: 0 }, ctx);
    assert.equal((off.response as any).ok, true);
    assert.match(off.proposal!.summary, /fără buget/);
  });

  it('nu pune buget pe economii sau pe venituri', () => {
    const ctx = toolCtx(toolData());
    assert.ok((runTool('propuneBuget', { categorie: 'economii', suma: 500 }, ctx).response as any).eroare);
    assert.ok((runTool('propuneBuget', { categorie: 'salariu', suma: 500 }, ctx).response as any).eroare);
  });

  it('propune o contribuție la obiectiv și dă id-uri diferite fiecărei propuneri', () => {
    const ctx = toolCtx(toolData());
    const r = runTool('propuneContributie', { obiectiv: 'fond de urgenta', suma: 200 }, ctx);
    assert.equal(r.proposal?.kind === 'contributie' && r.proposal.goalId, 'g1');
    const missing = runTool('propuneContributie', { obiectiv: 'mașină', suma: 200 }, ctx);
    assert.match((missing.response as any).eroare, /Fond de urgență/);
    const again = runTool('propuneContributie', { obiectiv: 'urgenta', suma: 100 }, ctx);
    assert.notEqual(again.proposal?.id, r.proposal?.id);
  });
});

describe('Unelte AI — declarații, prompt și ajutor', () => {
  it('declară exact cele 8 unelte și toate sunt cunoscute de runTool', () => {
    const names = AI_TOOL_DECLARATIONS.map((d) => d.name);
    assert.deepEqual(names, [
      'listaCategoriiSiMembri', 'cautaTranzactii', 'totaluriLuna', 'stareBugete', 'obiective',
      'propuneTranzactie', 'propuneBuget', 'propuneContributie',
    ]);
    for (const n of names) {
      const err = (runTool(n, {}, toolCtx(toolData())).response as any).eroare ?? '';
      assert.doesNotMatch(err, /necunoscută/, n);
    }
  });

  it('promptul cere folosirea uneltelor și confirmarea utilizatorului', () => {
    assert.match(SYSTEM_PROMPT, /unelte/);
    assert.match(SYSTEM_PROMPT, /confirm/i);
  });

  it('ghidul explică ce poate face asistentul', () => {
    const a = appHelp('ce poate face asistentul?');
    assert.ok(a);
    assert.match(a!, /Confirm/);
  });
});

describe('Unelte AI — reparații după revizie', () => {
  it('îi spune modelului data de azi, ca „ieri” sau „pe 3” să fie înțelese corect', () => {
    const ctx = buildContext(toolData(), { name: 'Test', currency: 'RON' }, '2026-06', NOW);
    const snap = snapshotForLLM(ctx, NOW);
    assert.equal(snap['azi'], '2026-06-15 (luni)');
    assert.match(SYSTEM_PROMPT, /ieri/);
  });

  it('cere modelului să nu repete o propunere când utilizatorul scrie „da”', () => {
    assert.match(SYSTEM_PROMPT, /nu repeta/i);
  });

  it('nu confundă întrebările despre bani cu întrebarea despre asistent', () => {
    assert.equal(appHelp('Ce poți face ca să economisim mai mult?'), null);
    assert.equal(appHelp('Ce știi să faci cu banii în plus?'), null);
    assert.ok(appHelp('Ce poți face?'));
    assert.ok(appHelp('Ce poate face asistentul?'));
  });

  it('păstrează cardurile chiar dacă modelul nu scrie niciun text', () => {
    const p = runTool('propuneBuget', { categorie: 'restaurante', suma: 600 }, toolCtx(toolData())).proposal!;
    assert.match(finalReply(null, [p])!, /propunerea de mai jos/);
    assert.equal(finalReply('  Gata.  ', [p]), 'Gata.');
    assert.equal(finalReply('', []), null);
  });
});
