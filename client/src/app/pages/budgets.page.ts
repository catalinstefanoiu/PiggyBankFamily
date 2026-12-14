/**
 * budgets.page.ts — Bugete lunare: o limită pentru fiecare categorie de cheltuieli,
 * cu bară de progres, avertisment când ritmul de cheltuire depășește limita și
 * propuneri automate de bugete (media ultimelor 3 luni, ajustată după regula 50/30/20).
 */
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatTableModule } from '@angular/material/table';
import { DataService } from '../core/data.service';
import { errorMessage } from '../core/errors';
import { FORMAT_PIPES, GRP_LABEL, lei, pct } from '../core/format';
import type { BudgetRow, BudgetSuggestion } from '../core/models';
import { MonthService, ToastService } from '../core/state.service';
import { budgetStatus, suggestBudgets } from '../logic/finance';
import { ModalComponent } from '../shared/modal.component';
import { BudgetProgressComponent, KpiComponent } from '../shared/widgets';

@Component({
  selector: 'app-budgets',
  imports: [
    ModalComponent, BudgetProgressComponent, KpiComponent,
    MatCardModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatTableModule, ...FORMAT_PIPES,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>Bugete lunare</h1>
        <p class="muted">Stabiliți cât vreți să cheltuiți pe fiecare categorie; Pușculița vă avertizează când vă apropiați de limită.</p>
      </div>
      <div class="actions">
        <button mat-flat-button type="button" (click)="openSuggestions()"><mat-icon>auto_awesome</mat-icon>Propune bugete</button>
      </div>
    </div>

    <section class="kpis three">
      <app-kpi label="Total bugetat" icon="account_balance_wallet" tone="neutral" [value]="lei(summary().limit)" [hint]="summary().count + ' categorii cu buget'" />
      <app-kpi [label]="'Cheltuit din buget în ' + month.label()" icon="shopping_cart" tone="expense" [value]="lei(summary().spent)"
               [hint]="summary().limit ? pct(summary().spent / summary().limit) + ' din total' : ''" />
      <app-kpi label="Bugete depășite" icon="error" tone="rate" [value]="summary().over" [hint]="summary().near + ' aproape de limită'" />
    </section>

    @for (g of groups(); track g.key) {
      <mat-card>
        <div class="card-head"><h2><mat-icon>{{ g.key === 'nevoi' ? 'home' : 'local_mall' }}</mat-icon>{{ g.label }}</h2></div>
        <div class="budget-table">
          @for (b of g.rows; track b.category_id) {
            <div class="budget-row">
              <div class="budget-cat">
                <span class="tx-icon"><mat-icon>{{ b.icon }}</mat-icon></span>
                <span>
                  <strong>{{ b.name }}</strong>
                  @if (b.projected && b.limit && b.projected > b.limit && b.status !== 'depasit') {
                    <small class="warn-text"><mat-icon>warning</mat-icon>În ritmul actual ajungeți la {{ b.projected | lei }}</small>
                  } @else if (!b.limit) {
                    <small class="muted">cheltuit: {{ b.spent | lei }}</small>
                  }
                </span>
              </div>
              <div class="budget-progress-cell">
                @if (b.limit) {
                  <app-budget-progress [row]="b" />
                }
              </div>
              <mat-form-field class="budget-input dense" floatLabel="always">
                <mat-label>Limită lunară</mat-label>
                <input matInput type="number" min="0" step="50" [value]="b.limit ?? ''" placeholder="fără limită"
                       (change)="setLimit(b, $any($event.target).value)" [attr.aria-label]="'Limită lunară pentru ' + b.name" />
                <span matTextSuffix>lei</span>
              </mat-form-field>
            </div>
          }
        </div>
      </mat-card>
    }

    @if (suggestions(); as list) {
      <app-modal title="Bugete propuse" [width]="640" (closed)="suggestions.set(null)">
        <p class="muted small">Calculate din media ultimelor 3 luni complete. La nevoi am lăsat o rezervă de 5%; la dorințe, dacă depășesc 30% din venit, le-am redus proporțional spre acest prag.</p>
        <table mat-table [dataSource]="list" class="compact">
          <ng-container matColumnDef="name">
            <th mat-header-cell *matHeaderCellDef>Categorie</th>
            <td mat-cell *matCellDef="let s"><mat-icon class="cat-icon">{{ s.icon }}</mat-icon>{{ s.name }}</td>
          </ng-container>
          <ng-container matColumnDef="average">
            <th mat-header-cell *matHeaderCellDef class="num">Medie lunară</th>
            <td mat-cell *matCellDef="let s" class="num">{{ s.average | lei }}</td>
          </ng-container>
          <ng-container matColumnDef="suggested">
            <th mat-header-cell *matHeaderCellDef class="num">Buget propus</th>
            <td mat-cell *matCellDef="let s" class="num"><strong>{{ s.suggested | lei }}</strong></td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="suggestCols"></tr>
          <tr mat-row *matRowDef="let row; columns: suggestCols"></tr>
        </table>
        <div class="form-actions">
          <button mat-button type="button" (click)="suggestions.set(null)">Renunță</button>
          <button mat-flat-button type="button" (click)="applySuggestions()"><mat-icon>done_all</mat-icon>Aplică toate</button>
        </div>
      </app-modal>
    }
  `,
})
export class BudgetsPage {
  protected readonly month = inject(MonthService);
  private readonly data = inject(DataService);
  private readonly toast = inject(ToastService);

  protected readonly lei = lei;
  protected readonly pct = pct;
  protected readonly suggestCols = ['name', 'average', 'suggested'];
  /** Starea fiecărei categorii în luna selectată (limită, cheltuit, procent). */
  protected readonly rows = computed<BudgetRow[]>(() => budgetStatus(this.data.finData(), this.month.month()));
  protected readonly suggestions = signal<BudgetSuggestion[] | null>(null);

  /** Categoriile împărțite în două carduri: Nevoi și Dorințe. */
  protected readonly groups = computed(() =>
    ['nevoi', 'dorinte'].map((key) => ({ key, label: GRP_LABEL[key], rows: this.rows().filter((r) => (r.grp ?? 'dorinte') === key) })),
  );

  /** Totalurile din partea de sus a paginii. */
  protected readonly summary = computed(() => {
    const set = this.rows().filter((r) => r.limit);
    return {
      count: set.length,
      limit: set.reduce((s, r) => s + (r.limit ?? 0), 0),
      spent: set.reduce((s, r) => s + r.spent, 0),
      over: set.filter((r) => r.status === 'depasit').length,
      near: set.filter((r) => r.status === 'aproape').length,
    };
  });

  /** Salvează limita scrisă în câmp (gol sau 0 = fără buget). */
  protected async setLimit(b: BudgetRow, value: string): Promise<void> {
    try {
      await this.data.setBudget(b.category_id, value === '' ? null : value);
      this.toast.show(value && Number(value) !== 0 ? `Buget salvat: ${b.name}` : `Buget eliminat: ${b.name}`);
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }

  /** Calculează propunerile și le arată într-o fereastră. */
  protected openSuggestions(): void {
    const list = suggestBudgets(this.data.finData(), this.month.month());
    if (list.length === 0) this.toast.show('Nu există încă destule cheltuieli pentru propuneri');
    else this.suggestions.set(list);
  }

  /** Salvează toate bugetele propuse. */
  protected async applySuggestions(): Promise<void> {
    try {
      const n = await this.data.applyBudgets(this.suggestions() ?? []);
      this.toast.show(`Am setat ${n} bugete`);
      this.suggestions.set(null);
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }
}
