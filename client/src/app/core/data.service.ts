/**
 * data.service.ts — legătura aplicației cu baza de date Firestore.
 *
 * 1. CITIRE ÎN TIMP REAL: când utilizatorul intră în cont, „ascultăm” colecțiile familiei
 *    (categorii, membri, tranzacții, bugete, obiective, contribuții) cu `onSnapshot`.
 *    Firestore ne trimite automat orice modificare, inclusiv cele făcute de alt membru
 *    de pe alt telefon. Datele ajung în semnale Angular, iar paginile se actualizează singure.
 * 2. SCRIERE: metode pentru fiecare operație (adaugă tranzacție, setează buget etc.),
 *    cu validări simple înainte de a trimite datele. Regulile din `firestore.rules`
 *    verifică totul încă o dată pe server.
 *
 * Structura în Firestore:
 *   households/{familie}/categories, members, transactions, budgets, goals, contributions
 */
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import {
  collection,
  deleteDoc,
  doc,
  increment,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentData,
  type Unsubscribe,
  type WriteBatch,
} from 'firebase/firestore';
import { norm, planImport } from '../logic/csv';
import { DEFAULT_CATEGORIES, PROTECTED_CODES, newInviteCode, categoryIcon } from '../logic/defaults';
import { DEMO_EXTRA_MEMBERS, generateDemo } from '../logic/demo';
import { currentMonth, joinRecurring, joinTransactions, round2, todayIso, type FinData } from '../logic/finance';
import { recurringDateThisMonth, type PlanRow } from '../logic/onboarding';
import { AuthService } from './auth.service';
import { AppError } from './errors';
import { db } from './firebase';
import type {
  Budget,
  BudgetSuggestion,
  Category,
  Contribution,
  GoalContributionItem,
  GoalDoc,
  GoalKind,
  Grp,
  ImportResult,
  Member,
  MerchantRule,
  RecurringDoc,
  RecurringTemplate,
  TxDoc,
  TxType,
} from './models';

/** Datele trimise de formularul de tranzacție. */
export interface TxInput {
  type: TxType;
  amount: number | string;
  date: string;
  category_id: string;
  member_id: string | null;
  description: string;
}

/** Datele trimise de formularul de obiectiv. */
export interface GoalInput {
  name: string;
  kind: GoalKind;
  target_amount: number | string;
  saved_amount?: number | string | null;
  deadline?: string | null;
}

/** Datele trimise de formularul de tranzacție recurentă. */
export interface RecurringInput {
  type: TxType;
  amount: number | string;
  day: number | string;
  category_id: string;
  member_id: string | null;
  description: string;
  active?: boolean;
  last_generated_month?: string | null;
}

/** Rând editat în previzualizarea importului CSV. */
export interface ImportCommitRow {
  type: TxType;
  amount: number;
  date: string;
  description: string;
  category_id: string;
  member_id: string | null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

/** Verifică și rotunjește o sumă de bani (acceptă și „12,50”). */
export function parseMoney(value: unknown, field = 'Suma'): number {
  const n = typeof value === 'string' ? Number(value.replace(',', '.')) : Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new AppError(`${field} trebuie să fie un număr pozitiv`);
  if (n > 10_000_000) throw new AppError(`${field} este prea mare`);
  return Math.round(n * 100) / 100;
}

/** Verifică o dată în formatul AAAA-LL-ZZ. */
function checkDate(value: string, field = 'Data'): string {
  if (!DATE_RE.test(value) || Number.isNaN(Date.parse(value))) throw new AppError(`${field} nu este validă`);
  return value;
}

/** Verifică lungimea unui text și îl curăță de spații la capete. */
function text(value: string | null | undefined, field: string, min: number, max: number): string {
  const v = (value ?? '').trim();
  if (v.length < min) throw new AppError(min === 1 ? `Completați câmpul „${field}”` : `„${field}” trebuie să aibă cel puțin ${min} caractere`);
  if (v.length > max) throw new AppError(`„${field}” poate avea cel mult ${max} caractere`);
  return v;
}

@Injectable({ providedIn: 'root' })
export class DataService {
  private readonly auth = inject(AuthService);

  // ----- Datele familiei, primite în timp real -----
  readonly categories = signal<Category[]>([]);
  readonly members = signal<Member[]>([]);
  readonly txDocs = signal<TxDoc[]>([]);
  readonly budgets = signal<Budget[]>([]);
  readonly goals = signal<GoalDoc[]>([]);
  readonly contributions = signal<Contribution[]>([]);
  readonly recurringDocs = signal<RecurringDoc[]>([]);
  readonly merchantRules = signal<MerchantRule[]>([]);
  /** Devine true după ce au sosit primele date (până atunci paginile arată un indicator de încărcare). */
  readonly loaded = signal(false);

  // ----- Date derivate (se recalculează automat când se schimbă cele de mai sus) -----
  /** Tranzacțiile completate cu numele categoriei / membrului, de la cea mai nouă. */
  readonly transactions = computed(() => joinTransactions(this.txDocs(), this.categories(), this.members()));
  /** Șabloanele recurente completate cu numele categoriei / membrului. */
  readonly recurring = computed<RecurringTemplate[]>(() => joinRecurring(this.recurringDocs(), this.categories(), this.members()));
  readonly expenseCategories = computed(() => this.categories().filter((c) => c.type === 'cheltuiala'));
  readonly incomeCategories = computed(() => this.categories().filter((c) => c.type === 'venit'));
  /** Pachetul de date pentru calculele din logic/finance.ts. */
  readonly finData = computed<FinData>(() => ({
    categories: this.categories(),
    members: this.members(),
    transactions: this.transactions(),
    budgets: this.budgets(),
    goals: this.goals(),
    contributions: this.contributions(),
  }));

