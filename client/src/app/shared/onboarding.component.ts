/**
 * onboarding.component.ts — fereastra „Hai să pornim în 2 minute”.
 *
 * Apare după turul ghidat, cât timp familia nu are încă nimic (tranzacții, bugete, recurente),
 * și se poate deschide oricând din tabloul de bord sau din Setări.
 * Pașii:
 *   0. alegerea: pornim cu câteva cifre / import extras de cont / mai târziu;
 *   1. familia (adulți, copii);
 *   2. veniturile nete;
 *   3. cheltuielile mari (toate opționale);
 *   4. previzualizarea: sumele date + estimările aplicației, fiecare modificabilă, apoi „Salvează”.
 * Calculul e în logic/onboarding.ts; salvarea în DataService.applyOnboarding (bugete + recurente).
 */
import { Component, Injectable, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { Router } from '@angular/router';
import { DataService } from '../core/data.service';
import { errorMessage } from '../core/errors';
import { FORMAT_PIPES } from '../core/format';
import { ToastService } from '../core/state.service';
import { categoryIcon } from '../logic/defaults';
import { FIXED_CODES, estimatePlan, planTotals, voucherCover, type FixedCode, type OnboardingInput, type PlanRow } from '../logic/onboarding';
import { ModalComponent } from './modal.component';

/** Starea ferestrei, accesibilă din toată aplicația (tur, tablou de bord, Setări). */
@Injectable({ providedIn: 'root' })
export class OnboardingService {
  private readonly data = inject(DataService);
  /** Fereastra e deschisă? */
  readonly open = signal(false);

  /** Familia nu are încă nimic de-al ei (nici tranzacții, nici bugete, nici recurente)? */
  readonly isEmpty = computed(
    () => this.data.loaded() && this.data.txDocs().length === 0 && this.data.budgets().length === 0 && this.data.recurringDocs().length === 0,
  );

  /** Deschide fereastra (butoanele „Pornire rapidă”). */
  start(): void {
    this.open.set(true);
  }

  /** La finalul turului: oferim pornirea rapidă doar unei familii fără date. */
  offerAfterTour(): void {
    if (this.isEmpty()) this.open.set(true);
  }
}

/** Etichetele și iconițele cheltuielilor mari din pasul 3. */
const FIXED_LABEL: Record<FixedCode, { label: string; icon: string; hint: string }> = {
  locuinta: { label: 'Chirie sau rată', icon: 'home', hint: 'Gol = nu aveți' },
  utilitati: { label: 'Utilități (curent, gaz, apă, întreținere)', icon: 'lightbulb', hint: '' },
  alimente: { label: 'Alimente', icon: 'shopping_cart', hint: '' },
  transport: { label: 'Transport (benzină, abonament)', icon: 'directions_car', hint: '' },
  telefon: { label: 'Telefon și internet', icon: 'smartphone', hint: '' },
  abonamente: { label: 'Abonamente (streaming, sală...)', icon: 'subscriptions', hint: '' },
};

@Component({
  selector: 'app-onboarding',
  imports: [FormsModule, MatButtonModule, MatCheckboxModule, MatFormFieldModule, MatIconModule, MatInputModule, ModalComponent, ...FORMAT_PIPES],
  template: `
    @if (onboarding.open()) {
      <app-modal [title]="titles[step()]" [width]="600" (closed)="close()">
        @if (step() > 0) {
          <div class="ob-steps" aria-hidden="true">
            @for (s of [1, 2, 3, 4]; track s) { <span [class.on]="step() >= s"></span> }
          </div>
        }

        @switch (step()) {
          @case (0) {
            <p>Nu trebuie să căutați toate veniturile și cheltuielile. Treceți doar <strong>câteva cifre importante</strong>,
              iar aplicația <strong>estimează restul</strong> și vă propune bugetele lunare. Le verificați și le modificați înainte de salvare.</p>
            <div class="ob-choices">
              <button type="button" class="ob-choice" (click)="step.set(1)">
                <mat-icon>bolt</mat-icon>
                <span><strong>Pornesc cu câteva cifre</strong><small>Venituri și cheltuieli mari, cam 2 minute</small></span>
              </button>
              <button type="button" class="ob-choice" (click)="goImport()">
                <mat-icon>upload_file</mat-icon>
                <span><strong>Am un extras de cont (CSV)</strong><small>Import toate tranzacțiile reale dintr-o dată</small></span>
              </button>
            </div>
            <div class="form-actions"><button mat-button type="button" (click)="close()">Mai târziu</button></div>
          }

          @case (1) {
            <p class="muted">Câte persoane sunt în familie? Estimările (alimente, utilități, transport) depind de asta.</p>
            <div class="ob-counters">
              <div class="ob-counter">
                <span><mat-icon>person</mat-icon>Adulți</span>
                <button mat-icon-button type="button" (click)="bump('adults', -1)" [disabled]="adults() <= 1" aria-label="Mai puțini adulți"><mat-icon>remove</mat-icon></button>
                <strong>{{ adults() }}</strong>
                <button mat-icon-button type="button" (click)="bump('adults', 1)" [disabled]="adults() >= 6" aria-label="Mai mulți adulți"><mat-icon>add</mat-icon></button>
              </div>
              <div class="ob-counter">
                <span><mat-icon>child_care</mat-icon>Copii</span>
                <button mat-icon-button type="button" (click)="bump('children', -1)" [disabled]="children() <= 0" aria-label="Mai puțini copii"><mat-icon>remove</mat-icon></button>
                <strong>{{ children() }}</strong>
                <button mat-icon-button type="button" (click)="bump('children', 1)" [disabled]="children() >= 8" aria-label="Mai mulți copii"><mat-icon>add</mat-icon></button>
              </div>
            </div>
            <p class="muted small">Membrii familiei îi puteți adăuga pe nume mai târziu, din pagina Familie.</p>
            <div class="form-actions">
              <button mat-button type="button" (click)="step.set(0)">Înapoi</button>
              <button mat-flat-button type="button" (click)="step.set(2)">Mai departe</button>
            </div>
          }

          @case (2) {
            <p class="muted">Veniturile nete lunare (suma care intră efectiv în cont).</p>
            <form class="form" (ngSubmit)="toStep3()">
              <mat-form-field>
                <mat-label>Salariul dvs. net</mat-label><mat-icon matPrefix>work</mat-icon>
                <input matInput type="number" inputmode="decimal" min="0" name="mine" [(ngModel)]="salaryMine" />
                <span matTextSuffix>lei</span>
              </mat-form-field>
              @if (adults() > 1) {
                <mat-form-field>
                  <mat-label>Salariul partenerului (net)</mat-label><mat-icon matPrefix>work</mat-icon>
                  <input matInput type="number" inputmode="decimal" min="0" name="partner" [(ngModel)]="salaryPartner" />
                  <span matTextSuffix>lei</span>
                </mat-form-field>
              }
              @if (children() > 0) {
                <mat-form-field>
                  <mat-label>Alocațiile copiilor (total)</mat-label><mat-icon matPrefix>child_care</mat-icon>
                  <input matInput type="number" inputmode="decimal" min="0" name="allow" [(ngModel)]="allowances" />
                  <span matTextSuffix>lei</span>
                </mat-form-field>
              }
              <mat-form-field>
                <mat-label>Bonuri de masă pe lună (opțional)</mat-label><mat-icon matPrefix>lunch_dining</mat-icon>
                <input matInput type="number" inputmode="decimal" min="0" name="vouchers" [(ngModel)]="mealVouchers" />
                <span matTextSuffix>lei</span>
                <mat-hint>Totalul care intră lunar pe cardurile de masă ale familiei; se folosesc pentru alimente</mat-hint>
              </mat-form-field>
              <mat-form-field>
                <mat-label>Alte venituri lunare (opțional)</mat-label><mat-icon matPrefix>add_card</mat-icon>
                <input matInput type="number" inputmode="decimal" min="0" name="other" [(ngModel)]="otherIncome" />
                <span matTextSuffix>lei</span>
              </mat-form-field>
              @if (incomeError()) { <p class="form-error"><mat-icon>error</mat-icon>Treceți cel puțin un venit, ca să putem estima bugetul.</p> }
              <div class="form-actions">
                <button mat-button type="button" (click)="step.set(1)">Înapoi</button>
                <button mat-flat-button type="submit">Mai departe</button>
              </div>
            </form>
          }

          @case (3) {
            <p class="muted">Cheltuielile mari pe lună. <strong>Lăsați gol ce nu știți</strong>: estimăm noi.</p>
            <form class="form" (ngSubmit)="toPreview()">
              @for (code of fixedCodes; track code) {
                <mat-form-field>
                  <mat-label>{{ fixedLabel[code].label }}</mat-label><mat-icon matPrefix>{{ fixedLabel[code].icon }}</mat-icon>
                  <input matInput type="number" inputmode="decimal" min="0" [name]="code" [(ngModel)]="fixed[code]" />
                  <span matTextSuffix>lei</span>
                  @if (fixedLabel[code].hint) { <mat-hint>{{ fixedLabel[code].hint }}</mat-hint> }
                </mat-form-field>
              }
              <div class="form-actions">
                <button mat-button type="button" (click)="step.set(2)">Înapoi</button>
                <button mat-flat-button type="submit"><mat-icon>auto_awesome</mat-icon>Estimează restul</button>
              </div>
            </form>
          }

          @case (4) {
            <p class="muted">Verificați sumele. Cele marcate <span class="ob-tag est">estimat</span> le-a calculat aplicația;
              schimbați orice nu vi se potrivește (0 = scoateți rândul).</p>
            <div class="ob-summary">
              <div><small>Venituri</small><strong class="pos">{{ totals().income | lei }}</strong></div>
              <div><small>Cheltuieli</small><strong>{{ totals().expenses | lei }}</strong></div>
              <div><small>Economii</small><strong class="pos">{{ totals().savings | lei }}</strong></div>
              <div><small>Rămân</small><strong [class.neg]="totals().left < 0">{{ totals().left | lei }}</strong></div>
            </div>
            @if (totals().left < 0) {
              <p class="form-error"><mat-icon>warning</mat-icon>Cheltuielile depășesc veniturile cu {{ -totals().left | lei }}. Micșorați câteva sume.</p>
            }
            @for (g of groups; track g.key) {
              @if (rowsOf(g.key).length) {
                <h3 class="ob-group">{{ g.label }}</h3>
                <div class="ob-rows">
                  @for (r of rowsOf(g.key); track $index) {
                    <div class="ob-row">
                      <mat-icon class="cat-icon">{{ iconOf(r) }}</mat-icon>
                      <span class="ob-name">
                        {{ nameOf(r) }}
                        <span class="ob-tags">
                          <span class="ob-tag" [class.est]="r.source === 'estimat'">{{ r.source === 'estimat' ? 'estimat' : 'de la dvs.' }}</span>
                          @if (r.recurring) { <span class="ob-tag rec"><mat-icon>repeat</mat-icon>lunar</span> }
                        </span>
                      </span>
                      <input class="ob-amount" type="number" inputmode="decimal" min="0" [attr.aria-label]="'Suma pentru ' + nameOf(r)"
                             [ngModel]="r.amount" (ngModelChange)="setAmount(r, $event)" />
                    </div>
                  }
                </div>
              }
            }
            @if (vouchers().vouchers > 0) {
              <p class="ob-note"><mat-icon>lunch_dining</mat-icon>
                <span>Bonurile de masă acoperă <strong>{{ vouchers().covered | lei }}</strong> din alimente;
                  @if (vouchers().fromCash > 0) { restul de <strong>{{ vouchers().fromCash | lei }}</strong> vine din salarii. }
                  @else if (vouchers().unused > 0) { vă rămân <strong>{{ vouchers().unused | lei }}</strong> pe card, pe care le puteți folosi tot pe mâncare. }
                  @else { alimentele sunt plătite integral din bonuri. }
                </span>
              </p>
            }
            <div class="ob-options">
              <mat-checkbox [(ngModel)]="addThisMonth" name="addm">Trec acum în luna curentă veniturile și plățile fixe de mai sus (<mat-icon class="inline">repeat</mat-icon> lunar)</mat-checkbox>
              @if (!hasGoals()) {
                <mat-checkbox [(ngModel)]="emergencyGoal" name="goal">Creez obiectivul „Fond de urgență” (3 luni de cheltuieli de bază)</mat-checkbox>
              }
            </div>
            <p class="muted small">Se salvează ca <strong>bugete lunare</strong> și <strong>tranzacții recurente</strong>, nu ca tranzacții inventate:
              rapoartele rămân pe cheltuielile reale. Le puteți schimba oricând din Bugete și Tranzacții → Recurente.</p>
            <div class="form-actions">
              <button mat-button type="button" (click)="step.set(3)">Înapoi</button>
              <button mat-flat-button type="button" (click)="save()" [disabled]="saving() || totals().income <= 0">
                <mat-icon>check</mat-icon>{{ saving() ? 'Se salvează…' : 'Salvează' }}
              </button>
            </div>
          }
        }
      </app-modal>
    }
  `,
})
export class OnboardingComponent {
  protected readonly onboarding = inject(OnboardingService);
  private readonly data = inject(DataService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  protected readonly titles = ['Hai să pornim în 2 minute', 'Familia', 'Veniturile', 'Cheltuielile mari', 'Bugetul propus'];
  protected readonly fixedCodes = FIXED_CODES;
  protected readonly fixedLabel = FIXED_LABEL;
  protected readonly groups = [
    { key: 'venit', label: 'Venituri' },
    { key: 'nevoi', label: 'Nevoi de bază' },
    { key: 'dorinte', label: 'Dorințe' },
    { key: 'economii', label: 'Economii' },
  ];

  protected readonly step = signal(0);
  protected readonly adults = signal(2);
  protected readonly children = signal(0);
  protected readonly incomeError = signal(false);
  protected readonly rows = signal<PlanRow[]>([]);
  protected readonly saving = signal(false);
  protected readonly totals = computed(() => planTotals(this.rows()));
  /** Cât din alimente plătesc bonurile de masă (afișat sub listă). */
  protected readonly vouchers = computed(() => voucherCover(this.rows()));
  protected readonly hasGoals = computed(() => this.data.goals().length > 0);

  // Câmpurile formularelor (legate cu [(ngModel)]).
  protected salaryMine: number | null = null;
  protected salaryPartner: number | null = null;
  protected allowances: number | null = null;
  protected mealVouchers: number | null = null;
  protected otherIncome: number | null = null;
  protected fixed: Partial<Record<FixedCode, number | null>> = {};
  protected addThisMonth = true;
  protected emergencyGoal = true;

  /** Butoanele + / − de la adulți și copii. */
  protected bump(which: 'adults' | 'children', delta: number): void {
    this[which].update((v) => v + delta);
  }

  /** Pasul 2 → 3: cerem cel puțin un venit. */
  protected toStep3(): void {
    const total = [this.salaryMine, this.adults() > 1 ? this.salaryPartner : 0, this.children() > 0 ? this.allowances : 0, this.mealVouchers, this.otherIncome]
      .reduce<number>((s, v) => s + (Number(v) || 0), 0);
    this.incomeError.set(total <= 0);
    if (total > 0) this.step.set(3);
  }

  /** Pasul 3 → 4: calculăm estimarea (logic/onboarding.ts). */
  protected toPreview(): void {
    const input: OnboardingInput = {
      adults: this.adults(),
      children: this.children(),
      salaryMine: Number(this.salaryMine) || 0,
      salaryPartner: Number(this.salaryPartner) || 0,
      allowances: Number(this.allowances) || 0,
      mealVouchers: Number(this.mealVouchers) || 0,
      otherIncome: Number(this.otherIncome) || 0,
      fixed: Object.fromEntries(Object.entries(this.fixed).map(([k, v]) => [k, Number(v) || 0])),
    };
    this.rows.set(estimatePlan(input));
    this.step.set(4);
  }

  /** Rândurile unui grup din previzualizare (venituri, nevoi, dorințe, economii). */
  protected rowsOf(key: string): PlanRow[] {
    return this.rows().filter((r) => (key === 'venit' ? r.type === 'venit' : r.type === 'cheltuiala' && r.grp === key));
  }

  /** O sumă modificată de utilizator: rândul devine „de la dvs.”. */
  protected setAmount(row: PlanRow, value: number | string | null): void {
    const amount = Math.max(0, Math.round(Number(value) || 0));
    this.rows.update((list) => list.map((r) => (r === row ? { ...r, amount, source: 'tu' as const } : r)));
  }

  /** Numele categoriei, iar la venituri textul rândului (ex. „Salariu partener”). */
  protected nameOf(r: PlanRow): string {
    if (r.type === 'venit') return r.description;
    return this.data.categories().find((c) => c.code === r.code)?.name ?? r.code;
  }

  /** Iconița Material a categoriei. */
  protected iconOf(r: PlanRow): string {
    const c = this.data.categories().find((x) => x.code === r.code);
    return categoryIcon(c?.icon, r.code);
  }

  /** „Am un extras de cont”: ducem utilizatorul la importul CSV. */
  protected goImport(): void {
    this.close();
    this.router.navigate(['/tranzactii'], { queryParams: { importa: 1 } });
  }

  /** Salvează bugetele, recurentele și (opțional) tranzacțiile fixe ale lunii și obiectivul de urgență. */
  protected async save(): Promise<void> {
    this.saving.set(true);
    try {
      const r = await this.data.applyOnboarding(this.rows(), {
        addThisMonth: this.addThisMonth,
        emergencyGoal: this.emergencyGoal && !this.hasGoals(),
      });
      this.toast.show(`Gata! Am salvat ${r.budgets} bugete și ${r.recurring} tranzacții recurente`);
      this.close();
      this.router.navigate(['/bugete']);
    } catch (err) {
      this.toast.error(errorMessage(err));
    } finally {
      this.saving.set(false);
    }
  }

  /** Închide fereastra și o pregătește pentru data viitoare. */
  protected close(): void {
    this.onboarding.open.set(false);
    this.step.set(0);
    this.incomeError.set(false);
  }
}
