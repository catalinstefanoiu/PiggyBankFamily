/**
 * advisor.ts — asistentul financiar „Pușculița AI”.
 *
 * Funcționează în două moduri:
 *  - „gemini”: întrebarea + un REZUMAT al datelor familiei (doar sume agregate, fără e-mailuri
 *    sau descrieri de tranzacții) sunt trimise modelului Gemini prin Firebase AI Logic
 *    (vezi core/assistant.service.ts), care formulează un răspuns personalizat;
 *  - „local”: dacă Gemini nu e disponibil (fără internet, limită atinsă, neconfigurat), un motor
 *    de reguli scris de noi răspunde la întrebările frecvente, din aceleași cifre.
 *
 * Fișierul conține doar logică pură (fără Firebase), ca să poată fi testat ușor.
 */
import type { BudgetRow, Goal, Insight, MemberStat, MonthTotals, Subscription, TrendPoint, WindowAverages } from '../core/models';
import {
  budgetStatus,
  computeInsights,
  currentMonth,
  todayIso,
  goalsWithPlan,
  lei,
  memberStats,
  monthLabel,
  monthsText,
  monthTotals,
  pct,
  rule503020,
  shiftMonth,
  subscriptions,
  trend,
  windowAverages,
  type FinData,
} from './finance';

// ---------- Contextul financiar al familiei ----------

/** Tot ce știe asistentul despre familie pentru luna analizată. */
export interface AdvisorContext {
  month: string;
  household: { name: string; currency: string };
  members: MemberStat[];
  sharedExpenses: number;
  cur: MonthTotals;
  prev: MonthTotals;
  avg: WindowAverages;
  trend: TrendPoint[];
  budgets: BudgetRow[];
  goals: Goal[];
  subs: Subscription[];
  insights: Insight[];
}

/** Adună contextul din datele familiei (calculele vin din finance.ts). */
export function buildContext(data: FinData, household: { name: string; currency: string }, month: string, now = new Date()): AdvisorContext {
  const ms = memberStats(data, month);
  return {
    month,
    household,
    members: ms.members,
    sharedExpenses: ms.sharedExpenses,
    cur: monthTotals(data, month),
    prev: monthTotals(data, shiftMonth(month, -1)),
    avg: windowAverages(data, month, now),
    trend: trend(data, month, 6),
    budgets: budgetStatus(data, month, now),
    goals: goalsWithPlan(data, now),
    subs: subscriptions(data, month, now),
    insights: computeInsights(data, month, now),
  };
}