  private listeners: Unsubscribe[] = [];
  private listeningTo: string | null = null;

  constructor() {
    // Când se schimbă familia (login / logout), pornim sau oprim ascultarea.
    effect(() => {
      const hid = this.auth.user()?.household_id ?? null;
      if (hid !== this.listeningTo) this.listen(hid);
    });
  }

  /** Referința la familia utilizatorului curent (households/{id}). */
  private get hid(): string {
    const hid = this.auth.user()?.household_id;
    if (!hid) throw new AppError('Nu sunteți autentificat');
    return hid;
  }

  /** Referința la o colecție a familiei, ex. col('transactions'). */
  private col(name: string) {
    return collection(db, 'households', this.hid, name);
  }

  /** Pornește ascultarea în timp real a tuturor colecțiilor familiei. */
  private listen(hid: string | null): void {
    this.listeners.forEach((stop) => stop());
    this.listeners = [];
    this.listeningTo = hid;
    this.loaded.set(false);
    // Golim datele familiei anterioare (ex. după logout).
    this.categories.set([]);
    this.members.set([]);
    this.txDocs.set([]);
    this.budgets.set([]);
    this.goals.set([]);
    this.contributions.set([]);
    this.recurringDocs.set([]);
    this.merchantRules.set([]);
    if (!hid) return;

    let pending = 8; // câte colecții mai așteptăm până considerăm datele încărcate
    /** Ascultă o colecție și pune documentele (cu id) în semnalul dat. */
    const watch = <T>(name: string, target: { set(v: T[]): void }, map: (id: string, d: DocumentData) => T) => {
      let first = true;
      this.listeners.push(
        onSnapshot(
          collection(db, 'households', hid, name),
          (snap) => {
            target.set(snap.docs.map((d) => map(d.id, d.data())));
            if (first && --pending === 0) this.loaded.set(true);
            first = false;
          },
          (err) => console.error(`[Firestore] ${name}:`, err.code),
        ),
      );
    };
    watch<Category>('categories', this.categories, (id, d) => ({ id, code: d['code'] ?? null, name: d['name'], type: d['type'], grp: d['grp'] ?? null, icon: categoryIcon(d['icon'], d['code']) })); // iconiță Material (și pentru datele vechi cu emoji)
    watch<Member>('members', this.members, (id, d) => ({ id, name: d['name'], kind: d['kind'], birth_year: d['birth_year'] ?? null, color: d['color'], user_id: d['user_id'] ?? null }));
    watch<TxDoc>('transactions', this.txDocs, (id, d) => ({
      id,
      type: d['type'],
      amount: d['amount'],
      date: d['date'],
      description: d['description'] ?? '',
      category_id: d['category_id'],
      member_id: d['member_id'] ?? null,
      created_by: d['created_by'],
      // serverTimestamp() e null până confirmă serverul; folosim atunci ora locală.
      created_at: d['created_at']?.toMillis?.() ?? Date.now(),
    }));
    watch<Budget>('budgets', this.budgets, (id, d) => ({ category_id: id, amount: d['amount'] }));
    watch<GoalDoc>('goals', this.goals, (id, d) => ({ id, name: d['name'], kind: d['kind'], target_amount: d['target_amount'], saved_amount: d['saved_amount'] ?? 0, deadline: d['deadline'] ?? null }));
    watch<Contribution>('contributions', this.contributions, (id, d) => ({ id, goal_id: d['goal_id'], member_id: d['member_id'] ?? null, transaction_id: d['transaction_id'] ?? null, amount: d['amount'], date: d['date'], note: d['note'] ?? '' }));
    watch<RecurringDoc>('recurring', this.recurringDocs, (id, d) => ({
      id,
      type: d['type'],
      amount: d['amount'],
      day: d['day'],
      category_id: d['category_id'],
      member_id: d['member_id'] ?? null,
      description: d['description'] ?? '',
      active: d['active'] ?? true,
      last_generated_month: d['last_generated_month'] ?? null,
    }));
    watch<MerchantRule>('rules', this.merchantRules, (id, d) => ({
      id,
      keyword: d['keyword'],
      type: d['type'],
      category_id: d['category_id'],
    }));
  }

  /**
   * Trimite o scriere. Online, așteptăm confirmarea serverului (ca să afișăm eventualele erori).
   * Offline, Firestore o salvează local și o trimite mai târziu; nu blocăm interfața așteptând.
   */
  private async save(write: Promise<unknown>): Promise<void> {
    if (navigator.onLine) await write;
    else write.catch((err) => console.error('[Firestore] scriere offline eșuată:', err));
  }

  // ===================== Tranzacții =====================

  /** Verifică datele din formular și întoarce documentul de salvat. */
  private txBody(input: TxInput) {
    const category = this.categories().find((c) => c.id === input.category_id);
    if (!category) throw new AppError('Alegeți o categorie');
    if (category.type !== input.type) throw new AppError('Categoria nu se potrivește cu tipul tranzacției');
    if (input.member_id && !this.members().some((m) => m.id === input.member_id)) throw new AppError('Membrul nu există');
    return {
      type: input.type,
      amount: parseMoney(input.amount),
      date: checkDate(input.date),
      category_id: category.id,
      member_id: input.member_id || null,
      description: (input.description ?? '').trim().slice(0, 200),
    };
  }

