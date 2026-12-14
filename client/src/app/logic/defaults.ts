/**
 * defaults.ts — valorile de pornire ale unei familii noi.
 *
 * Conține categoriile implicite (create automat la înregistrare), culorile membrilor,
 * tipurile de obiective și generatorul codului de invitație.
 */
import type { Category, GoalKind } from '../core/models';

/** Categoriile pe care le primește fiecare familie nouă. `code` le identifică în calcule și la importul CSV. */
export const DEFAULT_CATEGORIES: Omit<Category, 'id'>[] = [
  { code: 'salariu', name: 'Salariu', type: 'venit', grp: null, icon: 'work' },
  { code: 'bonus', name: 'Bonusuri și prime', type: 'venit', grp: null, icon: 'celebration' },
  { code: 'freelance', name: 'Activități independente', type: 'venit', grp: null, icon: 'laptop_mac' },
  { code: 'alocatii', name: 'Alocații copii', type: 'venit', grp: null, icon: 'child_care' },
  // Bonurile (tichetele) de masă primite de la angajator: un venit care se poate cheltui doar pe alimente.
  { code: 'bonuri_masa', name: 'Bonuri de masă', type: 'venit', grp: null, icon: 'lunch_dining' },
  { code: 'alte_venituri', name: 'Alte venituri', type: 'venit', grp: null, icon: 'add_card' },

  { code: 'locuinta', name: 'Locuință (chirie/rată)', type: 'cheltuiala', grp: 'nevoi', icon: 'home' },
  { code: 'utilitati', name: 'Utilități', type: 'cheltuiala', grp: 'nevoi', icon: 'lightbulb' },
  { code: 'alimente', name: 'Alimente', type: 'cheltuiala', grp: 'nevoi', icon: 'shopping_cart' },
  { code: 'transport', name: 'Transport', type: 'cheltuiala', grp: 'nevoi', icon: 'directions_car' },
  { code: 'sanatate', name: 'Sănătate', type: 'cheltuiala', grp: 'nevoi', icon: 'medication' },
  { code: 'educatie', name: 'Educație și creșă', type: 'cheltuiala', grp: 'nevoi', icon: 'school' },
  { code: 'asigurari', name: 'Asigurări', type: 'cheltuiala', grp: 'nevoi', icon: 'shield' },
  { code: 'telefon', name: 'Telefon și internet', type: 'cheltuiala', grp: 'nevoi', icon: 'smartphone' },

  { code: 'restaurante', name: 'Restaurante și livrări', type: 'cheltuiala', grp: 'dorinte', icon: 'restaurant' },
  { code: 'cumparaturi', name: 'Cumpărături', type: 'cheltuiala', grp: 'dorinte', icon: 'shopping_bag' },
  { code: 'divertisment', name: 'Divertisment', type: 'cheltuiala', grp: 'dorinte', icon: 'movie' },
  { code: 'abonamente', name: 'Abonamente', type: 'cheltuiala', grp: 'dorinte', icon: 'subscriptions' },
  { code: 'vacante', name: 'Vacanțe', type: 'cheltuiala', grp: 'dorinte', icon: 'flight' },
  { code: 'cadouri', name: 'Cadouri', type: 'cheltuiala', grp: 'dorinte', icon: 'redeem' },
  { code: 'sport', name: 'Sport și hobby', type: 'cheltuiala', grp: 'dorinte', icon: 'sports_soccer' },
  { code: 'ingrijire', name: 'Îngrijire personală', type: 'cheltuiala', grp: 'dorinte', icon: 'spa' },
  { code: 'altele', name: 'Alte cheltuieli', type: 'cheltuiala', grp: 'dorinte', icon: 'inventory_2' },

  { code: 'economii', name: 'Economii și investiții', type: 'cheltuiala', grp: 'economii', icon: 'savings' },
];

/**
 * Iconițele categoriilor sunt nume din Material Symbols (ex. „shopping_cart”), afișate cu <mat-icon>.
 * Familiile create mai demult au încă emoji salvate; `categoryIcon` le traduce în iconițe Material:
 * după codul categoriei, după emoji, sau o iconiță generică.
 */
const ICON_BY_CODE: Record<string, string> = Object.fromEntries(DEFAULT_CATEGORIES.map((c) => [c.code, c.icon]));
const ICON_BY_EMOJI: Record<string, string> = {
  '🏷️': 'label', '🐶': 'pets', '🐱': 'pets', '🍺': 'local_bar', '☕': 'local_cafe', '🚌': 'directions_bus', '⛽': 'local_gas_station',
  '🧾': 'receipt_long', '💳': 'credit_card', '🏦': 'account_balance', '📚': 'menu_book', '🎮': 'sports_esports', '👕': 'checkroom',
  '🔧': 'build', '🧸': 'toys', '💰': 'savings', '🏠': 'home', '🛒': 'shopping_cart', '🍽️': 'restaurant', '🎁': 'redeem',
};

/** Numele iconiței Material pentru o categorie (acceptă și valori vechi, cu emoji). */
export function categoryIcon(icon: string | null | undefined, code?: string | null): string {
  const v = (icon ?? '').trim();
  if (/^[a-z0-9_]{2,40}$/.test(v)) return v; // deja un nume Material
  return (code && ICON_BY_CODE[code]) || ICON_BY_EMOJI[v] || 'label';
}

/** Iconițele din care se poate alege la o categorie nouă (Setări → Categorie nouă). */
export const ICON_CHOICES = [
  'label', 'home', 'lightbulb', 'shopping_cart', 'directions_car', 'local_gas_station', 'directions_bus', 'medication', 'school',
  'shield', 'smartphone', 'restaurant', 'local_cafe', 'shopping_bag', 'checkroom', 'movie', 'subscriptions', 'flight', 'redeem',
  'sports_soccer', 'fitness_center', 'spa', 'pets', 'child_care', 'toys', 'build', 'receipt_long', 'credit_card',
  'account_balance', 'savings', 'lunch_dining', 'work', 'celebration', 'laptop_mac', 'add_card', 'payments', 'inventory_2',
];

/** Categorii pe care aplicația le folosește intern, deci nu pot fi șterse. */
export const PROTECTED_CODES = ['economii', 'altele', 'alte_venituri'];

/** Culorile date pe rând membrilor familiei (pentru grafice și etichete). */
export const MEMBER_COLORS = ['#257de0', '#f47230', '#00b894', '#6a4ce2', '#ee7fac', '#008a17'];

export const GOAL_KINDS: GoalKind[] = ['urgenta', 'vacanta', 'locuinta', 'educatie', 'investitii', 'altul'];

/**
 * Cod de invitație din 6 caractere, ex. „K7M2QX”.
 * Alfabetul nu conține 0/O și 1/I, ca să nu fie confundate când codul e dictat.
 * crypto.getRandomValues dă numere aleatoare sigure (nu Math.random).
 */
export function newInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}
