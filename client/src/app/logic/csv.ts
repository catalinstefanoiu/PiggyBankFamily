/**
 * csv.ts — citirea și scrierea fișierelor CSV (extrase de cont, exporturi).
 *
 * Importul acceptă extrase de cont în formate uzuale: separator „,” sau „;”,
 * dată AAAA-LL-ZZ sau ZZ.LL.AAAA, sume cu virgulă sau cu punct. Fiecare rând primește
 * automat o categorie după cuvinte-cheie din descriere (ex. „Lidl” → Alimente).
 *
 * Aici doar „pregătim” rândurile; salvarea în Firestore o face StoreService.
 */
import type { Category, ImportResult, MerchantRule, Transaction, TxType } from '../core/models';

/** Împarte textul CSV în rânduri și coloane. Știe de ghilimele („"text; cu separator"”). */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, ''); // scoatem marcajul BOM pus de Excel la început
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  // Ghicim separatorul: cel care apare de mai multe ori pe primul rând.
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false; // suntem în interiorul unor ghilimele?
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"'; // două ghilimele la rând = o ghilimea în text
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(field.trim()); // s-a terminat o coloană
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++; // Windows folosește \r\n
      row.push(field.trim()); // s-a terminat un rând
      if (row.some((f) => f !== '')) rows.push(row); // sărim peste rândurile goale
      row = [];
      field = '';
    } else field += ch;
  }
  row.push(field.trim());
  if (row.some((f) => f !== '')) rows.push(row);
  return rows;
}

/** Litere mici, fără diacritice: „Piața” → „piata”, ca să comparăm ușor textele. */
export const norm = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();