  /** Adaugă o tranzacție nouă; reținem cine a adăugat-o și când (ora serverului). */
  async addTransaction(input: TxInput): Promise<void> {
    const ref = doc(this.col('transactions')); // id nou, generat local
    await this.save(setDoc(ref, { ...this.txBody(input), created_by: this.auth.user()!.id, created_at: serverTimestamp() }));
  }

  /** Modifică o tranzacție existentă (după id). */
  async updateTransaction(id: string, input: TxInput): Promise<void> {
    await this.save(updateDoc(doc(this.col('transactions'), id), this.txBody(input)));
  }

  /** Șterge definitiv o tranzacție. */
  async deleteTransaction(id: string): Promise<void> {
    await this.save(deleteDoc(doc(this.col('transactions'), id)));
  }

  /** Import CSV: pregătim rândurile (logic/csv.ts) și le salvăm în loturi. */
  async importCsv(csv: string, memberId: string | null): Promise<ImportResult> {
    if (!csv.trim()) throw new AppError('Fișierul CSV este gol');
    const { rows, result } = planImport(csv, this.categories(), this.transactions(), this.merchantRules());
    const uid = this.auth.user()!.id;
    await this.commitInChunks(rows, (batch, r) =>
      batch.set(doc(this.col('transactions')), { ...r, member_id: memberId || null, created_by: uid, created_at: serverTimestamp() }),
    );
    return result;
  }

  /** Salvează rândurile verificate din previzualizarea CSV și eventualele reguli noi de comerciant. */
  async commitImportRows(
    rows: ImportCommitRow[],
    newRules: { keyword: string; type: TxType; category_id: string }[] = [],
  ): Promise<number> {
    if (rows.length === 0) throw new AppError('Selectați cel puțin o tranzacție pentru import');
    const uid = this.auth.user()!.id;
    const catIds = new Set(this.categories().map((c) => c.id));
    await this.commitInChunks(rows, (batch, r) => {
      if (!catIds.has(r.category_id)) throw new AppError('Categoria aleasă nu există');
      batch.set(doc(this.col('transactions')), {
        type: r.type,
        amount: parseMoney(r.amount),
        date: checkDate(r.date),
        description: (r.description ?? '').trim().slice(0, 200),
        category_id: r.category_id,
        member_id: r.member_id || null,
        created_by: uid,
        created_at: serverTimestamp(),
      });
    });
    for (const rl of newRules) {
      const kw = norm(rl.keyword).slice(0, 60);
      if (kw.length < 2 || !catIds.has(rl.category_id)) continue;
      const existing = this.merchantRules().find((x) => x.type === rl.type && norm(x.keyword) === kw);
      if (existing) {
        await this.save(updateDoc(doc(this.col('rules'), existing.id), { category_id: rl.category_id }));
      } else {
        await this.save(setDoc(doc(this.col('rules')), { keyword: kw, type: rl.type, category_id: rl.category_id }));
      }
    }
    return rows.length;
  }

  /** Șterge o regulă personalizată pentru importul CSV. */
  async deleteMerchantRule(id: string): Promise<void> {
    await this.save(deleteDoc(doc(this.col('rules'), id)));
  }

  // ===================== Tranzacții recurente =====================

  private recurringBody(input: RecurringInput) {
    const category = this.categories().find((c) => c.id === input.category_id);
    if (!category) throw new AppError('Alegeți o categorie');
    if (category.type !== input.type) throw new AppError('Categoria nu se potrivește cu tipul tranzacției');
    if (input.member_id && !this.members().some((m) => m.id === input.member_id)) throw new AppError('Membrul nu există');
    const day = Number(input.day);
    if (!Number.isInteger(day) || day < 1 || day > 31) throw new AppError('Ziua din lună trebuie să fie între 1 și 31');
    return {
      type: input.type,
      amount: parseMoney(input.amount),
      day,
      category_id: category.id,
      member_id: input.member_id || null,
      description: text(input.description, 'descriere', 1, 200),
      active: input.active ?? true,
      last_generated_month: input.last_generated_month ?? null,
    };
  }

  /** Creează sau modifică un șablon de tranzacție recurentă lunară. */
  async saveRecurring(id: string | null, input: RecurringInput): Promise<void> {
    const body = this.recurringBody(input);
    if (id) await this.save(updateDoc(doc(this.col('recurring'), id), body));
    else await this.save(setDoc(doc(this.col('recurring')), body));
  }

  /** Activează sau pune pe pauză un șablon recurent. */
  async toggleRecurring(r: RecurringTemplate): Promise<void> {
    await this.save(updateDoc(doc(this.col('recurring'), r.id), { active: !r.active }));
  }

  /** Șterge definitiv un șablon recurent. */
  async deleteRecurring(id: string): Promise<void> {
    await this.save(deleteDoc(doc(this.col('recurring'), id)));
  }

