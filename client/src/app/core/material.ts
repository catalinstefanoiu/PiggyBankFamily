/**
 * material.ts — setările comune pentru Angular Material, adaptate limbii române.
 *
 * Aici se „traduc” textele componentelor (ex. paginatorul tabelului), se învață calendarul
 * să citească date ca „13.12.2026” și se aleg aspectele implicite (câmpuri, carduri, notificări).
 */
import { Injectable, Provider } from '@angular/core';
import { MAT_CARD_CONFIG } from '@angular/material/card';
import { DateAdapter, MAT_DATE_FORMATS, MAT_DATE_LOCALE, MAT_NATIVE_DATE_FORMATS, NativeDateAdapter } from '@angular/material/core';
import { MAT_FORM_FIELD_DEFAULT_OPTIONS } from '@angular/material/form-field';
import { MAT_ICON_DEFAULT_OPTIONS } from '@angular/material/icon';
import { MatPaginatorIntl } from '@angular/material/paginator';
import { MAT_SNACK_BAR_DEFAULT_OPTIONS } from '@angular/material/snack-bar';

/** Textele paginatorului Angular Material, în română. */
@Injectable()
export class RoPaginatorIntl extends MatPaginatorIntl {
  override itemsPerPageLabel = 'Pe pagină:';
  override nextPageLabel = 'Pagina următoare';
  override previousPageLabel = 'Pagina anterioară';
  override firstPageLabel = 'Prima pagină';
  override lastPageLabel = 'Ultima pagină';
  /** Textul „1–15 din 33” de sub tabel. */
  override getRangeLabel = (page: number, pageSize: number, length: number): string => {
    if (length === 0) return '0 din 0';
    const start = page * pageSize;
    return `${start + 1}–${Math.min(start + pageSize, length)} din ${length}`;
  };
}

/** Adaptor de date pentru MatDatepicker care înțelege și formatul românesc „13.12.2026”. */
@Injectable()
export class RoDateAdapter extends NativeDateAdapter {
  /** Încearcă întâi formatul românesc zi.lună.an; altfel lasă adaptorul standard să citească data. */
  override parse(value: unknown, parseFormat?: unknown): Date | null {
    if (typeof value === 'string') {
      const m = value.trim().match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
      if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
    }
    return super.parse(value, parseFormat);
  }
}

/**
 * Setările implicite pentru componentele Angular Material folosite în aplicație:
 * câmpuri „outline”, iconițe Material Symbols (incluse local, merg și fără internet),
 * carduri cu contur, notificări (snackbar) în colțul din dreapta-jos, calendar (datepicker) în română.
 */
export const MATERIAL_PROVIDERS: Provider[] = [
  { provide: MAT_FORM_FIELD_DEFAULT_OPTIONS, useValue: { appearance: 'outline', subscriptSizing: 'dynamic' } },
  { provide: MAT_ICON_DEFAULT_OPTIONS, useValue: { fontSet: 'material-symbols-rounded' } },
  { provide: MAT_CARD_CONFIG, useValue: { appearance: 'outlined' } },
  { provide: MAT_SNACK_BAR_DEFAULT_OPTIONS, useValue: { duration: 3500, horizontalPosition: 'end', verticalPosition: 'bottom' } },
  { provide: MatPaginatorIntl, useClass: RoPaginatorIntl },
  { provide: DateAdapter, useClass: RoDateAdapter },
  { provide: MAT_DATE_LOCALE, useValue: 'ro-RO' },
  { provide: MAT_DATE_FORMATS, useValue: MAT_NATIVE_DATE_FORMATS },
];
