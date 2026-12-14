/**
 * dashboard.page.ts — Tabloul de bord: situația familiei pe luna selectată.
 *
 * Arată indicatorii principali (venituri, cheltuieli, economii, rata de economisire),
 * evoluția pe 6 luni, cheltuielile pe categorii, regula 50/30/20, bugetele, sfaturile
 * automate și ultimele tranzacții. Toate cifrele sunt calculate în logic/finance.ts.
 */
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import { OnboardingService } from '../shared/onboarding.component';
import { DataService } from '../core/data.service';
import { errorMessage } from '../core/errors';
import { FORMAT_PIPES, lei, monthLabel, pct, SERIES } from '../core/format';
import { MonthService, ToastService } from '../core/state.service';
import { overview } from '../logic/finance';
import { ChartComponent, groupedBars, horizontalBars } from '../shared/chart.component';
import { BudgetProgressComponent, InsightsComponent, KpiComponent, RuleBarComponent } from '../shared/widgets';

@Component({
  selector: 'app-dashboard',
  imports: [
    RouterLink, ChartComponent, InsightsComponent, RuleBarComponent, BudgetProgressComponent, KpiComponent,
    MatCardModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, ...FORMAT_PIPES,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>Tablou de bord</h1>
        <p class="muted">Situația familiei pentru {{ month.label() }}{{ month.isCurrent() ? ' (luna în curs)' : '' }}</p>
      </div>
      @if (data.loaded() && data.txDocs().length === 0) {
        <!-- Familie fără date: oferim încărcarea datelor demonstrative -->
        <button mat-stroked-button type="button" (click)="loadDemo()" [disabled]="loadingDemo()">
          <mat-icon>dataset</mat-icon>{{ loadingDemo() ? 'Se încarcă…' : 'Încarcă date demo' }}
        </button>
      }
    </div>

    @if (onboarding.isEmpty()) {
      <!-- Familie nouă: pornirea rapidă (bugete estimate din câteva cifre) -->
      <section class="ob-cta">
        <span class="ob-cta-icon"><mat-icon>bolt</mat-icon></span>
        <div class="ob-cta-text">
          <h2>Hai să pornim în 2 minute</h2>
          <p class="muted">Treceți veniturile și câteva cheltuieli mari; aplicația estimează restul și vă propune bugetele lunare.</p>
        </div>
        <button mat-flat-button type="button" (click)="onboarding.start()"><mat-icon>play_arrow</mat-icon>Începe acum</button>
      </section>
    }

    @if (o(); as o) {
      <section class="kpis">
        <app-kpi label="Venituri" icon="trending_up" tone="income" [value]="lei(o.current.income)"
                 [hint]="delta(o.current.income, o.previous.income)" [hintClass]="o.current.income >= o.previous.income ? 'up' : 'muted'" />
        <app-kpi label="Cheltuieli" icon="shopping_cart" tone="expense" [value]="lei(o.current.expenses)"
                 [hint]="delta(o.current.expenses, o.previous.expenses)" [hintClass]="o.current.expenses <= o.previous.expenses ? 'down-good' : 'up-bad'" />
        <app-kpi label="Puși deoparte" icon="savings" tone="save" [value]="lei(o.current.saved)" [hint]="'sold rămas: ' + lei(o.current.balance)" />
        <app-kpi label="Rata de economisire" icon="percent" tone="rate" [value]="pct(o.current.savingsRate)" hint="ținta recomandată: 20%" />
      </section>

      <section class="grid-2">
        <mat-card>
          <div class="card-head">
            <h2><mat-icon>tips_and_updates</mat-icon>Observații și sfaturi</h2>
            <a mat-stroked-button routerLink="/asistent"><mat-icon>auto_awesome</mat-icon>Întreabă asistentul</a>
          </div>
          <app-insights [insights]="o.insights" [limit]="4" />
        </mat-card>
        <mat-card>
          <div class="card-head"><h2><mat-icon>donut_large</mat-icon>Regula 50/30/20</h2></div>
          <app-rule-bar [rule]="o.rule" [title]="'Luna ' + o.label" />
          <app-rule-bar [rule]="o.ruleAverage" title="Media ultimelor 3 luni complete" />
          <p class="muted small">Recomandare: ~50% din venit pentru nevoi, ~30% pentru dorințe, minim 20% economii. Liniile verticale marchează țintele.</p>
        </mat-card>
      </section>

      <section class="grid-2">
        <mat-card>
          <div class="card-head"><h2><mat-icon>bar_chart</mat-icon>Venituri vs. cheltuieli — ultimele 6 luni</h2></div>
          @if (trendChart(); as cfg) {
            <app-chart [config]="cfg" [height]="260" label="Venituri și cheltuieli pe ultimele 6 luni" />
          }
        </mat-card>
        <mat-card>
          <div class="card-head">
            <h2><mat-icon>category</mat-icon>Cheltuieli pe categorii</h2>
            <a mat-button routerLink="/rapoarte">Raport complet<mat-icon iconPositionEnd>arrow_forward</mat-icon></a>
          </div>
          @if (o.current.byCategory.length) {
            @if (categoryChart(); as cfg) {
              <app-chart [config]="cfg" [height]="260" label="Cheltuieli pe categorii" />
            }
          } @else {
            <p class="muted empty">Nicio cheltuială în această lună.</p>
          }
        </mat-card>
      </section>

      <section class="grid-2">
        <mat-card>
          <div class="card-head">
            <h2><mat-icon>account_balance_wallet</mat-icon>Bugete</h2>
            <a mat-button routerLink="/bugete">Gestionează<mat-icon iconPositionEnd>arrow_forward</mat-icon></a>
          </div>
          @for (b of topBudgets(); track b.category_id) {
            <div class="budget-line">
              <span class="budget-name"><mat-icon class="cat-icon">{{ b.icon }}</mat-icon>{{ b.name }}</span>
              <app-budget-progress [row]="b" />
            </div>
          } @empty {
            <p class="muted empty">Nu ați setat bugete. <a routerLink="/bugete">Setați primele bugete</a>.</p>
          }
        </mat-card>
        <mat-card>
          <div class="card-head">
            <h2><mat-icon>receipt_long</mat-icon>Ultimele tranzacții</h2>
            <a mat-button routerLink="/tranzactii">Toate<mat-icon iconPositionEnd>arrow_forward</mat-icon></a>
          </div>
          <ul class="tx-mini">
            @for (t of o.recent; track t.id) {
              <li>
                <span class="tx-icon"><mat-icon>{{ t.category_icon }}</mat-icon></span>
                <span class="tx-main">
                  <strong>{{ t.description || t.category_name }}</strong>
                  <small>{{ t.date | dateLabel }} · {{ t.category_name }}{{ t.member_name ? ' · ' + t.member_name : '' }}</small>
                </span>
                <span class="amount" [class.income]="t.type === 'venit'">{{ t.type === 'venit' ? '+' : '−' }}{{ t.amount | lei: true }}</span>
              </li>
            } @empty {
              <li class="muted">Nicio tranzacție încă.</li>
            }
          </ul>
        </mat-card>
      </section>
    } @else if (loading()) {
      <div class="loading"><mat-spinner diameter="40" /></div>
    }
  `,
})
export class DashboardPage {
  protected readonly month = inject(MonthService);
  protected readonly data = inject(DataService);
  protected readonly onboarding = inject(OnboardingService);
  private readonly toast = inject(ToastService);

  /** Toate cifrele paginii; se recalculează singure când se schimbă luna sau datele. */
  protected readonly o = computed(() => (this.data.loaded() ? overview(this.data.finData(), this.month.month()) : null));
  protected readonly loading = computed(() => !this.data.loaded());
  protected readonly loadingDemo = signal(false);
  protected readonly lei = lei;
  protected readonly pct = pct;

  protected readonly trendChart = computed(() => {
    const o = this.o();
    if (!o) return null;
    return groupedBars(
      o.trend.map((t) => monthLabel(t.month, true)),
      [
        { label: 'Venituri', data: o.trend.map((t) => t.income), color: SERIES[0] },
        { label: 'Cheltuieli', data: o.trend.map((t) => t.expenses), color: SERIES[1] },
      ],
    );
  });

  protected readonly categoryChart = computed(() => {
    const o = this.o();
    if (!o) return null;
    const top = o.current.byCategory.slice(0, 8);
    return horizontalBars(top.map((c) => c.name), top.map((c) => c.total), SERIES[0], 'Cheltuit');
  });

  protected readonly topBudgets = computed(() => [...(this.o()?.budgets ?? [])].sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0)).slice(0, 5));

  /** Butonul „Încarcă date demo”: adaugă familia exemplu (membri, 7 luni de tranzacții, bugete, obiective). */
  protected async loadDemo(): Promise<void> {
    this.loadingDemo.set(true);
    try {
      const n = await this.data.loadDemo();
      this.toast.show(`Am adăugat ${n} tranzacții demonstrative`);
    } catch (err) {
      this.toast.error(errorMessage(err));
    } finally {
      this.loadingDemo.set(false);
    }
  }

  /** Textul de sub un indicator: diferența față de luna trecută, cu săgeată. */
  protected delta(cur: number, prev: number): string {
    if (!prev) return 'fără date luna trecută';
    const d = cur - prev;
    const arrow = d >= 0 ? '▲' : '▼';
    return `${arrow} ${lei(Math.abs(d))} față de luna trecută`;
  }
}
