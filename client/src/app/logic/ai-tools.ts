/**
 * ai-tools.ts — „uneltele” asistentului AI (Gemini function calling).
 *
 * O unealtă este o funcție pe care modelul o poate cere: de exemplu „caută tranzacțiile de la
 * restaurante din noiembrie”. Aplicația rulează funcția pe datele familiei (deja încărcate în browser)
 * și îi trimite modelului rezultatul, ca să răspundă cu cifre exacte, nu din memorie.
 *
 * Uneltele „propune…” NU scriu nimic în baza de date: întorc o propunere pe care utilizatorul
 * o confirmă sau o refuză în chat. Scrierea se face abia după „Confirm”, prin DataService.
 *
 * Fișierul e pur (fără Angular sau Firebase), ca să poată fi testat în logic.test.ts.
 */
import type { Category, Member, TxType } from '../core/models';
import { budgetStatus, goalsWithPlan, lei, monthTotals, round2, todayIso, type FinData } from './finance';
import { norm, parseAmount } from './csv';

/** Ce primește fiecare unealtă: datele familiei, luna selectată, „azi” și un generator de id-uri. */
export interface ToolCtx {
  data: FinData;
  month: string;
  now: Date;
  nextId: () => string;
}

/** O acțiune propusă de asistent, care așteaptă confirmarea utilizatorului. */
export type ActionProposal =
  | {
      id: string;
      kind: 'tranzactie';
      title: string;
      summary: string;
      input: { type: TxType; amount: number; date: string; category_id: string; member_id: string | null; description: string };
    }
  | { id: string; kind: 'buget'; title: string; summary: string; categoryId: string; amount: number }
  | { id: string; kind: 'contributie'; title: string; summary: string; goalId: string; amount: number; memberId: string | null };

/** Rezultatul unei unelte: răspunsul trimis modelului și, eventual, o propunere pentru utilizator. */
export interface ToolResult {
  response: Record<string, unknown>;
  proposal?: ActionProposal;
}

type Args = Record<string, unknown>;
type Lookup<T> = T | { eroare: string };

/** Un parametru al unei unelte, descris pentru model. */
interface ParamSchema {
  type: 'string' | 'number';
  description: string;
  enum?: string[];
}

/** Descrierea unei unelte pentru Gemini (aceeași formă ca FunctionDeclaration din firebase/ai). */
export interface ToolDeclaration {
  name: string;
  description: string;
  parameters?: { type: 'object'; properties: Record<string, ParamSchema>; required?: string[] };
}

/** Parametrii folosiți de mai multe unelte. */
const LUNA: ParamSchema = { type: 'string', description: 'Luna, în formatul YYYY-MM (de exemplu 2026-11). Lipsește = luna selectată în aplicație.' };
const MEMBRU: ParamSchema = { type: 'string', description: 'Numele membrului familiei (opțional).' };
const SUMA: ParamSchema = { type: 'number', description: 'Suma în lei.' };

/** Lista uneltelor pe care modelul le poate cere. Ordinea e și ordinea din teste. */
export const AI_TOOL_DECLARATIONS: ToolDeclaration[] = [
  { name: 'listaCategoriiSiMembri', description: 'Întoarce categoriile (nume, tip, grup) și membrii familiei. Folosește-o când nu știi numele exact al unei categorii sau al unui membru.' },
  {
    name: 'cautaTranzactii',
    description: 'Caută tranzacțiile unei luni, filtrate opțional după categorie, text din descriere (comerciant, de exemplu „Lidl”), membru sau tip. Întoarce numărul, totalul și cel mult 30 de tranzacții, cele mai mari întâi.',
    parameters: {
      type: 'object',
      properties: {
        luna: LUNA,
        categorie: { type: 'string', description: 'Numele categoriei (opțional).' },
        text: { type: 'string', description: 'Text căutat în descriere, de exemplu numele comerciantului (opțional).' },
        membru: MEMBRU,
        tip: { type: 'string', description: 'Tipul tranzacției (opțional).', enum: ['venit', 'cheltuiala'] },
      },
    },
  },
  { name: 'totaluriLuna', description: 'Totalurile unei luni: venituri, cheltuieli de consum, nevoi, dorințe, economii și cheltuielile pe categorii.', parameters: { type: 'object', properties: { luna: LUNA } } },
  { name: 'stareBugete', description: 'Bugetele lunare pe categorii: limita, cât s-a cheltuit, procentul, starea și proiecția la final de lună.', parameters: { type: 'object', properties: { luna: LUNA } } },
  { name: 'obiective', description: 'Obiectivele de economisire: ținta, cât s-a strâns, termenul și suma necesară pe lună.' },
  {
    name: 'propuneTranzactie',
    description: 'Propune adăugarea unei tranzacții. NU o salvează: utilizatorul vede un card și apasă „Confirm”.',
    parameters: {
      type: 'object',
      properties: {
        tip: { type: 'string', description: 'Venit sau cheltuială.', enum: ['venit', 'cheltuiala'] },
        suma: SUMA,
        categorie: { type: 'string', description: 'Numele categoriei.' },
        data: { type: 'string', description: 'Data, în formatul YYYY-MM-DD. Lipsește = azi. Nu poate fi în viitor.' },
        descriere: { type: 'string', description: 'Descriere scurtă, de exemplu comerciantul (opțional).' },
        membru: MEMBRU,
      },
      required: ['tip', 'suma', 'categorie'],
    },
  },
  {
    name: 'propuneBuget',
    description: 'Propune bugetul lunar al unei categorii de cheltuieli (0 = fără buget). NU îl salvează: utilizatorul apasă „Confirm”.',
    parameters: { type: 'object', properties: { categorie: { type: 'string', description: 'Numele categoriei de cheltuieli.' }, suma: SUMA }, required: ['categorie', 'suma'] },
  },
  {
    name: 'propuneContributie',
    description: 'Propune punerea unor bani deoparte la un obiectiv de economisire. NU o salvează: utilizatorul apasă „Confirm”.',
    parameters: {
      type: 'object',
      properties: { obiectiv: { type: 'string', description: 'Numele obiectivului.' }, suma: SUMA, membru: MEMBRU },
      required: ['obiectiv', 'suma'],
    },
  },
];

