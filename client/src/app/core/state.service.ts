/**
 * state.service.ts — servicii mici, folosite de toate paginile:
 *  - MonthService: luna selectată în bara de sus (săgețile ‹ ›);
 *  - ToastService: notificările scurte din partea de jos a ecranului;
 *  - ThemeService: tema luminoasă / întunecată, păstrată în browser.
 */
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { currentMonth, shiftMonth } from '../logic/finance';
import { monthLabel } from './format';

/** Tema vizuală a aplicației (luminoasă sau întunecată), salvată în localStorage. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly dark = signal<boolean>(this.readInitial());

  constructor() {
    effect(() => {
      const isDark = this.dark();
      document.documentElement.classList.toggle('dark', isDark);
      try {
        localStorage.setItem('pusculita_theme', isDark ? 'dark' : 'light');
      } catch {
        // Ignorăm dacă browserul blochează localStorage (ex. mod privat strict).
      }
    });
  }

  toggle(): void {
    this.dark.update((d) => !d);
  }

  private readInitial(): boolean {
    try {
      const saved = localStorage.getItem('pusculita_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch {
      // Ignorăm
    }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  }
}

/** Luna selectată în bara de sus; toate paginile o folosesc. */
@Injectable({ providedIn: 'root' })
export class MonthService {
  readonly month = signal(currentMonth());
  readonly label = computed(() => monthLabel(this.month()));
  /** Este luna de azi? (nu putem merge în viitor) */
  readonly isCurrent = computed(() => this.month() === currentMonth());

  /** Mergi la luna anterioară. */
  prev(): void {
    this.month.update((m) => shiftMonth(m, -1));
  }
  /** Mergi la luna următoare (doar până la luna curentă). */
  next(): void {
    if (!this.isCurrent()) this.month.update((m) => shiftMonth(m, 1));
  }
  /** Revino la luna de azi. */
  reset(): void {
    this.month.set(currentMonth());
  }
}

/** Notificări scurte, afișate cu MatSnackBar (Angular Material). */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly snack = inject(MatSnackBar);

  /** Mesaj obișnuit (ex. „Tranzacție salvată”), dispare singur după 3,5 secunde. */
  show(text: string): void {
    this.snack.open(text, 'OK', { duration: 3500 });
  }
  /** Mesaj de eroare, cu buton „Închide”, vizibil mai mult timp. */
  error(text: string): void {
    this.snack.open(text, 'Închide', { duration: 6000, panelClass: 'snack-error' });
  }
}