/** Rezumatul trimis modelului: doar agregate (fără e-mailuri, parole sau descrieri complete de tranzacții). */
export function snapshotForLLM(ctx: AdvisorContext, now = new Date()): Record<string, unknown> {
  const r = (n: number) => Math.round(n);
  const year = now.getFullYear();
  const weekday = ['duminică', 'luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă'][now.getDay()];
  const adults = ctx.members.filter((m) => m.kind === 'adult').length;
  return {
    azi: `${todayIso(now)} (${weekday})`, // ca modelul să înțeleagă „ieri”, „pe 3”, „săptămâna trecută”
    moneda: ctx.household.currency,
    luna_analizata: monthLabel(ctx.month),
    luna_in_curs: ctx.month === currentMonth(now),
    familie: {
      nume: ctx.household.name,
      numar_membri: ctx.members.length,
      adulti: adults,
      copii: ctx.members.length - adults,
      membri: ctx.members.map((m) => ({
        nume: m.name,
        tip: m.kind,
        varsta: m.birth_year ? year - m.birth_year : null,
        venit_luna: r(m.income),
        cheltuieli_atribuite_luna: r(m.expenses),
      })),
      cheltuieli_comune_luna: r(ctx.sharedExpenses),
    },
    luna: {
      venituri: r(ctx.cur.income),
      cheltuieli_consum: r(ctx.cur.expenses),
      nevoi: r(ctx.cur.needs),
      dorinte: r(ctx.cur.wants),
      pus_deoparte: r(ctx.cur.saved),
      sold_ramas: r(ctx.cur.balance),
      rata_economisire: ctx.cur.savingsRate === null ? null : pct(ctx.cur.savingsRate),
      pe_categorii: ctx.cur.byCategory.map((c) => ({ categorie: c.name, grup: c.grp, suma: r(c.total) })),
    },
    medie_lunara_ultimele_luni_complete: {
      luni: ctx.avg.months.map(monthLabel),
      venituri: r(ctx.avg.income),
      cheltuieli_consum: r(ctx.avg.expenses),
      nevoi: r(ctx.avg.needs),
      dorinte: r(ctx.avg.wants),
      pus_deoparte: r(ctx.avg.saved),
      rata_economisire: ctx.avg.savingsRate === null ? null : pct(ctx.avg.savingsRate),
      pe_categorii: ctx.avg.byCategory.map((c) => ({ categorie: c.name, grup: c.grp, suma: r(c.total) })),
    },
    evolutie_6_luni: ctx.trend.map((t) => ({ luna: t.label, venituri: r(t.income), cheltuieli: r(t.expenses), pus_deoparte: r(t.saved) })),
    bugete: ctx.budgets
      .filter((b) => b.limit)
      .map((b) => ({ categorie: b.name, limita: r(b.limit ?? 0), cheltuit: r(b.spent), status: b.status })),
    obiective_economisire: ctx.goals.map((g) => ({
      nume: g.name,
      tip: g.kind,
      tinta: r(g.target_amount),
      strans: r(g.saved_amount),
      termen: g.deadline,
      necesar_lunar: g.monthlyNeeded === null ? null : r(g.monthlyNeeded),
    })),
    abonamente: ctx.subs.map((s) => ({ nume: s.name, pe_luna: r(s.monthly) })),
    observatii_automate: ctx.insights.map((i) => `${i.title}. ${i.text}`),
  };
}

// ---------- Motorul local (fără internet) ----------

/** Litere mici, fără diacritice (ca „cheltuim” să se potrivească și cu „cheltuim”). */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[ţ]/g, 't')
    .replace(/[ş]/g, 's');
}

import { APP_GUIDE_FOR_LLM, appHelp } from './app-guide';

/** Tipurile de întrebări pe care le recunoaște motorul local. */
export type Intent =
  | 'greeting'
  | 'invest'
  | 'emergency'
  | 'subscriptions'
  | 'savingsTarget'
  | 'reduce'
  | 'overspend'
  | 'budget'
  | 'members'
  | 'goals'
  | 'summary';

/** Cuvintele-cheie pentru fiecare tip de întrebare (ordinea contează: prima potrivire câștigă). */
const INTENTS: [Intent, RegExp][] = [
  ['invest', /invest|bursa|etf|actiun|titluri de stat|tezaur|fidelis|pensie|pilon|dobanda|depozit/],
  ['emergency', /urgent|neprevazut|rezerva|plasa de siguranta|fond de/],
  ['subscriptions', /abonament|netflix|spotify|streaming|hbo|disney/],
  ['savingsTarget', /cat (ar trebui|sa|putem|pot).*(economis|pune|strang)|cat economis|cat sa punem/],
  ['reduce', /reduc|taie|taiem|tai |renunt|mai putin|ce (pot|putem|as putea|am putea)|cum (economisim|economisesc|strangem)/],
  ['overspend', /prea mult|cheltui|unde (se duc|merg|pleaca)|pe ce/],
  ['budget', /buget|limita|plafon/],
  ['members', /copil|copii|membr|persoan|sotie|sotul|sot |partener|fiecare/],
  ['goals', /obiectiv|vacant|casa|avans|masina|apartament|strangem pentru|economisim pentru/],
  ['summary', /rezumat|raport|cum stam|situati|luna asta|luna aceasta|bilant/],
  ['greeting', /^(salut|buna|hello|hei|hey|ce poti|ce stii|ajutor|help)/],
];