/**
 * Textul final afișat în chat. Dacă modelul a făcut propuneri dar n-a scris nimic, punem un text
 * scurt, ca să nu pierdem cardurile (altfel răspunsul ar trece pe motorul local, fără carduri).
 */
export function finalReply(text: string | null, proposals: ActionProposal[]): string | null {
  const t = (text ?? '').trim();
  if (t) return t;
  return proposals.length > 0 ? 'Am pregătit propunerea de mai jos. Se salvează doar dacă apăsați „Confirm”.' : null;
}

/** Câte tranzacții trimitem cel mult modelului la o căutare. */
const MAX_TX = 30;

/** Rulează unealta cu numele dat. Nu aruncă niciodată excepții: erorile devin `{ eroare }`. */
export function runTool(name: string, args: unknown, ctx: ToolCtx): ToolResult {
  const a: Args = args && typeof args === 'object' && !Array.isArray(args) ? (args as Args) : {};
  try {
    switch (name) {
      case 'listaCategoriiSiMembri':
        return { response: listCategoriesAndMembers(ctx) };
      case 'cautaTranzactii':
        return { response: searchTransactions(a, ctx) };
      case 'totaluriLuna':
        return { response: monthSummary(a, ctx) };
      case 'stareBugete':
        return { response: budgets(a, ctx) };
      case 'obiective':
        return { response: goals(ctx) };
      case 'propuneTranzactie':
        return proposeTransaction(a, ctx);
      case 'propuneBuget':
        return proposeBudget(a, ctx);
      case 'propuneContributie':
        return proposeContribution(a, ctx);
      default:
        return { response: { eroare: `Unealtă necunoscută: ${name}` } };
    }
  } catch (err) {
    return { response: { eroare: err instanceof Error ? err.message : 'Eroare la rularea uneltei' } };
  }
}

// ---------- Căutarea după nume (categorii, membri, obiective) ----------

/**
 * Găsește un element după nume, fără diacritice și fără litere mari:
 * întâi potrivirea exactă, apoi un singur nume care conține textul căutat.
 */
function findByName<T>(items: T[], nameOf: (x: T) => string, query: string, what: string): Lookup<T> {
  const q = norm(query);
  const exact = items.find((x) => norm(nameOf(x)) === q);
  if (exact) return exact;
  const partial = q ? items.filter((x) => norm(nameOf(x)).includes(q)) : [];
  if (partial.length === 1) return partial[0];
  const list = items.map(nameOf).join(', ');
  return { eroare: `${what} «${query}» nu există sau nu e clar care. Disponibile: ${list}` };
}

/** Găsește o categorie după nume; opțional doar de un anumit tip (venit / cheltuială). */
export function findCategory(data: FinData, name: string, type?: TxType): Lookup<Category> {
  const cats = type ? data.categories.filter((c) => c.type === type) : data.categories;
  return findByName(cats, (c) => c.name, name, 'Categoria');
}

/** Găsește un membru al familiei după nume. */
export function findMember(data: FinData, name: string): Lookup<Member> {
  return findByName(data.members, (m) => m.name, name, 'Membrul');
}

/** Adevărat dacă rezultatul unei căutări e o eroare. */
const isError = (x: unknown): x is { eroare: string } => !!x && typeof x === 'object' && 'eroare' in x;

// ---------- Utilitare ----------