  /** Generează tranzacțiile selectate pentru luna dată și marchează șabloanele ca generate. */
  async generateRecurring(items: { template: RecurringTemplate; date: string; amount: number | string }[], month: string): Promise<number> {
    if (items.length === 0) return 0;
    const uid = this.auth.user()!.id;
    await this.commitInChunks(items, (batch, item) => {
      const t = item.template;
      batch.set(doc(this.col('transactions')), {
        type: t.type,
        amount: parseMoney(item.amount),
        date: checkDate(item.date),
        category_id: t.category_id,
        member_id: t.member_id || null,
        description: t.description,
        created_by: uid,
        created_at: serverTimestamp(),
      });
      batch.update(doc(this.col('recurring'), t.id), { last_generated_month: month });
    });
    return items.length;
  }

  /**
   * Firestore acceptă cel mult 500 de scrieri într-un batch; împărțim lista în loturi de 400.
   * `write` adaugă un element în lot.
   */
  private async commitInChunks<T>(items: T[], write: (batch: WriteBatch, item: T) => void): Promise<void> {
    for (let i = 0; i < items.length; i += 400) {
      const batch = writeBatch(db);
      for (const item of items.slice(i, i + 400)) write(batch, item);
      await this.save(batch.commit());
    }
  }

  // ===================== Bugete =====================

  /** Setează limita lunară a unei categorii; 0 sau gol = fără buget (documentul se șterge). */
  async setBudget(categoryId: string, value: string | number | null): Promise<void> {
    const ref = doc(this.col('budgets'), categoryId); // id-ul bugetului = id-ul categoriei
    if (value === null || value === '' || Number(value) === 0) await this.save(deleteDoc(ref));
    else await this.save(setDoc(ref, { amount: parseMoney(value, 'Limita') }));
  }

  /** Salvează toate bugetele propuse deodată. */
  async applyBudgets(suggestions: BudgetSuggestion[]): Promise<number> {
    await this.commitInChunks(suggestions, (batch, s) => batch.set(doc(this.col('budgets'), s.category_id), { amount: s.suggested }));
    return suggestions.length;
  }

  // ===================== Pornire rapidă =====================

  /**
   * Salvează bugetul de pornire (logic/onboarding.ts), totul într-un singur lot:
   *  - un buget lunar pentru fiecare cheltuială (în afară de economii);
   *  - un șablon recurent pentru fiecare sumă fixă dată de utilizator (salariu, chirie, abonamente);
   *  - opțional, tranzacțiile acestor sume fixe în luna curentă (sunt reale, le-a scris utilizatorul);
   *  - opțional, obiectivul „Fond de urgență” = 3 luni de nevoi de bază.
   */
  async applyOnboarding(rows: PlanRow[], opts: { addThisMonth: boolean; emergencyGoal: boolean }): Promise<{ budgets: number; recurring: number }> {
    const uid = this.auth.user()!.id;
    const me = this.members().find((m) => m.user_id === uid)?.id ?? null;
    const byCode = new Map(this.categories().filter((c) => c.code).map((c) => [c.code!, { id: c.id }]));
    const month = currentMonth();
    type Op = (batch: WriteBatch) => void;
    const ops: Op[] = [];
    // Familiile create înainte de o categorie implicită nouă (ex. „Bonuri de masă”) o primesc acum.
    for (const code of new Set(rows.map((r) => r.code))) {
      const def = DEFAULT_CATEGORIES.find((c) => c.code === code);
      if (byCode.has(code) || !def) continue;
      const ref = doc(this.col('categories'));
      byCode.set(code, { id: ref.id });
      ops.push((b) => b.set(ref, def));
    }
    let budgets = 0;
    let recurring = 0;
    // Bugetul unei categorii poate veni din mai multe rânduri (ex. două salarii) → le adunăm.
    const budgetSum = new Map<string, number>();
    for (const r of rows) {
      const amount = Math.round(Number(r.amount) || 0);
      const cat = byCode.get(r.code);
      if (amount <= 0 || !cat) continue; // categoria a fost ștearsă sau suma pusă pe 0
      if (r.type === 'cheltuiala' && r.grp !== 'economii') budgetSum.set(cat.id, (budgetSum.get(cat.id) ?? 0) + amount);
      if (!r.recurring) continue;
      recurring++;
      const ref = doc(this.col('recurring'));
      const memberId = r.owner === 'eu' ? me : null;
      ops.push((b) => b.set(ref, {
        type: r.type, amount, day: r.day, category_id: cat.id, member_id: memberId, description: r.description,
        active: true, last_generated_month: opts.addThisMonth ? month : null,
      }));
      if (opts.addThisMonth) {
        ops.push((b) => b.set(doc(this.col('transactions')), {
          type: r.type, amount, date: recurringDateThisMonth(r.day), category_id: cat.id, member_id: memberId,
          description: r.description, created_by: uid, created_at: serverTimestamp(),
        }));
      }
    }
    for (const [categoryId, amount] of budgetSum) {
      budgets++;
      ops.push((b) => b.set(doc(this.col('budgets'), categoryId), { amount }));
    }
    if (opts.emergencyGoal) {
      const needs = rows.filter((r) => r.grp === 'nevoi').reduce((s, r) => s + (Number(r.amount) || 0), 0);
      if (needs > 0) {
        ops.push((b) => b.set(doc(this.col('goals')), { name: 'Fond de urgență', kind: 'urgenta', target_amount: Math.round(needs * 3 / 100) * 100, saved_amount: 0, deadline: null }));
      }
    }
    await this.commitInChunks(ops, (batch, op) => op(batch));
    return { budgets, recurring };
  }

  // ===================== Obiective =====================

