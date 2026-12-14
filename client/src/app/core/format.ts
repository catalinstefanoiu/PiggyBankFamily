/**
 * format.ts — afișarea frumoasă a valorilor, în stil românesc.
 *
 * Conține:
 *  - funcții simple: lei(1234.5) → „1.235 lei”, pct(0.2) → „20%”, dateLabel('2026-12-13') → „13 dec 2026”;
 *  - „pipe”-uri Angular: aceleași funcții, folosite direct în șabloane, ex. {{ suma | lei }};
 *  - etichete și culori comune (grupe de categorii, tipuri de obiective, paleta graficelor).
 */
import { Pipe, PipeTransform } from '@angular/core';

// Intl.NumberFormat formatează numerele după regulile limbii: în română „1.234,50”.
const nf = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Sumă în lei, rotunjită (sau cu 2 zecimale). Pentru valori lipsă afișează „—”. */
export function lei(n: number | null | undefined, decimals = false): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `${(decimals ? nf2 : nf).format(n)} lei`;
}

/** Procent din fracție: 0.25 → „25%”. */
export function pct(x: number | null | undefined): string {
  if (x === null || x === undefined || Number.isNaN(x)) return '—';
  return `${Math.round(x * 100)}%`;
}

const MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
const MONTHS_SHORT = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Numele lunii: „2026-12” → „decembrie 2026” (sau scurt: „dec 26”). */
export function monthLabel(month: string, short = false): string {
  const [y, m] = month.split('-').map(Number);
  return short ? `${MONTHS_SHORT[m - 1]} ${String(y).slice(2)}` : `${MONTHS[m - 1]} ${y}`;
}

/** Data în format scurt: „2026-12-13” → „13 dec 2026”. */
export function dateLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
}

/** Data de azi ca text „YYYY-MM-DD” (formatul folosit în baza de date). */
export function todayIso(): string {
  return dateToIso(new Date());
}

/** Date (din MatDatepicker) → „YYYY-MM-DD”, după ora locală (fără decalaj de fus orar). */
export function dateToIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** „YYYY-MM-DD” (de la server) → Date pentru MatDatepicker. */
export function isoToDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Numele afișate pentru grupele regulii 50/30/20 și pentru tipurile de obiective. */
export const GRP_LABEL: Record<string, string> = { nevoi: 'Nevoi', dorinte: 'Dorințe', economii: 'Economii' };
export const GOAL_KIND_LABEL: Record<string, string> = {
  urgenta: 'Fond de urgență',
  vacanta: 'Vacanță',
  locuinta: 'Locuință',
  educatie: 'Educație',
  investitii: 'Investiții',
  altul: 'Altul',
};
export const GOAL_KIND_ICON: Record<string, string> = { // nume de iconițe Material
  urgenta: 'emergency',
  vacanta: 'beach_access',
  locuinta: 'cottage',
  educatie: 'school',
  investitii: 'trending_up',
  altul: 'flag',
};

/** Paleta categorială validată (ordine fixă) — folosită pentru membri și serii de grafice. */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

// ----- Pipe-uri: transformă o valoare direct în șablon, ex. {{ 1500 | lei }} → „1.500 lei” -----

@Pipe({ name: 'lei' })
export class LeiPipe implements PipeTransform {
  /** transform() este metoda pe care Angular o apelează pentru {{ valoare | lei }}. */
  transform(value: number | null | undefined, decimals = false): string {
    return lei(value, decimals);
  }
}

@Pipe({ name: 'pct' })
export class PctPipe implements PipeTransform {
  /** {{ 0.25 | pct }} → „25%” */
  transform(value: number | null | undefined): string {
    return pct(value);
  }
}

@Pipe({ name: 'monthLabel' })
export class MonthLabelPipe implements PipeTransform {
  /** {{ '2026-12' | monthLabel }} → „decembrie 2026” */
  transform(value: string, short = false): string {
    return monthLabel(value, short);
  }
}

@Pipe({ name: 'dateLabel' })
export class DateLabelPipe implements PipeTransform {
  /** {{ '2026-12-13' | dateLabel }} → „13 dec 2026” */
  transform(value: string): string {
    return dateLabel(value);
  }
}

/** Markdown minimal pentru răspunsurile asistentului: paragrafe, liste cu liniuță, **bold**, _italic_. */
@Pipe({ name: 'markdown' })
export class MarkdownPipe implements PipeTransform {
  /** Transformă textul asistentului în HTML sigur (se afișează cu [innerHTML]). */
  transform(text: string | null | undefined): string {
    if (!text) return '';
    // Întâi „neutralizăm” caracterele HTML (<, >, &), ca un text să nu poată injecta cod în pagină.
    const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const inline = (s: string) =>
      escape(s)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[\s(])_(.+?)_(?=[\s).,!?]|$)/g, '$1<em>$2</em>')
        .replace(/(^|[\s(])\*(.+?)\*(?=[\s).,!?]|$)/g, '$1<em>$2</em>');
    // Textul se împarte în blocuri (separate de rânduri goale): listă cu liniuțe, listă numerotată sau paragraf.
    const blocks = text.trim().split(/\n{2,}/);
    return blocks
      .map((block) => {
        const lines = block.split('\n');
        if (lines.every((l) => /^\s*[-•*]\s+/.test(l))) {
          return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-•*]\s+/, ''))}</li>`).join('')}</ul>`;
        }
        if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) {
          return `<ol>${lines.map((l) => `<li>${inline(l.replace(/^\s*\d+[.)]\s+/, ''))}</li>`).join('')}</ol>`;
        }
        return `<p>${lines.map(inline).join('<br>')}</p>`;
      })
      .join('');
  }
}

/** Toate pipe-urile de mai sus, ca o paginile să le poată importa dintr-o dată. */
export const FORMAT_PIPES = [LeiPipe, PctPipe, MonthLabelPipe, DateLabelPipe, MarkdownPipe] as const;