/** Luna din argumente (YYYY-MM) sau luna selectată în aplicație; aruncă eroare dacă formatul e greșit. */
function monthArg(a: Args, ctx: ToolCtx): string {
  if (a['luna'] === undefined || a['luna'] === null || a['luna'] === '') return ctx.month;
  const m = String(a['luna']).trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new Error(`Luna «${m}» nu e validă; folosiți formatul YYYY-MM, de exemplu 2026-11.`);
  return m;
}

/** „2026-06-03” → „03.06.2026”. */
const roDate = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/** Textul unui argument, sau șir gol. */
const text = (v: unknown): string => (v === undefined || v === null ? '' : String(v).trim());

// ---------- Uneltele de citire ----------

/** Categoriile (nume, tip, grup) și membrii, ca modelul să folosească nume corecte. */
function listCategoriesAndMembers(ctx: ToolCtx): Record<string, unknown> {
  return {
    categorii: ctx.data.categories.map((c) => ({ nume: c.name, tip: c.type, grup: c.grp })),
    membri: ctx.data.members.map((m) => ({ nume: m.name, tip: m.kind })),
  };
}

/** Tranzacțiile unei luni, filtrate după categorie, text, membru sau tip; cele mai mari întâi. */
function searchTransactions(a: Args, ctx: ToolCtx): Record<string, unknown> {
  const month = monthArg(a, ctx);
  let rows = ctx.data.transactions.filter((t) => t.date.startsWith(month));

  if (text(a['categorie'])) {
    const c = findCategory(ctx.data, text(a['categorie']));
    if (isError(c)) return c;
    rows = rows.filter((t) => t.category_id === c.id);
  }
  if (text(a['membru'])) {
    const m = findMember(ctx.data, text(a['membru']));
    if (isError(m)) return m;
    rows = rows.filter((t) => t.member_id === m.id);
  }
  const tip = text(a['tip']);
  if (tip === 'venit' || tip === 'cheltuiala') rows = rows.filter((t) => t.type === tip);
  const q = norm(text(a['text']));
  if (q) rows = rows.filter((t) => norm(t.description ?? '').includes(q));

  rows = [...rows].sort((x, y) => y.amount - x.amount);
  return {
    luna: month,
    numar: rows.length,
    total: round2(rows.reduce((s, t) => s + t.amount, 0)),
    tranzactii: rows.slice(0, MAX_TX).map((t) => ({
      data: roDate(t.date),
      suma: round2(t.amount),
      tip: t.type,
      categorie: t.category_name,
      membru: t.member_name ?? 'comun',
      descriere: t.description ?? '',
    })),
    ...(rows.length > MAX_TX ? { nota: `Se arată doar primele ${MAX_TX} (cele mai mari).` } : {}),
  };
}

/** Totalurile unei luni: venituri, consum, economii și cheltuielile pe categorii. */
function monthSummary(a: Args, ctx: ToolCtx): Record<string, unknown> {
  const month = monthArg(a, ctx);
  const t = monthTotals(ctx.data, month);
  return {
    luna: month,
    venituri: round2(t.income),
    cheltuieli_consum: round2(t.expenses),
    nevoi: round2(t.needs),
    dorinte: round2(t.wants),
    economii: round2(t.saved),
    ramas: round2(t.balance),
    pe_categorii: t.byCategory.map((c) => ({ categorie: c.name, suma: round2(c.total), tranzactii: c.count })),
  };
}

/** Starea bugetelor pe luna cerută (doar categoriile care au buget). */
function budgets(a: Args, ctx: ToolCtx): Record<string, unknown> {
  const month = monthArg(a, ctx);
  const rows = budgetStatus(ctx.data, month, ctx.now).filter((r) => r.limit !== null);
  return {
    luna: month,
    bugete: rows.map((r) => ({
      categorie: r.name,
      limita: round2(r.limit ?? 0),
      cheltuit: round2(r.spent),
      procent: r.pct === null ? null : Math.round(r.pct * 100),
      stare: r.status,
      proiectie_final_luna: r.projected === null ? null : round2(r.projected),
    })),
  };
}

/** Obiectivele de economisire, cu cât s-a strâns și cât trebuie pus pe lună. */
function goals(ctx: ToolCtx): Record<string, unknown> {
  return {
    obiective: goalsWithPlan(ctx.data, ctx.now).map((g) => ({
      nume: g.name,
      tinta: round2(g.target_amount),
      strans: round2(g.saved_amount),
      ramas: round2(g.remaining),
      termen: g.deadline ? roDate(g.deadline) : null,
      pe_luna_necesar: g.monthlyNeeded === null ? null : round2(g.monthlyNeeded),
    })),
  };
}

// ---------- Uneltele de propunere (nu scriu nimic; utilizatorul confirmă) ----------

/** Ce îi spunem modelului după ce a făcut o propunere validă. */
const PROPOSAL_OK = { ok: true, mesaj: 'Propunerea a fost afișată; se execută doar dacă utilizatorul o confirmă.' };