  /** Verifică și „curăță” datele unui obiectiv înainte de salvare (nume, sumă țintă, termen). */
  private goalBody(g: GoalInput) {
    return {
      name: text(g.name, 'nume', 2, 60),
      kind: g.kind,
      target_amount: parseMoney(g.target_amount, 'Suma țintă'),
      saved_amount: g.saved_amount === undefined || g.saved_amount === null || g.saved_amount === '' || Number(g.saved_amount) === 0 ? 0 : parseMoney(g.saved_amount, 'Suma strânsă'),
      deadline: g.deadline ? checkDate(g.deadline, 'Termenul') : null,
    };
  }

  /** Creează un obiectiv nou (id = null) sau îl modifică pe unul existent. */
  async saveGoal(id: string | null, g: GoalInput): Promise<void> {
    const body = this.goalBody(g);
    if (id) await this.save(updateDoc(doc(this.col('goals'), id), body));
    else await this.save(setDoc(doc(this.col('goals')), body));
  }

  /** Șterge obiectivul împreună cu istoricul contribuțiilor lui. */
  async deleteGoal(id: string): Promise<void> {
    const batch = writeBatch(db);
    batch.delete(doc(this.col('goals'), id));
    for (const c of this.contributions().filter((x) => x.goal_id === id)) batch.delete(doc(this.col('contributions'), c.id));
    await this.save(batch.commit());
  }

  /**
   * Adaugă bani la un obiectiv. Pe lângă creșterea sumei strânse, înregistrează automat
   * o tranzacție în categoria „Economii și investiții”, ca bugetul lunar să arate banii puși deoparte.
   * Toate trei scrierile sunt într-un singur batch: reușesc împreună sau deloc.
   */
  async contribute(goalId: string, input: { amount: number | string; date?: string; member_id?: string | null; note?: string }): Promise<void> {
    const goal = this.goals().find((g) => g.id === goalId);
    if (!goal) throw new AppError('Obiectivul nu există');
    const amount = parseMoney(input.amount);
    const date = input.date ? checkDate(input.date) : todayIso();
    const memberId = input.member_id || null;
    const savings = this.categories().find((c) => c.code === 'economii');

    const batch = writeBatch(db);
    let txId: string | null = null;
    if (savings) {
      const txRef = doc(this.col('transactions'));
      txId = txRef.id;
      batch.set(txRef, { type: 'cheltuiala', amount, date, category_id: savings.id, member_id: memberId, description: `Economii: ${goal.name}`, created_by: this.auth.user()!.id, created_at: serverTimestamp() });
    }
    batch.set(doc(this.col('contributions')), { goal_id: goalId, member_id: memberId, transaction_id: txId, amount, date, note: (input.note ?? '').trim().slice(0, 120) });
    batch.update(doc(this.col('goals'), goalId), { saved_amount: increment(amount) }); // adunare sigură, chiar dacă scriu doi deodată
    await this.save(batch.commit());
  }

  /** Șterge o contribuție (și tranzacția asociată din Economii) și scade suma din obiectiv. */
  async deleteContribution(goalId: string, c: Pick<GoalContributionItem, 'id' | 'amount' | 'transaction_id'>): Promise<void> {
    const goal = this.goals().find((g) => g.id === goalId);
    if (!goal) throw new AppError('Obiectivul nu există');
    const nextSaved = Math.max(0, round2(goal.saved_amount - c.amount));
    const batch = writeBatch(db);
    batch.delete(doc(this.col('contributions'), c.id));
    batch.update(doc(this.col('goals'), goalId), { saved_amount: nextSaved });
    if (c.transaction_id && this.txDocs().some((t) => t.id === c.transaction_id)) {
      batch.delete(doc(this.col('transactions'), c.transaction_id));
    }
    await this.save(batch.commit());
  }

  // ===================== Membri =====================

  /** Creează sau modifică un membru al familiei (nume, adult/copil, anul nașterii, culoare). */
  async saveMember(id: string | null, m: { name: string; kind: 'adult' | 'copil'; birth_year: number | string | null; color: string }): Promise<void> {
    const year = new Date().getFullYear();
    const birth = m.birth_year === null || m.birth_year === '' ? null : Number(m.birth_year);
    if (birth !== null && (!Number.isInteger(birth) || birth < 1920 || birth > year)) throw new AppError('Anul nașterii nu este valid');
    const body = { name: text(m.name, 'nume', 1, 40), kind: m.kind, birth_year: birth, color: HEX_RE.test(m.color) ? m.color : '#257de0' };
    if (id) await this.save(updateDoc(doc(this.col('members'), id), body));
    else await this.save(setDoc(doc(this.col('members')), { ...body, user_id: null }));
  }

  /** Șterge un membru; tranzacțiile lui rămân, dar devin „comune”. Membrii cu cont nu se pot șterge. */
  async deleteMember(member: Member): Promise<void> {
    if (member.user_id) throw new AppError('Acest membru are cont în aplicație și nu poate fi șters de aici');
    // Tranzacțiile lui rămân, dar devin „comune” (fără membru).
    const own = this.txDocs().filter((t) => t.member_id === member.id);
    await this.commitInChunks(own, (batch, t) => batch.update(doc(this.col('transactions'), t.id), { member_id: null }));
    await this.save(deleteDoc(doc(this.col('members'), member.id)));
  }

  // ===================== Categorii =====================