/** Ghicește despre ce întreabă utilizatorul: prima expresie regulată care se potrivește câștigă. */
export function detectIntent(message: string): Intent {
  const q = normalize(message);
  for (const [intent, re] of INTENTS) if (re.test(q)) return intent;
  return 'summary';
}

/** Transformă o listă de rânduri într-o listă cu liniuțe (Markdown). */
const bullet = (lines: string[]) => lines.map((l) => `- ${l}`).join('\n');

/** Cifrele de bază: media lunilor complete dacă există, altfel luna selectată. */
function baseFigures(ctx: AdvisorContext) {
  const useAvg = ctx.avg.monthsWithData > 0;
  const income = useAvg ? ctx.avg.income : ctx.cur.income;
  const expenses = useAvg ? ctx.avg.expenses : ctx.cur.expenses;
  const needs = useAvg ? ctx.avg.needs : ctx.cur.needs;
  const wants = useAvg ? ctx.avg.wants : ctx.cur.wants;
  const cats = useAvg ? ctx.avg.byCategory : ctx.cur.byCategory;
  const period = useAvg ? `media ultimelor ${ctx.avg.monthsWithData} luni complete` : monthLabel(ctx.month);
  return { income, expenses, needs, wants, cats, period };
}

/** Avertismentul adăugat la sfaturile despre investiții. */
const DISCLAIMER = '_Informații generale, cu scop educativ — nu înlocuiesc sfatul unui consultant financiar autorizat._';