/** Suma din argumente: număr sau text („50”, „1.200 lei”, „12,50”). Întoarce null dacă nu e o sumă. */
function amountArg(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? round2(v) : null;
  if (typeof v !== 'string') return null;
  const n = parseAmount(v.trim());
  return n === null || !Number.isFinite(n) ? null : round2(n);
}

/** Data din argumente (YYYY-MM-DD) sau azi; aruncă eroare dacă e greșită sau în viitor. */
function dateArg(v: unknown, now: Date): string {
  const today = todayIso(now);
  const d = text(v);
  if (!d) return today;
  const real = new Date(`${d}T00:00:00`);
  // „2026-02-30” devine 2 martie în JavaScript: comparăm înapoi ca să prindem zilele inexistente.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(real.getTime()) || todayIso(real) !== d) {
    throw new Error(`Data «${d}» nu e validă; folosiți formatul YYYY-MM-DD.`);
  }
  if (d > today) throw new Error('Nu se pot adăuga tranzacții cu dată din viitor.');
  return d;
}

/** Propune o tranzacție nouă (venit sau cheltuială). */
function proposeTransaction(a: Args, ctx: ToolCtx): ToolResult {
  const type = text(a['tip']);
  if (type !== 'venit' && type !== 'cheltuiala') return { response: { eroare: 'Tipul trebuie să fie „venit” sau „cheltuiala”.' } };
  const amount = amountArg(a['suma']);
  if (amount === null || amount <= 0) return { response: { eroare: 'Suma trebuie să fie un număr mai mare decât 0.' } };
  const cat = findCategory(ctx.data, text(a['categorie']), type);
  if (isError(cat)) return { response: cat };
  let member: Member | null = null;
  if (text(a['membru'])) {
    const m = findMember(ctx.data, text(a['membru']));
    if (isError(m)) return { response: m };
    member = m;
  }
  const date = dateArg(a['data'], ctx.now);
  const description = text(a['descriere']).slice(0, 200);
  const parts = [`${type === 'venit' ? 'Venit' : 'Cheltuială'} ${lei(amount)}`, cat.name, roDate(date), member?.name, description].filter(Boolean);
  return {
    response: PROPOSAL_OK,
    proposal: {
      id: ctx.nextId(),
      kind: 'tranzactie',
      title: 'Tranzacție nouă',
      summary: parts.join(' · '),
      input: { type, amount, date, category_id: cat.id, member_id: member?.id ?? null, description },
    },
  };
}

/** Propune bugetul lunar al unei categorii de cheltuieli (0 = fără buget). */
function proposeBudget(a: Args, ctx: ToolCtx): ToolResult {
  const amount = amountArg(a['suma']);
  if (amount === null || amount < 0) return { response: { eroare: 'Suma bugetului trebuie să fie 0 sau mai mare.' } };
  const cat = findCategory(ctx.data, text(a['categorie']), 'cheltuiala');
  if (isError(cat)) return { response: cat };
  if (cat.grp === 'economii') return { response: { eroare: 'Pe economii nu se pune buget: sunt bani puși deoparte, nu cheltuiți.' } };
  const old = ctx.data.budgets.find((b) => b.category_id === cat.id)?.amount ?? null;
  const before = old === null ? 'fără buget' : lei(old);
  const after = amount === 0 ? 'fără buget' : lei(amount);
  return {
    response: PROPOSAL_OK,
    proposal: { id: ctx.nextId(), kind: 'buget', title: 'Buget nou', summary: `${cat.name}: ${before} → ${after}`, categoryId: cat.id, amount },
  };
}

/** Propune o contribuție (bani puși deoparte) la un obiectiv de economisire. */
function proposeContribution(a: Args, ctx: ToolCtx): ToolResult {
  const amount = amountArg(a['suma']);
  if (amount === null || amount <= 0) return { response: { eroare: 'Suma trebuie să fie un număr mai mare decât 0.' } };
  const goal = findByName(ctx.data.goals, (g) => g.name, text(a['obiectiv']), 'Obiectivul');
  if (isError(goal)) return { response: goal };
  let member: Member | null = null;
  if (text(a['membru'])) {
    const m = findMember(ctx.data, text(a['membru']));
    if (isError(m)) return { response: m };
    member = m;
  }
  const parts = [`${lei(amount)} la „${goal.name}”`, member?.name, `strâns acum: ${lei(goal.saved_amount)} din ${lei(goal.target_amount)}`].filter(Boolean);
  return {
    response: PROPOSAL_OK,
    proposal: { id: ctx.nextId(), kind: 'contributie', title: 'Contribuție la obiectiv', summary: parts.join(' · '), goalId: goal.id, amount, memberId: member?.id ?? null },
  };
}