/** Transformă „1.234,56 lei” sau „1,234.56” sau „-45” în număr. Întoarce null dacă nu e o sumă. */
export function parseAmount(raw: string): number | null {
  let s = raw.replace(/\s|lei|ron/gi, '');
  if (!s) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    // Avem și virgulă și punct: ultimul dintre ele e separatorul zecimal.
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (lastComma > -1) {
    s = s.replace(',', '.'); // „12,50” → „12.50”
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, ''); // „1.234” = o mie două sute...
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Transformă „2026-12-05” sau „5.12.2026” în „2026-12-05”. Întoarce null dacă nu e o dată. */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

/** Reguli de încadrare automată: primul cuvânt-cheie găsit în descriere decide categoria. */
const EXPENSE_RULES: [string, string[]][] = [
  ['restaurante', ['glovo', 'tazz', 'bolt food', 'foodpanda', 'restaurant', 'pizza', 'mcdonald', 'kfc', 'starbucks', 'cafenea', 'bistro', 'burger', 'shaorma', 'trattoria']],
  ['alimente', ['kaufland', 'lidl', 'carrefour', 'mega image', 'profi', 'auchan', 'penny', 'selgros', 'metro', 'piata', 'supermarket', 'la doi pasi', 'annabella']],
  ['abonamente', ['netflix', 'spotify', 'hbo', 'disney', 'youtube', 'icloud', 'apple.com', 'google one', 'amazon prime', 'voyo', 'sala', 'gym', 'world class', '7card']],
  ['transport', ['omv', 'petrom', 'mol ', 'rompetrol', 'lukoil', 'socar', 'benzin', 'motorina', 'carburant', 'uber', 'bolt', 'stb', 'metrorex', 'cfr', 'parcare', 'itp', 'service auto', 'rovinieta', 'vulcanizare']],
  ['utilitati', ['enel', 'engie', 'e.on', 'eon ', 'electrica', 'hidroelectrica', 'apa nova', 'apa canal', 'salubr', 'gaze', 'energie', 'intretinere']],
  ['telefon', ['digi', 'orange', 'vodafone', 'telekom', 'rcs', 'internet']],
  ['sanatate', ['farmacia', 'catena', 'dona', 'sensiblu', 'help net', 'regina maria', 'medlife', 'sanador', 'clinica', 'dentist', 'analize', 'pediatru']],
  ['vacante', ['booking', 'airbnb', 'hotel', 'wizz', 'ryanair', 'tarom', 'vacanta', 'cazare', 'pensiune']],
  ['cumparaturi', ['emag', 'altex', 'flanco', 'zara', 'h&m', 'decathlon', 'ikea', 'dedeman', 'pepco', 'sinsay', 'fashion days', 'about you', 'amazon', 'temu']],
  ['divertisment', ['cinema', 'teatru', 'concert', 'iabilet', 'bilet', 'steam', 'playstation', 'bowling']],
  ['educatie', ['gradinita', 'after school', 'after-school', 'scoala', 'rechizite', 'carturesti', 'librarie', 'meditatii']],
  ['locuinta', ['chirie', 'rata credit', 'ipotec', 'credit imobiliar']],
  ['asigurari', ['asigurare', 'rca', 'casco', 'allianz', 'groupama', 'omniasig', 'pad ']],
  ['cadouri', ['cadou', 'florarie', 'flori']],
  ['ingrijire', ['coafor', 'frizerie', 'salon', 'cosmetice', 'notino', 'sephora', 'manichiura']],
  ['sport', ['inot', 'bazin', 'tenis', 'fotbal', 'dans', 'karate']],
  ['economii', ['economii', 'depozit', 'investitie', 'titluri de stat', 'fidelis', 'tezaur']],
];

const INCOME_RULES: [string, string[]][] = [
  // Înaintea salariului: „tichete de masă aferente salariului” sunt bonuri, nu salariu.
  ['bonuri_masa', ['tichet', 'bonuri de masa', 'bon de masa', 'edenred', 'pluxee', 'sodexo', 'up romania', 'card de masa']],
  ['salariu', ['salariu', 'salary', 'drepturi salariale']],
  ['alocatii', ['alocatie', 'alocatia']],
  ['bonus', ['bonus', 'prima ', 'prime ']],
  ['freelance', ['factura', 'proiect', 'pfa', 'onorariu', 'colaborare']],
];

/** Cuvinte care arată că o sumă pozitivă este un venit (dacă fișierul nu are coloană de tip). */
const INCOME_HINTS = ['tichete de masa', 'alimentare card de masa', 'salariu', 'alocatie', 'incasare', 'transfer primit', 'dobanda', 'bonus', 'rambursare', 'onorariu'];

/** Ghicește codul categoriei după descriere; dacă nu găsește nimic: „altele” / „alte_venituri”. */
export function guessCategoryCode(description: string, type: TxType): string {
  const d = ` ${norm(description)} `; // spații la capete, ca „mol ” să se potrivească și la final
  const rules = type === 'venit' ? INCOME_RULES : EXPENSE_RULES;
  for (const [code, words] of rules) if (words.some((w) => d.includes(w))) return code;
  return type === 'venit' ? 'alte_venituri' : 'altele';
}

/** Extrage un cuvânt-cheie util dintr-o descriere bancară pentru o regulă CSV viitoare. */
export function suggestRuleKeyword(description: string): string {
  const cleaned = norm(description)
    .replace(/\b(srl|sa|pfa|pos|plata|card|romania|ro|bucuresti|brasov|cluj)\b/g, ' ')
    .replace(/[0-9*#/_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.split(' ').slice(0, 2).join(' ').slice(0, 40);
}

/** Un rând gata de salvat ca tranzacție. */
export interface ImportRow {
  type: TxType;
  amount: number;
  date: string;
  description: string;
  category_id: string;
  matchedBy?: 'rule' | 'csv' | 'keyword' | 'fallback';
}

/**
 * Citește fișierul CSV și pregătește tranzacțiile de adăugat.
 * Sare peste rândurile greșite (cu motivul) și peste dublurile tranzacțiilor existente.
 */
export function planImport(
  csv: string,
  categories: Category[],
  existing: Transaction[],
  customRules: MerchantRule[] = [],
): { rows: ImportRow[]; result: ImportResult } {
  const rows = parseCsv(csv);
  if (rows.length < 2) return { rows: [], result: { imported: 0, duplicates: 0, skipped: [{ line: 1, reason: 'Fișierul nu are rânduri de date' }] } };

  // Găsim coloanele după numele din capul de tabel (în română sau engleză).
  const header = rows[0].map(norm);
  const find = (...names: string[]) => header.findIndex((h) => names.some((n) => h.includes(n)));
  const iDate = find('data', 'date');
  // „tranzactie” doar ca ultimă variantă și nu pe coloana datei (băncile scriu des „Data tranzactie”).
  const iDescMain = find('descriere', 'description', 'detalii', 'beneficiar', 'explicatie');
  const iDesc = iDescMain >= 0 ? iDescMain : header.findIndex((h, i) => i !== iDate && h.includes('tranzactie'));
  const iAmount = find('suma', 'amount', 'valoare');
  const iDebit = find('debit');
  const iCredit = find('credit');
  const iType = find('tip', 'type');
  const iCat = find('categorie', 'category');
  if (iDate < 0 || (iAmount < 0 && iDebit < 0 && iCredit < 0)) {
    return { rows: [], result: { imported: 0, duplicates: 0, skipped: [{ line: 1, reason: 'Capul de tabel trebuie să conțină cel puțin coloanele „data” și „suma” (sau „debit”/„credit”)' }] } };
  }

  const byCode = new Map(categories.filter((c) => c.code).map((c) => [c.code as string, c.id]));
  // „Amprenta” fiecărei tranzacții existente, ca să recunoaștem dublurile.
  const key = (date: string, amount: number, type: TxType, description: string) => `${date}|${amount}|${type}|${description}`;
  const seen = new Set(existing.map((t) => key(t.date, t.amount, t.type, t.description)));
  const out: ImportRow[] = [];
  const result: ImportResult = { imported: 0, duplicates: 0, skipped: [] };

  rows.slice(1).forEach((r, idx) => {
    const line = idx + 2; // +1 pentru capul de tabel, +1 pentru că oamenii numără de la 1
    const date = parseDate(r[iDate] ?? '');
    if (!date) return void result.skipped.push({ line, reason: 'dată invalidă' });
    const description = ((iDesc >= 0 ? r[iDesc] : '') ?? '').slice(0, 200);

    // Suma: dintr-o coloană „suma” sau din coloanele separate „debit” (ieșiri) / „credit” (intrări).
    let value: number | null = null;
    let type: TxType | null = null;
    if (iAmount >= 0) value = parseAmount(r[iAmount] ?? '');
    if (value === null && iDebit >= 0 && r[iDebit]) {
      value = parseAmount(r[iDebit]);
      type = 'cheltuiala';
    }
    if (value === null && iCredit >= 0 && r[iCredit]) {
      value = parseAmount(r[iCredit]);
      type = 'venit';
    }
    if (value === null || value === 0) return void result.skipped.push({ line, reason: 'sumă invalidă' });

    // Tipul: din coloana „tip”, din semnul sumei sau din cuvinte ca „salariu”.
    if (iType >= 0 && r[iType]) {
      const t = norm(r[iType]);
      type = t.startsWith('ven') || t.startsWith('inc') || t === 'credit' ? 'venit' : 'cheltuiala';
    } else if (!type) {
      if (value < 0) type = 'cheltuiala';
      else type = INCOME_HINTS.some((h) => norm(description).includes(h)) ? 'venit' : 'cheltuiala';
    }
    const amount = Math.round(Math.abs(value) * 100) / 100;
    if (amount > 10_000_000) return void result.skipped.push({ line, reason: 'sumă prea mare' });

    // Categoria: din coloana „categorie”, apoi din regulile familiei, apoi ghicită după descriere.
    const catIds = new Set(categories.map((c) => c.id));
    let categoryId: string | undefined;
    let matchedBy: ImportRow['matchedBy'] = 'keyword';
    if (iCat >= 0 && r[iCat]) {
      categoryId = categories.find((c) => c.type === type && norm(c.name) === norm(r[iCat]))?.id;
      if (categoryId) matchedBy = 'csv';
    }
    if (!categoryId && customRules.length > 0) {
      const nd = norm(description);
      const rule = customRules.find((rl) => rl.type === type && catIds.has(rl.category_id) && nd.includes(norm(rl.keyword)));
      if (rule) {
        categoryId = rule.category_id;
        matchedBy = 'rule';
      }
    }
    if (!categoryId) {
      const code = guessCategoryCode(description, type);
      categoryId = byCode.get(code);
      matchedBy = code === 'altele' || code === 'alte_venituri' ? 'fallback' : 'keyword';
    }
    if (!categoryId) return void result.skipped.push({ line, reason: 'nu am găsit o categorie potrivită' });

    const k = key(date, amount, type, description);
    if (seen.has(k)) {
      result.duplicates++;
      return;
    }
    seen.add(k); // ca să prindem și dublurile din același fișier
    out.push({ type, amount, date, description, category_id: categoryId, matchedBy });
    result.imported++;
  });
  return { rows: out, result };
}

/** Pune o celulă între ghilimele dacă textul conține separatorul, ghilimele sau rânduri noi. */
const csvCell = (v: string | number) => {
  const s = String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Creează textul CSV (cu „;”, cum îl deschide Excel în română) pentru tranzacțiile date. */
export function exportCsv(transactions: Transaction[]): string {
  const lines = ['data;tip;categorie;membru;descriere;suma'];
  // Exportul e în ordine cronologică (cele mai vechi primele).
  for (const t of [...transactions].reverse()) {
    lines.push([t.date, t.type, t.category_name, t.member_name ?? 'comun', t.description, t.amount.toFixed(2).replace('.', ',')].map(csvCell).join(';'));
  }
  return '﻿' + lines.join('\r\n'); // BOM-ul ajută Excel să afișeze corect diacriticele
}
