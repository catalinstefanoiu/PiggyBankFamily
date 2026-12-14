/**
 * widgets.ts — componente mici, refolosite pe mai multe pagini:
 *  - <app-kpi>: un card cu un indicator (ex. „Cheltuieli: 10.144 lei”);
 *  - <app-insights>: lista de observații și sfaturi automate;
 *  - <app-rule-bar>: bara regulii 50/30/20 (nevoi / dorințe / economii);
 *  - <app-budget-progress>: cât s-a cheltuit dintr-un buget, cu stare (OK / Aproape / Depășit).
 */
import { Component, computed, input } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { pct } from '../core/format';
import type { BudgetRow, Insight, Rule503020 } from '../core/models';
import { FORMAT_PIPES } from '../core/format';

// Fiecare nivel de importanță are o iconiță și un nume (nu doar o culoare, pentru accesibilitate).
const LEVEL_ICON: Record<string, string> = { critical: 'error', warning: 'warning', tip: 'lightbulb', good: 'check_circle' };
const LEVEL_LABEL: Record<string, string> = { critical: 'Critic', warning: 'Atenție', tip: 'Sfat', good: 'Bine' };

/** Card cu un indicator (KPI): etichetă, valoare mare, detaliu, iconiță. */
@Component({
  selector: 'app-kpi',
  imports: [MatCardModule, MatIconModule],
  template: `
    <mat-card class="kpi">
      <div class="kpi-top">
        <span class="kpi-label">{{ label() }}</span>
        <span class="kpi-icon" [attr.data-tone]="tone()"><mat-icon>{{ icon() }}</mat-icon></span>
      </div>
      <span class="kpi-value">{{ value() }}</span>
      <span class="kpi-delta" [class]="hintClass()">{{ hint() }}</span>
    </mat-card>
  `,
})
export class KpiComponent {
  readonly label = input('');
  readonly value = input<string | number>('');
  readonly hint = input('');
  readonly hintClass = input('muted');
  readonly icon = input('insights');
  readonly tone = input<'income' | 'expense' | 'save' | 'rate' | 'neutral'>('neutral');
}

/** Lista de observații automate (cu iconiță + etichetă, nu doar culoare). */
@Component({
  selector: 'app-insights',
  imports: [MatIconModule, ...FORMAT_PIPES],
  template: `
    <ul class="insights">
      @for (i of items(); track i.id) {
        <li class="insight" [attr.data-level]="i.level">
          <mat-icon class="insight-icon" aria-hidden="true">{{ icon(i.level) }}</mat-icon>
          <div>
            <p class="insight-title"><span class="sr-only">{{ label(i.level) }}: </span>{{ i.title }}</p>
            <p class="insight-text">{{ i.text }}</p>
            @if (i.impactYear && i.impactYear > 0) {
              <span class="chip good"><mat-icon>savings</mat-icon>Potențial: {{ i.impactYear | lei }}/an</span>
            }
          </div>
        </li>
      } @empty {
        <li class="muted">Nicio observație deocamdată.</li>
      }
    </ul>
  `,
})
export class InsightsComponent {
  readonly insights = input<Insight[]>([]);
  readonly limit = input(50);
  protected readonly items = computed(() => this.insights().slice(0, this.limit()));
  /** Iconița potrivită nivelului (critic, atenție, sfat, bine). */
  protected icon(level: string): string {
    return LEVEL_ICON[level] ?? 'info';
  }
  /** Numele nivelului (ex. „Atenție”), citit de cititoarele de ecran. */
  protected label(level: string): string {
    return LEVEL_LABEL[level] ?? '';
  }
}

/** Bara segmentată pentru regula 50/30/20: nevoi / dorințe / economii, cu ținta marcată. */
@Component({
  selector: 'app-rule-bar',
  imports: [...FORMAT_PIPES],
  template: `
    @if (rule(); as r) {
      <div class="rule">
        <div class="rule-head">
          <span>{{ title() }}</span>
          <span class="muted small">venit {{ r.income | lei }}</span>
        </div>
        <div class="rule-bar" role="img" [attr.aria-label]="aria()">
          <span class="seg needs" [style.width.%]="w(r.needs.share)"></span>
          <span class="seg wants" [style.width.%]="w(r.wants.share)"></span>
          <span class="seg savings" [style.width.%]="w(r.savings.share)"></span>
          <i class="target" style="left: 50%"></i>
          <i class="target" style="left: 80%"></i>
        </div>
        <div class="rule-legend">
          <span><i class="dot needs"></i>Nevoi <strong>{{ r.needs.share | pct }}</strong> <em>/ 50%</em></span>
          <span><i class="dot wants"></i>Dorințe <strong>{{ r.wants.share | pct }}</strong> <em>/ 30%</em></span>
          <span><i class="dot savings"></i>Economii <strong>{{ r.savings.share | pct }}</strong> <em>/ 20%</em></span>
        </div>
      </div>
    } @else {
      <!-- Titlul rămâne vizibil, ca cele două bare goale (luna și media) să nu arate același text de două ori. -->
      <p class="muted"><strong>{{ title() }}:</strong> încă nu există venituri înregistrate.</p>
    }
  `,
})
export class RuleBarComponent {
  readonly rule = input<Rule503020 | null>(null);
  readonly title = input('');
  /** Lățimea unui segment în procente, limitată între 0 și 100. */
  protected w(share: number): number {
    return Math.max(0, Math.min(100, share * 100));
  }
  /** Descrierea barei pentru cititoarele de ecran (persoane cu deficiențe de vedere). */
  protected aria(): string {
    const r = this.rule();
    if (!r) return '';
    return `Nevoi ${pct(r.needs.share)}, dorințe ${pct(r.wants.share)}, economii ${pct(r.savings.share)} din venit`;
  }
}

/** Progresul unui buget (mat-progress-bar), cu starea scrisă și iconiță: OK / Aproape / Depășit. */
@Component({
  selector: 'app-budget-progress',
  imports: [MatProgressBarModule, MatIconModule, ...FORMAT_PIPES],
  template: `
    <mat-progress-bar mode="determinate" [value]="fill()" class="status-bar" [attr.data-status]="row().status" [attr.aria-label]="'Buget ' + row().name" />
    <div class="progress-meta">
      <span>{{ row().spent | lei }} din {{ row().limit | lei }}</span>
      <span class="status-label" [attr.data-status]="row().status">
        <mat-icon>{{ statusIcon() }}</mat-icon>{{ statusText() }}
      </span>
    </div>
  `,
})
export class BudgetProgressComponent {
  readonly row = input.required<BudgetRow>();
  protected readonly fill = computed(() => Math.min(100, (this.row().pct ?? 0) * 100));
  protected readonly statusIcon = computed(() => {
    const s = this.row().status;
    return s === 'depasit' ? 'error' : s === 'aproape' ? 'warning' : 'check_circle';
  });
  protected readonly statusText = computed(() => {
    const r = this.row();
    if (r.status === 'depasit') return `Depășit (${pct(r.pct)})`;
    if (r.status === 'aproape') return `Aproape (${pct(r.pct)})`;
    if (r.status === 'ok') return pct(r.pct);
    return 'Fără buget';
  });
}