/** Răspunsul motorului local: alege tipul întrebării și compune un răspuns din cifrele familiei. */
export function localAnswer(ctx: AdvisorContext, message: string): string {
  // Întrebările despre folosirea aplicației („Unde adaug o cheltuială?”) au răspuns și fără date.
  const help = appHelp(message);
  if (help) return help;
  const intent = detectIntent(message);
  const f = baseFigures(ctx);
  const left = f.income - f.expenses;
  const rate = f.income > 0 ? left / f.income : 0;
  const nMembers = ctx.members.length || 1;

  if (f.income === 0 && f.expenses === 0) {
    return 'Încă nu am date suficiente. Adăugați veniturile și cheltuielile (sau importați un extras de cont în format CSV din pagina **Tranzacții**) și revin cu o analiză completă.';
  }

  switch (intent) {
    case 'greeting':
      return [
        `Bună! Sunt **Pușculița AI** și am analizat datele familiei ${ctx.household.name}.`,
        `Pe scurt (${f.period}): venituri **${lei(f.income)}**, cheltuieli **${lei(f.expenses)}**, rată de economisire **${pct(rate)}**.`,
        'Mă puteți întreba, de exemplu:',
        bullet([
          '„Unde cheltuim prea mult?”',
          '„Ce am putea reduce?”',
          '„Cât ar trebui să economisim lunar?”',
          '„Cum ne facem un fond de urgență?”',
          '„Merită să investim? De unde începem?”',
        ]),
      ].join('\n\n');

    case 'overspend': {
      const r = rule503020({ income: f.income, needs: f.needs, wants: f.wants });
      const top = f.cats.slice(0, 5).map((c) => `**${c.name}**: ${lei(c.total)} (${pct(c.total / f.income)} din venit)`);
      const verdict =
        rate < 0
          ? ` Cheltuiți cu **${lei(-left)}** mai mult decât câștigați.`
          : rate < 0.2
            ? `Rămân **${lei(left)}** pe lună (**${pct(rate)}** din venit), sub ținta de 20%.`
            : `Rămân **${lei(left)}** pe lună (**${pct(rate)}** din venit) — peste ținta de 20%, bravo!`;
      const parts = [`Pentru o familie de ${nMembers} persoane, cu venituri de **${lei(f.income)}** pe lună (${f.period}):`, verdict];
      if (r) {
        parts.push(
          `Regula 50/30/20: nevoi **${pct(r.needs.share)}** (țintă 50%), dorințe **${pct(r.wants.share)}** (țintă 30%), economii **${pct(r.savings.share)}** (țintă 20%).`,
        );
      }
      parts.push('Cele mai mari categorii:', bullet(top));
      const wantsOver = f.wants - f.income * 0.3;
      if (wantsOver > 0) parts.push(`Dorințele sunt cu **${lei(wantsOver)}** peste pragul de 30%: acolo e primul loc unde merită tăiat.`);
      return parts.join('\n\n');
    }

    case 'reduce': {
      const wants = f.cats.filter((c) => c.grp !== 'nevoi').slice(0, 4);
      const ideas: Record<string, string> = {
        restaurante: 'gătiți acasă 2–3 seri în plus pe săptămână și planificați meniul',
        cumparaturi: 'regula celor 48 de ore înainte de orice cumpărătură peste 200 lei',
        abonamente: 'păstrați doar abonamentele folosite luna trecută; rotiți platformele de streaming',
        divertisment: 'alternați ieșirile plătite cu activități gratuite (parc, muzee în zile gratuite)',
        vacante: 'rezervați din timp și setați un buget fix de vacanță, strâns lunar',
        cadouri: 'stabiliți un plafon pe persoană înainte de sărbători',
        ingrijire: 'reduceți frecvența serviciilor sau căutați abonamente/pachete',
        sport: 'verificați dacă toate abonamentele sportive sunt folosite',
      };
      const lines = wants.map((c) => {
        const save = c.total * 0.2;
        const idea = (c.code && ideas[c.code]) || 'stabiliți un buget lunar și urmăriți-l în aplicație';
        return `**${c.name}** (${lei(c.total)}/lună): ${idea} → minus 20% = **${lei(save)}/lună**, **${lei(save * 12)}/an**`;
      });
      const total = wants.reduce((s, c) => s + c.total * 0.2, 0);
      const parts = [`Am căutat unde se poate tăia fără să afecteze nevoile de bază (${f.period}):`, bullet(lines)];
      parts.push(`Împreună: **${lei(total)} pe lună**, adică **${lei(total * 12)} pe an**. Setați aceste ținte ca bugete în pagina **Bugete**, iar eu vă anunț când vă apropiați de limită.`);
      const needsShare = f.income > 0 ? f.needs / f.income : 0;
      if (needsShare > 0.55)
        parts.push(`Și la nevoi (${pct(needsShare)} din venit) merită o verificare anuală: refinanțarea creditului, oferte la utilități și telefonie, asigurări.`);
      return parts.join('\n\n');
    }

    case 'savingsTarget': {
      const target = f.income * 0.2;
      const gap = target - left;
      const parts = [
        `Ținta recomandată de regula 50/30/20 este **20% din venit**, adică **${lei(target)} pe lună** pentru voi (${lei(target * 12)} pe an).`,
        gap > 0
          ? `Acum rămân în medie **${lei(left)}** (${pct(rate)}). Vă lipsesc **${lei(gap)}** pe lună — de obicei se recuperează din restaurante, cumpărături și abonamente.`
          : `Acum rămân în medie **${lei(left)}** (${pct(rate)}), deci sunteți deja peste țintă.`,
        'Ordinea în care aș împărți economiile:',
        bullet([
          'mai întâi fondul de urgență (3–6 luni de cheltuieli esențiale);',
          'apoi obiectivele cu termen (vacanță, avans locuință, educația copiilor);',
          'apoi investiții pe termen lung, cu bani de care nu aveți nevoie 5+ ani.',
        ]),
        'Sfat practic: un transfer automat în ziua salariului funcționează mai bine decât „ce rămâne la final de lună”.',
      ];
      return parts.join('\n\n');
    }

    case 'emergency': {
      const ef = ctx.goals.find((g) => g.kind === 'urgenta');
      const min = f.needs * 3;
      const max = f.needs * 6;
      const parts = [
        `Cheltuielile esențiale ale familiei sunt în medie **${lei(f.needs)} pe lună** (locuință, utilități, alimente, transport, sănătate, educație).`,
        `Un fond de urgență sănătos acoperă **3–6 luni**: între **${lei(min)}** și **${lei(max)}**.`,
      ];
      if (ef) {
        const months = f.needs > 0 ? ef.saved_amount / f.needs : 0;
        parts.push(`Aveți strânși **${lei(ef.saved_amount)}**, adică **${monthsText(months)}** acoperite.`);
        if (ef.saved_amount < min) {
          const perMonth = (min - ef.saved_amount) / 12;
          parts.push(`Ca să ajungeți la 3 luni într-un an, puneți deoparte **${lei(perMonth)} pe lună**.`);
        }
      } else {
        parts.push('Nu aveți încă un obiectiv de tip „Fond de urgență”: creați-l din pagina **Obiective** ca să-i urmăriți progresul.');
      }
      parts.push('Țineți fondul într-un loc sigur și ușor accesibil (cont de economii sau depozit cu retragere rapidă), separat de contul curent.');
      return parts.join('\n\n');
    }

    case 'invest': {
      const ef = ctx.goals.find((g) => g.kind === 'urgenta');
      const efOk = ef ? ef.saved_amount >= f.needs * 3 : false;
      const monthly = Math.max(0, left * 0.5);
      const parts = [
        'Ordinea priorităților înainte de a investi:',
        bullet([
          `fără datorii scumpe (carduri de credit, credite de consum) — ${'le plătiți întâi pe acestea'};`,
          `fond de urgență de 3–6 luni — ${ef ? `aveți ${lei(ef.saved_amount)} (${efOk ? 'suficient ' : 'încă sub 3 luni'})` : 'nu l-ați definit încă'};`,
          'bani de care nu aveți nevoie în următorii 5+ ani.',
        ]),
      ];
      if (rate > 0 && monthly > 0) {
        parts.push(
          `Din cei ${lei(left)} rămași lunar, de exemplu **${lei(monthly)}/lună** investiți constant 10 ani, la un randament *ipotetic* de 6%/an, ar ajunge la aproximativ **${lei(futureValue(monthly, 0.06, 10))}** (din care ${lei(monthly * 120)} depuși). Puteți încerca alte scenarii în **Obiective → Simulator**.`,
        );
      }
      parts.push(
        'Principii generale: diversificare (multe companii/țări, nu o singură acțiune), costuri mici, investiții regulate lunar, orizont lung. Instrumentele cu risc mic (de ex. titlurile de stat) au randamente mai mici, dar mai previzibile; acțiunile pot scădea mult pe termen scurt.',
        DISCLAIMER,
      );
      return parts.join('\n\n');
    }

    case 'subscriptions': {
      if (ctx.subs.length === 0) return 'Nu am găsit abonamente în ultimele luni. Dacă aveți, adăugați-le la categoria **Abonamente** ca să le pot urmări.';
      const total = ctx.subs.reduce((s, x) => s + x.monthly, 0);
      return [
        `Am găsit **${ctx.subs.length} abonamente**, în total **${lei(total)}/lună** (${lei(total * 12)}/an):`,
        bullet(ctx.subs.map((s) => `${s.name}: ${lei(s.monthly)}/lună (${lei(s.yearly)}/an)`)),
        'Întrebarea de control pentru fiecare: „L-am folosit în ultimele 30 de zile?” Platformele de streaming pot fi și rotite: una pe lună în loc de toate deodată.',
      ].join('\n\n');
    }

    case 'budget': {
      const set = ctx.budgets.filter((b) => b.limit);
      if (set.length === 0) {
        return 'Nu aveți încă bugete setate. În pagina **Bugete**, butonul „Propune bugete” calculează limite pe baza mediei ultimelor 3 luni, ajustate după regula 50/30/20.';
      }
      const lines = set
        .sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0))
        .map((b) => {
          const icon = b.status === 'depasit' ? '**Depășit** ·' : b.status === 'aproape' ? '**Aproape** ·' : 'OK ·';
          const proj = b.projected && b.limit && b.projected > b.limit ? ` — în ritmul ăsta ajungeți la ${lei(b.projected)}` : '';
          return `${icon} ${b.name}: ${lei(b.spent)} din ${lei(b.limit ?? 0)} (${pct(b.pct ?? 0)})${proj}`;
        });
      return [`Situația bugetelor pentru ${monthLabel(ctx.month)}:`, bullet(lines)].join('\n\n');
    }

    case 'members': {
      const adults = ctx.members.filter((m) => m.kind === 'adult');
      const kids = ctx.members.filter((m) => m.kind === 'copil');
      const perPerson = f.expenses / nMembers;
      const parts = [
        `Familia are **${nMembers} membri** (${adults.length} adulți, ${kids.length} copii). Cheltuiala medie este de **${lei(perPerson)} pe persoană** pe lună.`,
      ];
      const earners = ctx.members.filter((m) => m.income > 0);
      if (earners.length > 0 && ctx.cur.income > 0) {
        parts.push(
          `Cine aduce veniturile în ${monthLabel(ctx.month)}:`,
          bullet(earners.map((m) => `${m.name}: ${lei(m.income)} (${pct(m.income / ctx.cur.income)})`)),
        );
      }
      const spenders = ctx.members.filter((m) => m.expenses > 0);
      if (spenders.length > 0) {
        parts.push(
          'Cheltuieli atribuite fiecăruia luna aceasta (restul sunt comune):',
          bullet([...spenders.map((m) => `${m.name}: ${lei(m.expenses)}`), `comune: ${lei(ctx.sharedExpenses)}`]),
        );
      }
      if (adults.length >= 2)
        parts.push('Pentru cupluri funcționează bine un cont comun pentru cheltuielile casei, alimentat proporțional cu veniturile, plus o sumă personală pentru fiecare.');
      return parts.join('\n\n');
    }

    case 'goals': {
      if (ctx.goals.length === 0) return 'Nu aveți obiective de economisire. Creați unul în pagina **Obiective** (fond de urgență, vacanță, avans locuință) și calculez cât trebuie pus deoparte lunar.';
      const lines = ctx.goals.map((g) => {
        const need = g.monthlyNeeded ? ` — necesar ${lei(g.monthlyNeeded)}/lună până la ${g.deadline}` : '';
        return `**${g.name}**: ${lei(g.saved_amount)} din ${lei(g.target_amount)} (${pct(g.progress)})${need}`;
      });
      const totalNeeded = ctx.goals.reduce((s, g) => s + (g.monthlyNeeded ?? 0), 0);
      const parts = ['Obiectivele familiei:', bullet(lines)];
      if (totalNeeded > 0)
        parts.push(
          totalNeeded <= Math.max(0, left)
            ? `Toate obiectivele cer **${lei(totalNeeded)}/lună**, iar vouă vă rămân ${lei(left)}: sunt realizabile.`
            : `Toate obiectivele cer **${lei(totalNeeded)}/lună**, dar rămân doar ${lei(Math.max(0, left))}. Fie amânați un termen, fie reduceți din dorințe.`,
        );
      return parts.join('\n\n');
    }

    case 'summary':
    default: {
      const c = ctx.cur;
      const top = ctx.insights.filter((i) => i.level !== 'good').slice(0, 3);
      const parts = [
        `**${monthLabel(ctx.month)}** pe scurt: venituri **${lei(c.income)}**, cheltuieli **${lei(c.expenses)}**, puși deoparte **${lei(c.saved)}**, sold rămas **${lei(c.balance)}**.`,
      ];
      if (ctx.prev.txCount > 0 && ctx.prev.expenses > 0) {
        const diff = c.expenses - ctx.prev.expenses;
        parts.push(`Față de luna trecută, cheltuielile sunt ${diff >= 0 ? 'mai mari' : 'mai mici'} cu **${lei(Math.abs(diff))}**${ctx.month === currentMonth() ? ' (luna e încă în curs)' : ''}.`);
      }
      if (top.length > 0) parts.push('Ce aș urmări:', bullet(top.map((i) => `**${i.title}** — ${i.text}`)));
      return parts.join('\n\n');
    }
  }
}

