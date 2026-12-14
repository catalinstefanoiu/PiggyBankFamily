/**
 * family.page.ts — Familia: membrii (adulți și copii), cine aduce veniturile,
 * cheltuielile atribuite fiecăruia, cheltuiala pe persoană și codul de invitație.
 */
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatTooltipModule } from '@angular/material/tooltip';
import { AuthService } from '../core/auth.service';
import { DataService } from '../core/data.service';
import { errorMessage } from '../core/errors';
import { FORMAT_PIPES, lei, pct, SERIES } from '../core/format';
import type { MemberStat } from '../core/models';
import { MonthService, ToastService } from '../core/state.service';
import { familyStats } from '../logic/finance';
import { ChartComponent, horizontalBars } from '../shared/chart.component';
import { ConfirmComponent, ModalComponent } from '../shared/modal.component';
import { KpiComponent } from '../shared/widgets';

/** Datele din formularul de membru (id null = membru nou). */
interface MemberForm {
  id: string | null;
  name: string;
  kind: 'adult' | 'copil';
  birth_year: number | null;
  color: string;
}

@Component({
  selector: 'app-family',
  imports: [
    FormsModule, ChartComponent, ModalComponent, ConfirmComponent, KpiComponent,
    MatCardModule, MatButtonModule, MatButtonToggleModule, MatFormFieldModule, MatInputModule, MatIconModule, MatTooltipModule, ...FORMAT_PIPES,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>Familia</h1>
        <p class="muted">Cine face parte din buget, cine aduce venituri și cât costă, în medie, fiecare persoană.</p>
      </div>
      <div class="actions">
        <button mat-flat-button type="button" (click)="openForm(null)"><mat-icon>person_add</mat-icon>Adaugă membru</button>
      </div>
    </div>

    @if (stats(); as s) {
      <section class="kpis">
        <app-kpi label="Membri" icon="groups" tone="neutral" [value]="s.count" [hint]="s.adults + ' adulți · ' + s.children + ' copii'" />
        <app-kpi [label]="'Venituri în ' + month.label()" icon="trending_up" tone="income" [value]="lei(totalIncome())" [hint]="earners() + ' persoane cu venit'" />
        <app-kpi label="Cheltuieli pe persoană" icon="person" tone="expense" [value]="lei(s.perPerson)" [hint]="'total ' + lei(s.totalExpenses)" />
        <app-kpi label="Cheltuieli comune" icon="diversity_3" tone="rate" [value]="lei(s.sharedExpenses)"
                 [hint]="(s.totalExpenses ? pct(s.sharedExpenses / s.totalExpenses) : '—') + ' din total'" />
      </section>

      <section class="members-grid">
        @for (m of s.members; track m.id) {
          <mat-card class="member-card">
            <div class="member-head">
              <span class="avatar big" [style.background]="m.color">{{ m.name[0] }}</span>
              <div>
                <h3>{{ m.name }}</h3>
                <p class="muted small">
                  <mat-icon class="inline">{{ m.kind === 'adult' ? 'person' : 'child_care' }}</mat-icon>
                  {{ m.kind === 'adult' ? 'Adult' : 'Copil' }}{{ m.birth_year ? ' · ' + (year - m.birth_year) + ' ani' : '' }}
                  @if (m.user_id) {
                    · <mat-icon class="inline" matTooltip="Are cont în aplicație">verified_user</mat-icon>
                  }
                </p>
              </div>
            </div>
            <dl class="member-stats">
              <div><dt>Venit</dt><dd class="income">{{ m.income | lei }}</dd></div>
              <div><dt>Cheltuieli proprii</dt><dd>{{ m.expenses | lei }}</dd></div>
            </dl>
            @if (totalIncome() > 0 && m.income > 0) {
              <p class="muted small">Aduce {{ (m.income / totalIncome()) | pct }} din venitul familiei</p>
            }
            <div class="card-actions">
              <button mat-stroked-button type="button" (click)="openForm(m)"><mat-icon>edit</mat-icon>Modifică</button>
              @if (!m.user_id) {
                <button mat-button type="button" (click)="deleting.set(m)"><mat-icon>delete</mat-icon>Șterge</button>
              }
            </div>
          </mat-card>
        }
      </section>

      <section class="grid-2">
        <mat-card>
          <div class="card-head"><h2><mat-icon>bar_chart</mat-icon>Cine aduce veniturile</h2></div>
          @if (incomeChart(); as cfg) {
            <app-chart [config]="cfg" [height]="200" label="Venituri pe membru" />
          } @else {
            <p class="muted empty">Nu există venituri atribuite membrilor în această lună.</p>
          }
        </mat-card>
        <mat-card>
          <div class="card-head"><h2><mat-icon>mail</mat-icon>Invită un membru al familiei</h2></div>
          <p>Partenerul (sau un copil mai mare) își poate crea propriul cont și vede același buget. La înregistrare alege „Am cod de invitație” și introduce codul:</p>
          <p class="invite-code">{{ auth.household()?.invite_code }}</p>
          <p class="muted small">Codul se poate regenera din Setări (doar administratorul familiei).</p>
        </mat-card>
      </section>
    }

    @if (form(); as f) {
      <app-modal [title]="f.id ? 'Modifică membrul' : 'Membru nou'" (closed)="form.set(null)">
        <form class="form" (ngSubmit)="save(f)">
          <mat-form-field>
            <mat-label>Nume</mat-label>
            <input matInput name="name" [(ngModel)]="f.name" required maxlength="40" cdkFocusInitial />
          </mat-form-field>
          <div class="row-2">
            <mat-button-toggle-group name="kind" [(ngModel)]="f.kind" aria-label="Tip membru" class="full">
              <mat-button-toggle value="adult"><mat-icon>person</mat-icon> Adult</mat-button-toggle>
              <mat-button-toggle value="copil"><mat-icon>child_care</mat-icon> Copil</mat-button-toggle>
            </mat-button-toggle-group>
            <mat-form-field>
              <mat-label>Anul nașterii</mat-label>
              <input matInput name="birth" type="number" [(ngModel)]="f.birth_year" min="1920" [max]="year" />
            </mat-form-field>
          </div>
          <fieldset class="colors">
            <legend>Culoare în grafice</legend>
            @for (c of colors; track c) {
              <button type="button" class="color-dot" [style.background]="c" [class.active]="f.color === c" (click)="f.color = c" [attr.aria-label]="'Culoare ' + c">
                @if (f.color === c) {
                  <mat-icon>check</mat-icon>
                }
              </button>
            }
          </fieldset>
          <div class="form-actions">
            <button mat-button type="button" (click)="form.set(null)">Renunță</button>
            <button mat-flat-button type="submit"><mat-icon>check</mat-icon>Salvează</button>
          </div>
        </form>
      </app-modal>
    }
    @if (deleting(); as m) {
      <app-confirm title="Ștergi membrul?" [message]="m.name + ' va fi scos din familie. Tranzacțiile lui rămân, marcate ca „comune”.'" (confirm)="remove(m)" (cancel)="deleting.set(null)" />
    }
  `,
})
export class FamilyPage {
  protected readonly month = inject(MonthService);
  protected readonly auth = inject(AuthService);
  private readonly data = inject(DataService);
  private readonly toast = inject(ToastService);

  protected readonly lei = lei;
  protected readonly pct = pct;
  protected readonly year = new Date().getFullYear();
  protected readonly colors = SERIES;
  /** Statisticile familiei pentru luna selectată (logic/finance.ts). */
  protected readonly stats = computed(() => (this.data.loaded() ? familyStats(this.data.finData(), this.month.month()) : null));
  protected readonly form = signal<MemberForm | null>(null);
  protected readonly deleting = signal<MemberStat | null>(null);

  protected readonly totalIncome = computed(() => (this.stats()?.members ?? []).reduce((s, m) => s + m.income, 0));
  protected readonly earners = computed(() => (this.stats()?.members ?? []).filter((m) => m.income > 0).length);
  protected readonly incomeChart = computed(() => {
    const ms = (this.stats()?.members ?? []).filter((m) => m.income > 0).sort((a, b) => b.income - a.income);
    if (ms.length === 0) return null;
    return horizontalBars(ms.map((m) => m.name), ms.map((m) => m.income), ms.map((m) => m.color), 'Venit');
  });

  /** Deschide formularul: gol pentru membru nou, completat pentru editare. */
  protected openForm(m: MemberStat | null): void {
    const used = new Set((this.stats()?.members ?? []).map((x) => x.color));
    this.form.set(
      m
        ? { id: m.id, name: m.name, kind: m.kind, birth_year: m.birth_year, color: m.color }
        : { id: null, name: '', kind: 'adult', birth_year: null, color: SERIES.find((c) => !used.has(c)) ?? SERIES[0] },
    );
  }

  /** Salvează membrul (nou sau modificat). */
  protected async save(f: MemberForm): Promise<void> {
    try {
      await this.data.saveMember(f.id, f);
      this.toast.show('Membrul a fost salvat');
      this.form.set(null);
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }

  /** Șterge membrul după confirmare. */
  protected async remove(m: MemberStat): Promise<void> {
    try {
      await this.data.deleteMember(m);
      this.toast.show('Membrul a fost șters');
      this.deleting.set(null);
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }
}
