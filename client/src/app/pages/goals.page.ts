/**
 * goals.page.ts — Obiective de economisire și simulatorul de investiții.
 *
 * Fiecare obiectiv (fond de urgență, vacanță, avans locuință...) are o sumă țintă,
 * opțional un termen, și arată cât trebuie pus deoparte lunar. Simulatorul calculează
 * cu dobândă compusă cât ar ajunge o sumă investită lunar (cifre ipotetice, educative).
 */
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSliderModule } from '@angular/material/slider';
import { MatTooltipModule } from '@angular/material/tooltip';
import { DataService } from '../core/data.service';
import { errorMessage } from '../core/errors';
import { dateToIso, FORMAT_PIPES, GOAL_KIND_ICON, GOAL_KIND_LABEL, isoToDate, SERIES } from '../core/format';
import type { Goal, GoalContributionItem, GoalKind } from '../core/models';
import { ToastService } from '../core/state.service';
import { goalsWithPlan } from '../logic/finance';
import { ChartComponent, lines } from '../shared/chart.component';
import { ConfirmComponent, ModalComponent } from '../shared/modal.component';

/** Datele din formularul de obiectiv (id null = obiectiv nou). */
interface GoalForm {
  id: string | null;
  name: string;
  kind: GoalKind;
  target_amount: number | null;
  saved_amount: number | null;
  deadline: Date | null;
}

/** Datele din formularul „Adaugă bani”. */
interface ContributionForm {
  goal: Goal;
  amount: number | null;
  date: Date | null;
  member_id: string; // '' = comun (fără membru)
  note: string;
}