/** Cât strângi dacă pui lunar aceeași sumă, cu dobândă compusă (formula valorii viitoare). */
export function futureValue(monthly: number, annualRate: number, years: number): number {
  const r = annualRate / 12;
  const n = years * 12;
  return monthly * ((Math.pow(1 + r, n) - 1) / r);
}

// ---------- Instrucțiunile pentru modelul AI ----------

/** „Fișa postului” asistentului: cum să răspundă și ce să nu facă (trimisă la fiecare conversație). */
export const SYSTEM_PROMPT = `Ești „Pușculița AI”, asistentul de educație financiară din aplicația Pușculița, folosită de cupluri și familii din România ca să-și organizeze veniturile, cheltuielile, economiile și investițiile.

Cum lucrezi:
- Răspunzi mereu în limba română, cald și direct, ca un prieten priceput la bani, fără jargon inutil.
- Te bazezi pe datele familiei primite mai jos (sume în lei). Citezi cifre concrete din ele: sume, procente, categorii, membri. Nu inventezi tranzacții sau sume care nu apar în date; dacă lipsește o informație, spui ce ar trebui adăugat în aplicație.
- Când ești întrebat unde se cheltuie prea mult sau ce se poate reduce, compari cheltuielile cu venitul (regula 50/30/20: ~50% nevoi, ~30% dorințe, ~20% economii) și cu media ultimelor luni, apoi propui 2–4 măsuri concrete, fiecare cu economia estimată pe lună și pe an.
- Ții cont de componența familiei (adulți, copii, vârste) când faci recomandări.
- Despre investiții dai doar informații generale, educative: ordinea priorităților (datorii scumpe, fond de urgență de 3–6 luni, apoi investiții pe termen lung), diversificare, costuri, orizont de timp și riscuri. Nu recomanzi acțiuni, fonduri sau produse anume ca fiind potrivite pentru ei și nu promiți randamente; pentru decizii personalizate îi îndrumi către un consultant financiar autorizat.
- Dacă luna analizată este în curs, ții cont că datele ei sunt parțiale și te sprijini pe media lunilor complete.
- Răspunsurile sunt scurte: cel mult 200 de cuvinte, cu liste cu liniuță și **bold** pentru cifrele importante. Fără tabele și fără titluri.
- Ai la dispoziție unelte care caută în datele familiei: tranzacțiile unei luni (după categorie, comerciant, membru), totalurile lunii, starea bugetelor și obiectivele. Pentru orice cifră detaliată folosești uneltele; nu inventezi sume și nu aduni singur din memorie.
- Când utilizatorul vrea să adauge o tranzacție, să schimbe un buget sau să pună bani la un obiectiv, folosești uneltele care încep cu „propune”. Propunerea apare ca un card, iar utilizatorul trebuie să apese „Confirm”: spune-i asta. Nu spui niciodată că ai salvat sau ai modificat ceva.
- Pentru date relative („ieri”, „pe 3”, „sâmbătă”) folosești data de azi din câmpul „azi” din datele de mai jos și trimiți data exactă (YYYY-MM-DD).
- Nu repeta o propunere deja făcută. Dacă utilizatorul scrie „da”, „ok” sau „confirm”, îi spui să apese butonul „Confirm” de pe card; nu faci o propunere nouă identică.
- Răspunzi și la întrebări despre folosirea aplicației („unde găsesc...”, „cum adaug...”), cu drumul exact până la buton, folosind doar ghidul de mai jos. Nu inventa butoane sau pagini care nu apar în ghid.

Ghidul aplicației Pușculița:
${APP_GUIDE_FOR_LLM}`;