  /** Creează sau modifică o categorie; nu permitem două categorii cu același nume. */
  async saveCategory(id: string | null, c: { name: string; type: TxType; grp: Grp | null; icon: string }): Promise<void> {
    const name = text(c.name, 'nume', 2, 40);
    if (this.categories().some((x) => x.id !== id && x.type === c.type && x.name.toLowerCase() === name.toLowerCase())) {
      throw new AppError('Există deja o categorie cu acest nume');
    }
    const body = { name, grp: c.type === 'venit' ? null : (c.grp ?? 'dorinte'), icon: categoryIcon(c.icon) };
    if (id) await this.save(updateDoc(doc(this.col('categories'), id), body));
    else await this.save(setDoc(doc(this.col('categories')), { ...body, type: c.type, code: null }));
  }

  /** Șterge o categorie doar dacă nu are tranzacții și nu e una de bază (ex. Salariu). */
  async deleteCategory(c: Category): Promise<void> {
    const used = this.txDocs().filter((t) => t.category_id === c.id).length;
    if (used > 0) throw new AppError(`Categoria are ${used} tranzacții. Mutați-le întâi în altă categorie.`);
    if (c.code && PROTECTED_CODES.includes(c.code)) throw new AppError('Această categorie este folosită de aplicație și nu poate fi ștearsă');
    const batch = writeBatch(db);
    batch.delete(doc(this.col('categories'), c.id));
    batch.delete(doc(this.col('budgets'), c.id)); // și bugetul ei, dacă exista
    await this.save(batch.commit());
  }

  // ===================== Familia =====================

  /** Schimbă numele familiei (doar administratorul are voie, vezi firestore.rules). */
  async renameHousehold(name: string): Promise<void> {
    await this.save(updateDoc(doc(db, 'households', this.hid), { name: text(name, 'numele familiei', 2, 60) }));
  }

  /** Generează un cod nou de invitație; cel vechi nu mai funcționează. */
  async regenerateInvite(): Promise<void> {
    const old = this.auth.household()?.invite_code;
    const code = newInviteCode();
    const batch = writeBatch(db);
    if (old) batch.delete(doc(db, 'invites', old));
    batch.set(doc(db, 'invites', code), { householdId: this.hid });
    batch.update(doc(db, 'households', this.hid), { inviteCode: code });
    await batch.commit(); // aici așteptăm mereu: fără internet codul nou nu ar fi valabil
  }

  /** Readaugă categoriile implicite care lipsesc (ex. după ștergeri). */
  async restoreDefaultCategories(): Promise<number> {
    const have = new Set(this.categories().map((c) => c.code).filter(Boolean));
    const missing = DEFAULT_CATEGORIES.filter((c) => !have.has(c.code));
    await this.commitInChunks(missing, (batch, c) => batch.set(doc(this.col('categories')), c));
    return missing.length;
  }

  // ===================== Ștergerea datelor =====================

  /**
   * Șterge toate datele familiei: tranzacțiile, bugetele, obiectivele, contribuțiile
   * și membrii fără cont. Rămân: conturile, familia, codul de invitație și categoriile.
   * Util după ce ați încercat datele demo. Întoarce numărul de tranzacții șterse.
   */
  async clearAllData(): Promise<number> {
    const n = this.txDocs().length;
    const refs = [
      ...this.txDocs().map((t) => doc(this.col('transactions'), t.id)),
      ...this.contributions().map((c) => doc(this.col('contributions'), c.id)),
      ...this.goals().map((g) => doc(this.col('goals'), g.id)),
      ...this.budgets().map((b) => doc(this.col('budgets'), b.category_id)),
      ...this.recurringDocs().map((r) => doc(this.col('recurring'), r.id)),
      ...this.members().filter((m) => !m.user_id).map((m) => doc(this.col('members'), m.id)), // membrii cu cont rămân
    ];
    await this.commitInChunks(refs, (batch, ref) => batch.delete(ref)); // câte 400-500 de ștergeri pe lot
    return n;
  }

  /**
   * „Restart total”: familia pornește de la zero, ca un cont nou.
   * Pe lângă ce șterge `clearAllData`, șterge și regulile de import, toate categoriile
   * (care apoi se recreează cele implicite, cu numele și iconițele originale)
   * (conversația cu asistentul se golește separat, din Setări). Rămân conturile, familia și codul de invitație.
   */
  async resetEverything(): Promise<void> {
    await this.clearAllData();
    const refs = [
      ...this.merchantRules().map((r) => doc(this.col('rules'), r.id)),
      ...this.categories().map((c) => doc(this.col('categories'), c.id)),
    ];
    await this.commitInChunks(refs, (batch, ref) => batch.delete(ref));
    await this.commitInChunks(DEFAULT_CATEGORIES, (batch, c) => batch.set(doc(this.col('categories')), c));
    // Conversația cu asistentul o golește pagina de Setări prin AssistantService.clearHistory()
    // (exact ca butonul „Conversație nouă”), ca să nu încărcăm aici modulul AI.
  }

  // ===================== Backup JSON =====================

  /** Construiește un pachet JSON cu toate datele financiare ale familiei (fără parole/e-mailuri). */
  exportBackup(): string {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      household: {
        name: this.auth.household()?.name ?? 'Familia',
        currency: this.auth.household()?.currency ?? 'RON',
      },
      categories: this.categories(),
      members: this.members(),
      transactions: this.txDocs(),
      budgets: this.budgets(),
      goals: this.goals(),
      contributions: this.contributions(),
      recurring: this.recurringDocs(),
      rules: this.merchantRules(),
    };
    return JSON.stringify(payload, null, 2);
  }