@Component({
  selector: 'app-goals',
  imports: [
    FormsModule, ChartComponent, ModalComponent, ConfirmComponent,
    MatCardModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatSliderModule, MatProgressBarModule, MatDatepickerModule, MatTooltipModule,
    ...FORMAT_PIPES,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>Obiective și investiții</h1>
        <p class="muted">Pentru ce strângeți bani, cât mai e de pus deoparte lunar și cum pot crește economiile în timp.</p>
      </div>
      <div class="actions">
        <button mat-flat-button type="button" (click)="openForm(null)"><mat-icon>add</mat-icon>Obiectiv nou</button>
      </div>
    </div>

    <section class="goals-grid">
      @for (g of goals(); track g.id) {
        <mat-card class="goal-card">
          <div class="goal-head">
            <span class="goal-icon"><mat-icon>{{ icon(g.kind) }}</mat-icon></span>
            <div>
              <h3>{{ g.name }}</h3>
              <p class="muted small">{{ kindLabel(g.kind) }}{{ g.deadline ? ' · termen ' + (g.deadline | dateLabel) : ' · fără termen' }}</p>
            </div>
          </div>
          <div class="goal-amounts">
            <strong>{{ g.saved_amount | lei }}</strong>
            <span class="muted">din {{ g.target_amount | lei }}</span>
            <span class="goal-pct">{{ g.progress | pct }}</span>
          </div>
          <mat-progress-bar mode="determinate" class="goal-bar" [value]="g.progress * 100" [attr.aria-label]="'Progres ' + g.name" />
          <p class="small goal-plan">
            @if (g.remaining <= 0) {
              <mat-icon class="income">check_circle</mat-icon> Obiectiv atins!
            } @else if (g.monthlyNeeded) {
              <mat-icon>event_repeat</mat-icon>
              <span>Mai sunt <strong>{{ g.remaining | lei }}</strong> → <strong>{{ g.monthlyNeeded | lei }}/lună</strong> timp de {{ g.monthsLeft }} luni</span>
            } @else {
              <mat-icon>flag</mat-icon>
              <span>Mai sunt <strong>{{ g.remaining | lei }}</strong> ({{ g.progress | pct }} realizat)</span>
            }
          </p>
          @if (g.contributions.length) {
            <p class="muted small">Ultima contribuție: {{ g.contributions[0].amount | lei }} pe {{ g.contributions[0].date | dateLabel }}</p>
          }
          <div class="card-actions">
            <button mat-flat-button type="button" (click)="openContribution(g)"><mat-icon>add_card</mat-icon>Adaugă bani</button>
            <button mat-icon-button type="button" (click)="historyGoalId.set(g.id)" matTooltip="Istoric contribuții" aria-label="Istoric contribuții"><mat-icon>history</mat-icon></button>
            <button mat-icon-button type="button" (click)="openForm(g)" matTooltip="Modifică obiectivul" aria-label="Modifică obiectivul"><mat-icon>edit</mat-icon></button>
            <button mat-icon-button type="button" (click)="deleting.set(g)" matTooltip="Șterge obiectivul" aria-label="Șterge obiectivul"><mat-icon>delete</mat-icon></button>
          </div>
        </mat-card>
      } @empty {
        <mat-card class="empty">
          <p>Niciun obiectiv încă. Începeți cu un <strong>fond de urgență</strong> (3–6 luni de cheltuieli esențiale).</p>
        </mat-card>
      }
    </section>

    <mat-card class="simulator">
      <div class="card-head">
        <h2><mat-icon>show_chart</mat-icon>Simulator de economii și investiții</h2>
      </div>
      <div class="sim-layout">
        <div class="form sim-form">
          <div class="row-2">
            <mat-form-field>
              <mat-label>Sumă inițială</mat-label>
              <input matInput type="number" min="0" step="500" [ngModel]="initial()" (ngModelChange)="initial.set(+$event || 0)" />
              <span matTextSuffix>lei</span>
            </mat-form-field>
            <mat-form-field>
              <mat-label>Contribuție lunară</mat-label>
              <input matInput type="number" min="0" step="50" [ngModel]="monthly()" (ngModelChange)="monthly.set(+$event || 0)" />
              <span matTextSuffix>lei</span>
            </mat-form-field>
          </div>
          <div class="slider-field">
            <span>Randament anual estimat: <strong>{{ rate() }}%</strong></span>
            <mat-slider min="0" max="12" step="0.5" discrete [displayWith]="percentLabel">
              <input matSliderThumb [ngModel]="rate()" (ngModelChange)="rate.set(+$event)" aria-label="Randament anual" />
            </mat-slider>
          </div>
          <div class="slider-field">
            <span>Perioadă: <strong>{{ years() }} ani</strong></span>
            <mat-slider min="1" max="40" step="1" discrete>
              <input matSliderThumb [ngModel]="years()" (ngModelChange)="years.set(+$event)" aria-label="Perioadă în ani" />
            </mat-slider>
          </div>
          <div class="slider-field">
            <span>Inflație anuală estimată: <strong>{{ inflation() }}%</strong></span>
            <mat-slider min="0" max="10" step="0.5" discrete [displayWith]="percentLabel">
              <input matSliderThumb [ngModel]="inflation()" (ngModelChange)="inflation.set(+$event)" aria-label="Inflație anuală" />
            </mat-slider>
          </div>
          <div class="presets">
            <span class="muted small">Scenarii:</span>
            <button mat-stroked-button type="button" (click)="rate.set(2)">Cont economii ~2%</button>
            <button mat-stroked-button type="button" (click)="rate.set(5)">Prudent ~5%</button>
            <button mat-stroked-button type="button" (click)="rate.set(7)">Dinamic ~7%</button>
          </div>
        </div>
        <div>
          <div class="sim-results">
            <div><span class="muted small">Total depus</span><strong>{{ sim().deposited | lei }}</strong></div>
            <div><span class="muted small">Valoare estimată</span><strong class="income">{{ sim().final | lei }}</strong></div>
            <div><span class="muted small">Din care câștig</span><strong>{{ sim().gain | lei }}</strong></div>
            <div><span class="muted small">În puterea de azi</span><strong>{{ sim().real | lei }}</strong></div>
          </div>
          <app-chart [config]="simChart()" [height]="240" label="Evoluția estimată a economiilor" />
        </div>
      </div>
      <p class="muted small disclaimer"><mat-icon class="inline">info</mat-icon> Simulare educativă, cu dobândă compusă lunar. Randamentele reale variază și nu sunt garantate; investițiile pot pierde din valoare. Pentru decizii personalizate, consultați un consultant financiar autorizat.</p>
    </mat-card>

    @if (form(); as f) {
      <app-modal [title]="f.id ? 'Modifică obiectivul' : 'Obiectiv nou'" (closed)="form.set(null)">
        <form class="form" (ngSubmit)="save(f)">
          <mat-form-field>
            <mat-label>Nume</mat-label>
            <input matInput name="name" [(ngModel)]="f.name" required maxlength="60" placeholder="ex. Vacanță la mare" cdkFocusInitial />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Tip</mat-label>
            <mat-select name="kind" [(ngModel)]="f.kind">
              @for (k of kinds; track k) {
                <mat-option [value]="k"><mat-icon class="cat-icon">{{ icon(k) }}</mat-icon>{{ kindLabel(k) }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <div class="row-2">
            <mat-form-field>
              <mat-label>Suma țintă</mat-label>
              <input matInput name="target" type="number" min="1" [(ngModel)]="f.target_amount" required />
              <span matTextSuffix>lei</span>
            </mat-form-field>
            <mat-form-field>
              <mat-label>Strâns deja</mat-label>
              <input matInput name="saved" type="number" min="0" [(ngModel)]="f.saved_amount" />
              <span matTextSuffix>lei</span>
            </mat-form-field>
          </div>
          <mat-form-field>
            <mat-label>Termen (opțional)</mat-label>
            <input matInput name="deadline" [matDatepicker]="deadlinePicker" [(ngModel)]="f.deadline" />
            <mat-datepicker-toggle matIconSuffix [for]="deadlinePicker" />
            <mat-datepicker #deadlinePicker startView="multi-year" />
          </mat-form-field>
          <div class="form-actions">
            <button mat-button type="button" (click)="form.set(null)">Renunță</button>
            <button mat-flat-button type="submit"><mat-icon>check</mat-icon>Salvează</button>
          </div>
        </form>
      </app-modal>
    }

    @if (contribution(); as c) {
      <app-modal [title]="'Adaugă bani: ' + c.goal.name" (closed)="contribution.set(null)">
        <form class="form" (ngSubmit)="contribute(c)">
          <div class="row-2">
            <mat-form-field>
              <mat-label>Sumă</mat-label>
              <input matInput name="amount" type="number" min="1" [(ngModel)]="c.amount" required cdkFocusInitial />
              <span matTextSuffix>lei</span>
            </mat-form-field>
            <mat-form-field>
              <mat-label>Data</mat-label>
              <input matInput name="date" [matDatepicker]="contribPicker" [(ngModel)]="c.date" required />
              <mat-datepicker-toggle matIconSuffix [for]="contribPicker" />
              <mat-datepicker #contribPicker />
            </mat-form-field>
          </div>
          <mat-form-field>
            <mat-label>Cine contribuie</mat-label>
            <mat-select name="member" [(ngModel)]="c.member_id">
              <mat-option value="">Comun</mat-option>
              @for (m of data.members(); track m.id) {
                <mat-option [value]="m.id">{{ m.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Notă</mat-label>
            <input matInput name="note" [(ngModel)]="c.note" maxlength="120" />
          </mat-form-field>
          <p class="muted small">Suma se înregistrează automat și ca tranzacție în categoria „Economii și investiții”.</p>
          <div class="form-actions">
            <button mat-button type="button" (click)="contribution.set(null)">Renunță</button>
            <button mat-flat-button type="submit"><mat-icon>savings</mat-icon>Adaugă</button>
          </div>
        </form>
      </app-modal>
    }

    @if (historyGoal(); as hg) {
      <app-modal [title]="'Istoric contribuții: ' + hg.name" [width]="560" (closed)="historyGoalId.set(null)">
        @if (hg.contributions.length === 0) {
          <p class="muted empty">Nu există contribuții înregistrate încă pentru acest obiectiv.</p>
        } @else {
          <p class="muted small">Poți anula o contribuție introdusă greșit; suma se scade din obiectiv și se șterge și tranzacția asociată din Economii.</p>
          <ul class="contrib-list">
            @for (c of hg.contributions; track c.id) {
              <li>
                <div class="contrib-main">
                  <strong>{{ c.amount | lei }}</strong>
                  <small class="muted">{{ c.date | dateLabel }}{{ c.member_name ? ' · ' + c.member_name : '' }}{{ c.note ? ' — ' + c.note : '' }}</small>
                </div>
                <button mat-icon-button type="button" (click)="deletingContribution.set({ goal: hg, item: c })" matTooltip="Anulează contribuția" aria-label="Anulează contribuția">
                  <mat-icon>delete_outline</mat-icon>
                </button>
              </li>
            }
          </ul>
        }
        <div class="form-actions">
          <button mat-button type="button" (click)="historyGoalId.set(null)">Închide</button>
        </div>
      </app-modal>
    }

    @if (deletingContribution(); as dc) {
      <app-confirm
        title="Anulezi contribuția?"
        [message]="'Se scad ' + (dc.item.amount | lei) + ' din „' + dc.goal.name + '” și se șterge tranzacția asociată din Economii.'"
        confirmLabel="Anulează"
        (confirm)="removeContribution(dc.goal, dc.item)"
        (cancel)="deletingContribution.set(null)" />
    }

    @if (deleting(); as g) {
      <app-confirm title="Ștergi obiectivul?" [message]="g.name + ' și istoricul contribuțiilor vor fi șterse. Tranzacțiile de economii rămân.'" (confirm)="remove(g)" (cancel)="deleting.set(null)" />
    }
  `,
})
export class GoalsPage {
  protected readonly data = inject(DataService);
  private readonly toast = inject(ToastService);

  /** Obiectivele cu planul calculat (progres, cât mai trebuie, cât pe lună). */
  protected readonly goals = computed<Goal[]>(() => goalsWithPlan(this.data.finData()));
  protected readonly form = signal<GoalForm | null>(null);
  protected readonly contribution = signal<ContributionForm | null>(null);
  protected readonly historyGoalId = signal<string | null>(null);
  protected readonly historyGoal = computed(() => {
    const id = this.historyGoalId();
    return id ? (this.goals().find((g) => g.id === id) ?? null) : null;
  });
  protected readonly deletingContribution = signal<{ goal: Goal; item: GoalContributionItem } | null>(null);
  protected readonly deleting = signal<Goal | null>(null);
  protected readonly kinds = Object.keys(GOAL_KIND_LABEL) as GoalKind[];
  protected readonly percentLabel = (v: number): string => `${v}%`;

  // Simulator
  protected readonly initial = signal(5000);
  protected readonly monthly = signal(1000);
  protected readonly rate = signal(5);
  protected readonly years = signal(10);
  protected readonly inflation = signal(3);

  /** Dobândă compusă lunar: valoarea crește cu randamentul lunar, apoi se adaugă contribuția. */
  protected readonly sim = computed(() => {
    const r = this.rate() / 100 / 12;
    const labels = ['Azi'];
    const depositedSeries = [this.initial()];
    const valueSeries = [this.initial()];
    let value = this.initial();
    let deposited = this.initial();
    for (let i = 1; i <= this.years() * 12; i++) {
      value = value * (1 + r) + this.monthly();
      deposited += this.monthly();
      if (i % 12 === 0) {
        labels.push(`Anul ${i / 12}`);
        depositedSeries.push(Math.round(deposited));
        valueSeries.push(Math.round(value));
      }
    }
    const real = value / Math.pow(1 + this.inflation() / 100, this.years());
    return { labels, depositedSeries, valueSeries, final: value, deposited, gain: value - deposited, real };
  });

  protected readonly simChart = computed(() => {
    const s = this.sim();
    return lines(s.labels, [
      { label: 'Valoare estimată', data: s.valueSeries, color: SERIES[2], fill: true },
      { label: 'Total depus', data: s.depositedSeries, color: SERIES[0] },
    ]);
  });

  /** Pictograma și numele tipului de obiectiv. */
  protected icon(kind: string): string {
    return GOAL_KIND_ICON[kind] ?? 'flag';
  }
  /** Numele tipului de obiectiv (ex. „vacanta” → „Vacanță”). */
  protected kindLabel(kind: string): string {
    return GOAL_KIND_LABEL[kind] ?? kind;
  }

  /** Deschide formularul: gol pentru obiectiv nou, completat pentru editare. */
  protected openForm(g: Goal | null): void {
    this.form.set(
      g
        ? { id: g.id, name: g.name, kind: g.kind, target_amount: g.target_amount, saved_amount: g.saved_amount, deadline: isoToDate(g.deadline) }
        : { id: null, name: '', kind: 'urgenta', target_amount: null, saved_amount: 0, deadline: null },
    );
  }

  /** Salvează obiectivul. */
  protected async save(f: GoalForm): Promise<void> {
    try {
      await this.data.saveGoal(f.id, {
        name: f.name,
        kind: f.kind,
        target_amount: f.target_amount ?? '',
        saved_amount: f.saved_amount,
        deadline: f.deadline ? dateToIso(f.deadline) : null, // calendarul dă un Date; salvăm text AAAA-LL-ZZ
      });
      this.toast.show('Obiectivul a fost salvat');
      this.form.set(null);
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }

  /** Deschide fereastra „Adaugă bani” pentru un obiectiv. */
  protected openContribution(goal: Goal): void {
    this.contribution.set({ goal, amount: null, date: new Date(), member_id: '', note: '' });
  }

  /** Adaugă suma la obiectiv (și o tranzacție de economii, vezi DataService.contribute). */
  protected async contribute(c: ContributionForm): Promise<void> {
    try {
      await this.data.contribute(c.goal.id, { amount: c.amount ?? '', date: c.date ? dateToIso(c.date) : '', member_id: c.member_id || null, note: c.note });
      this.toast.show(`Ați adăugat bani la „${c.goal.name}”`);
      this.contribution.set(null);
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }

  /** Șterge obiectivul după confirmare. */
  protected async remove(g: Goal): Promise<void> {
    try {
      await this.data.deleteGoal(g.id);
      this.toast.show('Obiectivul a fost șters');
      this.deleting.set(null);
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }

  /** Anulează o contribuție din istoricul unui obiectiv. */
  protected async removeContribution(goal: Goal, item: GoalContributionItem): Promise<void> {
    try {
      await this.data.deleteContribution(goal.id, item);
      this.toast.show('Contribuția a fost anulată');
      this.deletingContribution.set(null);
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }
}
