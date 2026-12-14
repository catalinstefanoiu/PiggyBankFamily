/**
 * reports.page.ts — Raportul lunar: fiecare categorie comparată cu luna trecută și cu
 * media ultimelor 3 luni, sursele de venit și cele mai mari schimbări. Se poate tipări.
 */
import { Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatTableModule } from '@angular/material/table';
import { DataService } from '../core/data.service';
import { FORMAT_PIPES, GRP_LABEL, lei, pct, SERIES } from '../core/format';
import { MonthService } from '../core/state.service';
import { report } from '../logic/finance';
import { ChartComponent, horizontalBars } from '../shared/chart.component';
import { KpiComponent, RuleBarComponent } from '../shared/widgets';

@Component({
  selector: 'app-reports',
  imports: [ChartComponent, RuleBarComponent, KpiComponent, MatCardModule, MatButtonModule, MatIconModule, MatTableModule, ...FORMAT_PIPES],
  template: `
    <div class="page-head">
      <div>
        <h1>Raport lunar</h1>
        <p class="muted">Fiecare categorie comparată cu luna trecută și cu media ultimelor 3 luni.</p>
      </div>
      <div class="actions">
        <button mat-stroked-button type="button" (click)="print()"><mat-icon>print</mat-icon>Tipărește / PDF</button>
      </div>
    </div>

    @if (r(); as r) {
      <section class="kpis">
        <app-kpi label="Venituri" icon="trending_up" tone="income" [value]="lei(r.current.income)" [hint]="'luna trecută: ' + lei(r.previous.income)" />
        <app-kpi label="Cheltuieli" icon="shopping_cart" tone="expense" [value]="lei(r.current.expenses)" [hint]="'luna trecută: ' + lei(r.previous.expenses)" />
        <app-kpi label="Puși deoparte" icon="savings" tone="save" [value]="lei(r.current.saved)" [hint]="'luna trecută: ' + lei(r.previous.saved)" />
        <app-kpi label="Rata de economisire" icon="percent" tone="rate" [value]="pct(r.current.savingsRate)" [hint]="'luna trecută: ' + pct(r.previous.savingsRate)" />
      </section>

      <section class="grid-2">
        <mat-card>
          <div class="card-head"><h2><mat-icon>donut_large</mat-icon>Structura cheltuielilor — {{ r.label }}</h2></div>
          <app-rule-bar [rule]="r.rule" title="Regula 50/30/20" />
          @if (incomeChart(); as cfg) {
            <h3 class="sub">Surse de venit</h3>
            <app-chart [config]="cfg" [height]="170" label="Venituri pe surse" />
          }
        </mat-card>
        <mat-card>
          <div class="card-head"><h2><mat-icon>compare_arrows</mat-icon>Ce s-a schimbat față de luna trecută</h2></div>
          <ul class="changes">
            @for (c of bigChanges(); track c.id) {
              <li>
                <span><mat-icon class="cat-icon">{{ c.icon }}</mat-icon>{{ c.name }}</span>
                <span class="change-val" [class.up-bad]="c.current > c.previous" [class.down-good]="c.current < c.previous">
                  <mat-icon>{{ c.current > c.previous ? 'arrow_upward' : 'arrow_downward' }}</mat-icon>{{ (c.current - c.previous) | lei }}
                </span>
              </li>
            } @empty {
              <li class="muted">Fără schimbări importante.</li>
            }
          </ul>
        </mat-card>
      </section>

      <mat-card class="table-card">
        <table mat-table [dataSource]="r.rows" class="report-table">
          <ng-container matColumnDef="name">
            <th mat-header-cell *matHeaderCellDef>Categorie</th>
            <td mat-cell *matCellDef="let row"><mat-icon class="cat-icon">{{ row.icon }}</mat-icon>{{ row.name }}</td>
            <td mat-footer-cell *matFooterCellDef><strong>Total cheltuieli</strong></td>
          </ng-container>
          <ng-container matColumnDef="grp">
            <th mat-header-cell *matHeaderCellDef>Grup</th>
            <td mat-cell *matCellDef="let row" class="muted">{{ grp(row.grp) }}</td>
            <td mat-footer-cell *matFooterCellDef></td>
          </ng-container>
          <ng-container matColumnDef="current">
            <th mat-header-cell *matHeaderCellDef class="num">{{ r.label }}</th>
            <td mat-cell *matCellDef="let row" class="num"><strong>{{ row.current | lei }}</strong></td>
            <td mat-footer-cell *matFooterCellDef class="num"><strong>{{ r.current.expenses | lei }}</strong></td>
          </ng-container>
          <ng-container matColumnDef="previous">
            <th mat-header-cell *matHeaderCellDef class="num">Luna trecută</th>
            <td mat-cell *matCellDef="let row" class="num">{{ row.previous | lei }}</td>
            <td mat-footer-cell *matFooterCellDef class="num">{{ r.previous.expenses | lei }}</td>
          </ng-container>
          <ng-container matColumnDef="average3">
            <th mat-header-cell *matHeaderCellDef class="num">Medie 3 luni</th>
            <td mat-cell *matCellDef="let row" class="num">{{ row.average3 | lei }}</td>
            <td mat-footer-cell *matFooterCellDef></td>
          </ng-container>
          <ng-container matColumnDef="change">
            <th mat-header-cell *matHeaderCellDef class="num">Variație</th>
            <td mat-cell *matCellDef="let row" class="num" [class.up-bad]="(row.change ?? 0) > 0.1" [class.down-good]="(row.change ?? 0) < -0.1">
              {{ row.change === null ? 'nou' : ((row.change > 0 ? '+' : '') + (row.change | pct)) }}
            </td>
            <td mat-footer-cell *matFooterCellDef></td>
          </ng-container>
          <ng-container matColumnDef="share">
            <th mat-header-cell *matHeaderCellDef>Pondere</th>
            <td mat-cell *matCellDef="let row"><div class="share" [attr.aria-label]="(row.share | pct) + ' din total'"><span [style.width.%]="row.share * 100"></span></div></td>
            <td mat-footer-cell *matFooterCellDef></td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="cols"></tr>
          <tr mat-row *matRowDef="let row; columns: cols"></tr>
          <tr mat-footer-row *matFooterRowDef="cols"></tr>
        </table>
      </mat-card>
    }
  `,
})
export class ReportsPage {
  protected readonly month = inject(MonthService);
  private readonly data = inject(DataService);

  protected readonly lei = lei;
  protected readonly pct = pct;
  protected readonly cols = ['name', 'grp', 'current', 'previous', 'average3', 'change', 'share'];
  /** Raportul lunii selectate (calculat în logic/finance.ts). */
  protected readonly r = computed(() => (this.data.loaded() ? report(this.data.finData(), this.month.month()) : null));

  protected readonly incomeChart = computed(() => {
    const inc = this.r()?.current.incomeByCategory ?? [];
    if (inc.length === 0) return null;
    return horizontalBars(inc.map((c) => c.name), inc.map((c) => c.total), SERIES[0], 'Venit');
  });

  protected readonly bigChanges = computed(() =>
    (this.r()?.rows ?? [])
      .filter((x) => Math.abs(x.current - x.previous) >= 150)
      .sort((a, b) => Math.abs(b.current - b.previous) - Math.abs(a.current - a.previous))
      .slice(0, 6),
  );

  /** Eticheta grupului: Nevoi / Dorințe / Economii. */
  protected grp(g: string | null): string {
    return GRP_LABEL[g ?? 'dorinte'] ?? '';
  }

  /** Deschide fereastra de tipărire a browserului (stilurile de tipărire ascund meniurile). */
  protected print(): void {
    window.print();
  }
}