  /** Restaurează datele dintr-un backup JSON (doar într-o familie fără tranzacții). */
  async importBackup(jsonText: string): Promise<{ transactions: number; goals: number; budgets: number }> {
    if (this.txDocs().length > 0) {
      throw new AppError('Restaurarea din backup se poate face doar când familia nu are tranzacții. Folosiți întâi „Șterge toate datele”.');
    }
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(jsonText) as Record<string, unknown>;
    } catch {
      throw new AppError('Fișierul de backup nu este un JSON valid');
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed['transactions']) || !Array.isArray(parsed['categories'])) {
      throw new AppError('Structura fișierului de backup nu este recunoscută');
    }
    const uid = this.auth.user()!.id;

    // 1. Mapăm categoriile (după code sau nume) și creăm eventualele categorii personalizate lipsă.
    const catMap = new Map<string, string>();
    const existingCats = [...this.categories()];
    const newCats: Omit<Category, 'id'>[] = [];
    const rawCats = parsed['categories'] as Category[];
    const pendingCatMappings: { oldId: string; refId: string }[] = [];
    for (const c of rawCats) {
      const match = existingCats.find(
        (x) => (c.code && x.code === c.code) || (x.type === c.type && x.name.toLowerCase() === String(c.name ?? '').toLowerCase()),
      );
      if (match) {
        catMap.set(c.id, match.id);
      } else if (c.name && (c.type === 'venit' || c.type === 'cheltuiala')) {
        const ref = doc(this.col('categories'));
        catMap.set(c.id, ref.id);
        pendingCatMappings.push({ oldId: c.id, refId: ref.id });
        newCats.push({
          code: c.code ?? null,
          name: String(c.name).slice(0, 40),
          type: c.type,
          grp: c.type === 'venit' ? null : (c.grp ?? 'dorinte'),
          icon: categoryIcon(c.icon, c.code),
        });
      }
    }
    if (newCats.length > 0) {
      const b = writeBatch(db);
      newCats.forEach((c, idx) => b.set(doc(this.col('categories'), pendingCatMappings[idx].refId), c));
      await this.save(b.commit());
    }

    // 2. Mapăm membrii (după nume sau creăm membrii fără cont lipsă).
    const memMap = new Map<string, string>();
    const rawMembers = (Array.isArray(parsed['members']) ? parsed['members'] : []) as Member[];
    const newMembers: { refId: string; body: Omit<Member, 'id'> }[] = [];
    for (const m of rawMembers) {
      const existing = this.members().find((x) => x.name.toLowerCase() === String(m.name ?? '').toLowerCase());
      if (existing) {
        memMap.set(m.id, existing.id);
      } else if (m.name) {
        const ref = doc(this.col('members'));
        memMap.set(m.id, ref.id);
        newMembers.push({
          refId: ref.id,
          body: {
            name: String(m.name).slice(0, 40),
            kind: m.kind === 'copil' ? 'copil' : 'adult',
            birth_year: typeof m.birth_year === 'number' ? m.birth_year : null,
            color: HEX_RE.test(m.color) ? m.color : '#257de0',
            user_id: null,
          },
        });
      }
    }
    if (newMembers.length > 0) {
      await this.commitInChunks(newMembers, (b, m) => b.set(doc(this.col('members'), m.refId), m.body));
    }

    // 3. Obiectivele și contribuțiile.
    const rawGoals = (Array.isArray(parsed['goals']) ? parsed['goals'] : []) as GoalDoc[];
    const goalMap = new Map<string, string>();
    const goalWrites: { refId: string; body: Omit<GoalDoc, 'id'> }[] = [];
    for (const g of rawGoals) {
      const ref = doc(this.col('goals'));
      goalMap.set(g.id, ref.id);
      goalWrites.push({
        refId: ref.id,
        body: {
          name: String(g.name).slice(0, 60),
          kind: g.kind,
          target_amount: parseMoney(g.target_amount, 'Suma țintă'),
          saved_amount: Math.max(0, Number(g.saved_amount) || 0),
          deadline: g.deadline ? checkDate(g.deadline) : null,
        },
      });
    }
    await this.commitInChunks(goalWrites, (b, g) => b.set(doc(this.col('goals'), g.refId), g.body));

    // 4. Tranzacțiile.
    const rawTxs = parsed['transactions'] as TxDoc[];
    const txMap = new Map<string, string>();
    const txWrites: { refId: string; body: Record<string, unknown> }[] = [];
    for (const t of rawTxs) {
      const cid = catMap.get(t.category_id);
      if (!cid) continue;
      const ref = doc(this.col('transactions'));
      txMap.set(t.id, ref.id);
      txWrites.push({
        refId: ref.id,
        body: {
          type: t.type,
          amount: parseMoney(t.amount),
          date: checkDate(t.date),
          description: String(t.description ?? '').slice(0, 200),
          category_id: cid,
          member_id: t.member_id ? (memMap.get(t.member_id) ?? null) : null,
          created_by: uid,
          created_at: serverTimestamp(),
        },
      });
    }
    await this.commitInChunks(txWrites, (b, t) => b.set(doc(this.col('transactions'), t.refId), t.body));

    // 5. Bugetele, contribuțiile, șabloanele recurente și regulile CSV.
    const rawBudgets = (Array.isArray(parsed['budgets']) ? parsed['budgets'] : []) as Budget[];
    const budgetWrites = rawBudgets
      .map((b) => ({ cid: catMap.get(b.category_id), amount: Number(b.amount) }))
      .filter((b): b is { cid: string; amount: number } => Boolean(b.cid) && b.amount > 0);
    await this.commitInChunks(budgetWrites, (batch, b) => batch.set(doc(this.col('budgets'), b.cid), { amount: parseMoney(b.amount, 'Limita') }));

    const rawContribs = (Array.isArray(parsed['contributions']) ? parsed['contributions'] : []) as Contribution[];
    const contribWrites = rawContribs.filter((c) => goalMap.has(c.goal_id));
    await this.commitInChunks(contribWrites, (batch, c) =>
      batch.set(doc(this.col('contributions')), {
        goal_id: goalMap.get(c.goal_id)!,
        member_id: c.member_id ? (memMap.get(c.member_id) ?? null) : null,
        transaction_id: c.transaction_id ? (txMap.get(c.transaction_id) ?? null) : null,
        amount: parseMoney(c.amount),
        date: checkDate(c.date),
        note: String(c.note ?? '').slice(0, 120),
      }),
    );

    const rawRec = (Array.isArray(parsed['recurring']) ? parsed['recurring'] : []) as RecurringDoc[];
    const recWrites = rawRec.filter((r) => catMap.has(r.category_id));
    await this.commitInChunks(recWrites, (batch, r) =>
      batch.set(doc(this.col('recurring')), {
        type: r.type,
        amount: parseMoney(r.amount),
        day: Math.min(31, Math.max(1, Math.round(Number(r.day) || 1))),
        category_id: catMap.get(r.category_id)!,
        member_id: r.member_id ? (memMap.get(r.member_id) ?? null) : null,
        description: String(r.description ?? '').slice(0, 200),
        active: r.active ?? true,
        last_generated_month: r.last_generated_month ?? null,
      }),
    );

    const rawRules = (Array.isArray(parsed['rules']) ? parsed['rules'] : []) as MerchantRule[];
    const ruleWrites = rawRules.filter((r) => catMap.has(r.category_id) && String(r.keyword ?? '').trim().length >= 2);
    await this.commitInChunks(ruleWrites, (batch, r) =>
      batch.set(doc(this.col('rules')), {
        keyword: norm(r.keyword).slice(0, 60),
        type: r.type,
        category_id: catMap.get(r.category_id)!,
      }),
    );

    return { transactions: txWrites.length, goals: goalWrites.length, budgets: budgetWrites.length };
  }

  // ===================== Date demo =====================

  /**
   * Încarcă date demonstrative în familia curentă: 3 membri noi, tranzacții pe 7 luni,
   * bugete și obiective. Doar dacă familia nu are încă tranzacții (ca să nu amestecăm datele).
   */
  async loadDemo(): Promise<number> {
    if (this.txDocs().length > 0) throw new AppError('Datele demo se pot încărca doar într-o familie fără tranzacții');
    const me = this.members().find((m) => m.user_id === this.auth.user()?.id);
    if (!me) throw new AppError('Nu am găsit membrul asociat contului dvs.');
    const catId = new Map(this.categories().map((c) => [c.code, c.id]));
    const uid = this.auth.user()!.id;

    // 1. Membrii noi (id-urile le generăm local, ca să le putem folosi imediat în tranzacții).
    const ids: Record<string, string> = { me: me.id };
    const batch = writeBatch(db);
    for (const m of DEMO_EXTRA_MEMBERS) {
      const ref = doc(this.col('members'));
      ids[m.key] = ref.id;
      batch.set(ref, { name: m.name, kind: m.kind, birth_year: m.birth_year, color: m.color, user_id: null });
    }
    await this.save(batch.commit());

    // 2. Tranzacțiile, bugetele și obiectivele generate de logic/demo.ts.
    const demo = generateDemo({ me: ids['me'], partner: ids['partner'], kid1: ids['kid1'], kid2: ids['kid2'] });
    const txs = demo.transactions.filter((t) => catId.has(t.categoryCode));
    await this.commitInChunks(txs, (b, t) =>
      b.set(doc(this.col('transactions')), {
        type: t.type, amount: t.amount, date: t.date, description: t.description,
        category_id: catId.get(t.categoryCode), member_id: t.member_id, created_by: uid, created_at: serverTimestamp(),
      }),
    );
    const final = writeBatch(db);
    for (const b of demo.budgets) if (catId.has(b.categoryCode)) final.set(doc(this.col('budgets'), catId.get(b.categoryCode)!), { amount: b.amount });
    for (const r of demo.recurring) {
      if (!catId.has(r.categoryCode)) continue;
      final.set(doc(this.col('recurring')), {
        type: r.type,
        amount: r.amount,
        day: r.day,
        category_id: catId.get(r.categoryCode),
        member_id: r.member_id,
        description: r.description,
        active: true,
        last_generated_month: r.last_generated_month,
      });
    }
    for (const g of demo.goals) {
      const ref = doc(this.col('goals'));
      final.set(ref, { name: g.name, kind: g.kind, target_amount: g.target_amount, saved_amount: g.saved_amount, deadline: g.deadline });
      final.set(doc(this.col('contributions')), { goal_id: ref.id, member_id: me.id, transaction_id: null, amount: g.lastContribution, date: demo.contributionDate, note: 'Contribuție lunară' });
    }
    await this.save(final.commit());
    return txs.length;
  }
}
