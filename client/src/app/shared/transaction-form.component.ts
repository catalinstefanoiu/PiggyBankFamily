/**
 * transaction-form.component.ts — fereastra pentru adăugarea sau modificarea unei tranzacții.
 *
 * Folosită din bara de sus (butonul „Tranzacție”) și din pagina Tranzacții (editare).
 * Categoriile sunt grupate pe Nevoi / Dorințe / Economii, ca alegerea să fie ușoară.
 */
import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { DataService } from '../core/data.service';
import { errorMessage } from '../core/errors';
import { dateToIso, GRP_LABEL, isoToDate } from '../core/format';
import type { Transaction, TxType } from '../core/models';
import { ToastService } from '../core/state.service';
import { ModalComponent } from './modal.component';

/** Câmpurile formularului (data e un obiect Date, pentru calendarul Angular Material). */
interface TxForm {
  type: TxType;
  amount: string;
  date: Date | null;
  category_id: string | null;
  member_id: string; // '' = comun (mat-select nu afișează bine valoarea null)
  description: string;
}

/** Formular de adăugare / modificare a unei tranzacții, într-un dialog Material. */
@Component({
  selector: 'app-transaction-form',
  imports: [FormsModule, ModalComponent, MatButtonModule, MatButtonToggleModule, MatCheckboxModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatIconModule, MatDatepickerModule],
  template: `
    <app-modal [title]="editing() ? 'Modifică tranzacția' : 'Tranzacție nouă'" (closed)="closed.emit()">
      <form (ngSubmit)="save()" class="form">
        <mat-button-toggle-group class="full" name="type" [value]="type()" (change)="setType($event.value)" aria-label="Tipul tranzacției">
          <mat-button-toggle value="cheltuiala"><mat-icon>trending_down</mat-icon> Cheltuială</mat-button-toggle>
          <mat-button-toggle value="venit"><mat-icon>trending_up</mat-icon> Venit</mat-button-toggle>
        </mat-button-toggle-group>
        <div class="row-2">
          <mat-form-field>
            <mat-label>Sumă</mat-label>
            <input matInput name="amount" [(ngModel)]="form.amount" inputmode="decimal" placeholder="0,00" required cdkFocusInitial />
            <span matTextSuffix>lei</span>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Data</mat-label>
            <input matInput name="date" [matDatepicker]="picker" [(ngModel)]="form.date" required />
            <mat-datepicker-toggle matIconSuffix [for]="picker" />
            <mat-datepicker #picker />
          </mat-form-field>
        </div>
        <mat-form-field>
          <mat-label>Categorie</mat-label>
          <mat-select name="category" [(ngModel)]="form.category_id" required>
            @for (g of groups(); track g.label) {
              <mat-optgroup [label]="g.label">
                @for (c of g.items; track c.id) {
                  <mat-option [value]="c.id"><mat-icon class="cat-icon">{{ c.icon }}</mat-icon>{{ c.name }}</mat-option>
                }
              </mat-optgroup>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field>
          <mat-label>{{ form.type === 'venit' ? 'Cine a încasat' : 'Pentru cine / cine a plătit' }}</mat-label>
          <mat-select name="member" [(ngModel)]="form.member_id">
            <mat-option value="">Comun (toată familia)</mat-option>
            @for (m of data.members(); track m.id) {
              <mat-option [value]="m.id">{{ m.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Descriere</mat-label>
          <input matInput name="description" [(ngModel)]="form.description" maxlength="200" placeholder="ex. Kaufland, factură Enel…" />
        </mat-form-field>
        @if (!editing()) {
          <mat-checkbox name="repeatMonthly" [(ngModel)]="repeatMonthly">
            Repetă lunar (salvează și ca șablon recurent)
          </mat-checkbox>
        }
        @if (error()) {
          <p class="form-error"><mat-icon>error</mat-icon>{{ error() }}</p>
        }
        <div class="form-actions">
          <button mat-button type="button" (click)="closed.emit()">Renunță</button>
          <button mat-flat-button type="submit" [disabled]="busy()">
            <mat-icon>check</mat-icon>{{ busy() ? 'Se salvează…' : 'Salvează' }}
          </button>
        </div>
      </form>
    </app-modal>
  `,
})
export class TransactionFormComponent implements OnInit {
  readonly transaction = input<Transaction | null>(null);
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly data = inject(DataService);
  private readonly toast = inject(ToastService);

  protected form: TxForm = { type: 'cheltuiala', amount: '', date: new Date(), category_id: null, member_id: '', description: '' };
  protected repeatMonthly = false;
  protected readonly type = signal<TxType>('cheltuiala');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly editing = computed(() => this.transaction() !== null);

  protected readonly groups = computed(() => {
    const cats = this.data.categories().filter((c) => c.type === this.type());
    if (this.type() === 'venit') return [{ label: 'Venituri', items: cats }];
    return ['nevoi', 'dorinte', 'economii'].map((g) => ({ label: GRP_LABEL[g], items: cats.filter((c) => (c.grp ?? 'dorinte') === g) }));
  });

  /** La deschidere: dacă edităm o tranzacție, completăm formularul cu datele ei. */
  ngOnInit(): void {
    const t = this.transaction();
    if (t) {
      this.form = { type: t.type, amount: String(t.amount).replace('.', ','), date: isoToDate(t.date), category_id: t.category_id, member_id: t.member_id ?? '', description: t.description };
      this.type.set(t.type);
    }
  }

  /** Schimbarea tipului (venit / cheltuială) golește categoria, pentru că listele diferă. */
  protected setType(type: TxType): void {
    this.form.type = type;
    this.form.category_id = null;
    this.type.set(type);
  }

  /** Validează și salvează tranzacția (nouă sau modificată). */
  protected async save(): Promise<void> {
    this.error.set('');
    if (!this.form.category_id) {
      this.error.set('Alege o categorie');
      return;
    }
    if (!this.form.date) {
      this.error.set('Alege data');
      return;
    }
    this.busy.set(true);
    try {
      const body = {
        type: this.form.type,
        amount: this.form.amount,
        date: dateToIso(this.form.date), // Date → „AAAA-LL-ZZ”
        category_id: this.form.category_id,
        member_id: this.form.member_id || null,
        description: this.form.description,
      };
      const t = this.transaction();
      if (t) {
        await this.data.updateTransaction(t.id, body);
      } else {
        await this.data.addTransaction(body);
        if (this.repeatMonthly) {
          const catName = this.data.categories().find((c) => c.id === body.category_id)?.name ?? 'Tranzacție';
          await this.data.saveRecurring(null, {
            type: body.type,
            amount: body.amount,
            day: this.form.date.getDate(),
            category_id: body.category_id,
            member_id: body.member_id,
            description: body.description.trim() || catName,
            active: true,
            last_generated_month: body.date.slice(0, 7),
          });
        }
      }
      this.toast.show(t ? 'Tranzacția a fost actualizată' : this.repeatMonthly ? 'Tranzacția și șablonul recurent au fost adăugate' : 'Tranzacția a fost adăugată');
      this.saved.emit();
    } catch (err) {
      this.error.set(errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }
}
