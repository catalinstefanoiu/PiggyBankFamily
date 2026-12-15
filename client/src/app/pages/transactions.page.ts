/**
 * transactions.page.ts — lista tranzacțiilor lunii selectate, cu filtre (tip, categorie,
 * membru, căutare), sortare și paginare (MatTable), plus import și export CSV.
 */
import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginator, MatPaginatorModule } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSort, MatSortModule } from '@angular/material/sort';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { DataService } from '../core/data.service';
import { errorMessage } from '../core/errors';
import { FORMAT_PIPES, GRP_LABEL } from '../core/format';
import type { ImportResult, RecurringTemplate, Transaction, TxType } from '../core/models';
import { MonthService, ToastService } from '../core/state.service';
import { exportCsv, planImport, suggestRuleKeyword } from '../logic/csv';
import { monthBounds, pendingRecurringForMonth } from '../logic/finance';
import { ConfirmComponent, ModalComponent } from '../shared/modal.component';
import { TransactionFormComponent } from '../shared/transaction-form.component';

interface ImportPreviewItem {
  include: boolean;
  type: TxType;
  amount: number;
  date: string;
  description: string;
  category_id: string;
  originalCategoryId: string;
  member_id: string;
  matchedBy?: 'rule' | 'csv' | 'keyword' | 'fallback';
  saveRule: boolean;
  keyword: string;
}

interface PendingRecurringItem {
  checked: boolean;
  template: RecurringTemplate;
  date: string;
  amount: number;
}

interface RecurringFormState {
  id: string | null;
  type: TxType;
  amount: string;
  day: number;
  category_id: string | null;
  member_id: string;
  description: string;
  active: boolean;
  last_generated_month: string | null;
}

@Component({
  selector: 'app-transactions',
  imports: [
    FormsModule, TransactionFormComponent, ConfirmComponent, ModalComponent,
    MatCardModule, MatTableModule, MatSortModule, MatPaginatorModule, MatFormFieldModule, MatInputModule, MatSelectModule,
    MatButtonModule, MatButtonToggleModule, MatCheckboxModule, MatIconModule, MatTooltipModule, MatProgressBarModule, ...FORMAT_PIPES,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>Tranzacții</h1>
        <p class="muted">Toate veniturile și cheltuielile familiei din {{ month.label() }}</p>
      </div>
      <div class="actions">
        <button mat-stroked-button type="button" (click)="openRecurring()">
          <mat-icon>repeat</mat-icon>Recurente{{ pendingRecurring().length ? ' (' + pendingRecurring().length + ')' : '' }}
        </button>
        <button mat-stroked-button type="button" (click)="importing.set(true)"><mat-icon>upload_file</mat-icon>Importă extras CSV</button>
        <button mat-stroked-button type="button" (click)="exportCsv()"><mat-icon>download</mat-icon>Exportă CSV</button>
        @if (!handset()) {
          <button mat-flat-button type="button" (click)="creating.set(true)"><mat-icon>add</mat-icon>Adaugă</button>
        }
      </div>
    </div>

    @if (handset()) {
      <!-- Pe telefon filtrele stau ascunse și se deschid la cerere, ca lista să fie vizibilă imediat -->
      <button mat-stroked-button type="button" class="filter-toggle" (click)="showFilters.set(!showFilters())" [attr.aria-expanded]="showFilters()">
        <mat-icon>filter_list</mat-icon>Filtre{{ activeFilters() ? ' (' + activeFilters() + ')' : '' }}
        <mat-icon iconPositionEnd>{{ showFilters() ? 'expand_less' : 'expand_more' }}</mat-icon>
      </button>
    }
    @if (!handset() || showFilters()) {
    <mat-card class="filters">
      <mat-form-field class="dense">
        <mat-label>Tip</mat-label>
        <mat-select [(ngModel)]="type" (ngModelChange)="reload()">
          <mat-option value="">Toate tipurile</mat-option>
          <mat-option value="cheltuiala">Cheltuieli</mat-option>
          <mat-option value="venit">Venituri</mat-option>
        </mat-select>
      </mat-form-field>
      <mat-form-field class="dense">
        <mat-label>Categorie</mat-label>
        <mat-select [(ngModel)]="categoryId" (ngModelChange)="reload()">
          <mat-option value="">Toate categoriile</mat-option>
          @for (c of data.categories(); track c.id) {
            <mat-option [value]="'' + c.id"><mat-icon class="cat-icon">{{ c.icon }}</mat-icon>{{ c.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field class="dense">
        <mat-label>Membru</mat-label>
        <mat-select [(ngModel)]="memberId" (ngModelChange)="reload()">
          <mat-option value="">Toți membrii</mat-option>
          <mat-option value="comun">Comun</mat-option>
          @for (m of data.members(); track m.id) {
            <mat-option [value]="'' + m.id">{{ m.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field class="dense">
        <mat-label>Caută în descriere</mat-label>
        <mat-icon matPrefix>search</mat-icon>
        <input matInput type="search" [(ngModel)]="q" (ngModelChange)="searchChanged()" placeholder="ex. Kaufland" />
      </mat-form-field>
    </mat-card>

    }

    <div class="summary-line">
      <span><mat-icon>list</mat-icon>{{ rows().length }} tranzacții</span>
      <span><mat-icon class="income">trending_up</mat-icon>Venituri: <strong class="income">{{ totals().income | lei }}</strong></span>
      <span><mat-icon>trending_down</mat-icon>Cheltuieli consum: <strong>{{ totals().expenses | lei }}</strong></span>
      @if (totals().saved > 0) {
        <span><mat-icon class="income">savings</mat-icon>Economii: <strong class="income">{{ totals().saved | lei }}</strong></span>
      }
    </div>

    @if (pendingRecurring().length > 0) {
      <div class="recurring-banner">
        <span><mat-icon>event_repeat</mat-icon>Aveți <strong>{{ pendingRecurring().length }}</strong> {{ pendingRecurring().length === 1 ? 'tranzacție recurentă negenerată' : 'tranzacții recurente negenerate' }} pentru {{ month.label() }}.</span>
        <button mat-flat-button type="button" (click)="openRecurring()">Generează acum</button>
      </div>
    }

    @if (handset()) {
      <!-- Pe telefon: listă simplă; atingerea unui rând deschide editarea -->
      <mat-card class="tx-mobile-card">
        @if (loading()) {
          <mat-progress-bar mode="indeterminate" />
        }
        <ul class="tx-list tx-mobile">
          @for (t of rows().slice(0, shown()); track t.id) {
            <li>
              <button type="button" class="tx-tap" (click)="editing.set(t)" [attr.aria-label]="'Modifică ' + (t.description || t.category_name)">
                <span class="tx-icon"><mat-icon>{{ t.category_icon }}</mat-icon></span>
                <span class="tx-main">
                  <strong>{{ t.description || t.category_name }}</strong>
                  <small>{{ t.date | dateLabel }} · {{ t.category_name }}{{ t.member_name ? ' · ' + t.member_name : '' }}</small>
                </span>
                <span class="amount" [class.income]="t.type === 'venit'">{{ t.type === 'venit' ? '+' : '−' }}{{ t.amount | lei: true }}</span>
              </button>
              <button mat-icon-button type="button" (click)="deleting.set(t)" aria-label="Șterge"><mat-icon>delete_outline</mat-icon></button>
            </li>
          } @empty {
            <li class="muted empty">{{ loading() ? 'Se încarcă…' : 'Nicio tranzacție pentru filtrele alese.' }}</li>
          }
        </ul>
        @if (rows().length > shown()) {
          <button mat-button type="button" class="block" (click)="shown.set(shown() + 30)">Arată mai multe ({{ rows().length - shown() }})</button>
        }
      </mat-card>
    } @else {
    <mat-card class="table-card">
      @if (loading()) {
        <mat-progress-bar mode="indeterminate" class="table-progress" />
      }
      <table mat-table [dataSource]="dataSource" matSort matSortActive="date" matSortDirection="desc" class="tx-table">
        <ng-container matColumnDef="date">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Data</th>
          <td mat-cell *matCellDef="let t" class="nowrap">{{ t.date | dateLabel }}</td>
        </ng-container>
        <ng-container matColumnDef="description">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Descriere</th>
          <td mat-cell *matCellDef="let t">{{ t.description || '—' }}</td>
        </ng-container>
        <ng-container matColumnDef="category">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Categorie</th>
          <td mat-cell *matCellDef="let t"><span class="cat"><mat-icon class="cat-icon">{{ t.category_icon }}</mat-icon>{{ t.category_name }}</span></td>
        </ng-container>
        <ng-container matColumnDef="member">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Membru</th>
          <td mat-cell *matCellDef="let t">
            @if (t.member_name) {
              <span class="member-tag"><i [style.background]="t.member_color"></i>{{ t.member_name }}</span>
            } @else {
              <span class="muted">comun</span>
            }
          </td>
        </ng-container>
        <ng-container matColumnDef="amount">
          <th mat-header-cell *matHeaderCellDef mat-sort-header arrowPosition="before" class="num">Sumă</th>
          <td mat-cell *matCellDef="let t" class="num amount" [class.income]="t.type === 'venit'">{{ t.type === 'venit' ? '+' : '−' }}{{ t.amount | lei: true }}</td>
        </ng-container>
        <ng-container matColumnDef="actions">
          <th mat-header-cell *matHeaderCellDef><span class="sr-only">Acțiuni</span></th>
          <td mat-cell *matCellDef="let t" class="row-actions">
            <button mat-icon-button type="button" (click)="editing.set(t)" matTooltip="Modifică" aria-label="Modifică"><mat-icon>edit</mat-icon></button>
            <button mat-icon-button type="button" (click)="deleting.set(t)" matTooltip="Șterge" aria-label="Șterge"><mat-icon>delete</mat-icon></button>
          </td>
        </ng-container>

        <tr mat-header-row *matHeaderRowDef="columns"></tr>
        <tr mat-row *matRowDef="let row; columns: columns"></tr>
        <tr class="mat-mdc-row" *matNoDataRow>
          <td class="mat-mdc-cell muted empty" [attr.colspan]="columns.length">{{ loading() ? 'Se încarcă…' : 'Nicio tranzacție pentru filtrele alese.' }}</td>
        </tr>
      </table>
      <mat-paginator [pageSize]="15" [pageSizeOptions]="[15, 30, 100]" showFirstLastButtons aria-label="Alege pagina" />
    </mat-card>
    }

    @if (creating()) {
      <app-transaction-form (closed)="creating.set(false)" (saved)="creating.set(false)" />
    }
    @if (editing(); as t) {
      <app-transaction-form [transaction]="t" (closed)="editing.set(null)" (saved)="editing.set(null)" />
    }
    @if (deleting(); as t) {
      <app-confirm
        title="Ștergi tranzacția?"
        [message]="(t.description || t.category_name) + ' — ' + (t.amount | lei: true) + '. Acțiunea nu poate fi anulată.'"
        (confirm)="remove(t)"
        (cancel)="deleting.set(null)" />
    }
    @if (importing()) {
      <app-modal title="Importă un extras de cont (CSV)" [width]="importPreview() ? 860 : 640" (closed)="closeImport()">
        <!-- Bara de progres: arată că importul lucrează (salvarea în cloud poate dura câteva secunde). -->
        @if (importStage(); as stage) {
          <div class="import-progress" role="status" aria-live="polite">
            <mat-progress-bar mode="indeterminate" />
            <p class="muted small"><mat-icon class="inline">hourglass_top</mat-icon>{{ stage }}</p>
          </div>
        }
        @if (!importPreview(); as _) {
          <p class="muted small">
            Exportă extrasul din aplicația băncii în format CSV. Fișierul trebuie să aibă un cap de tabel cu coloanele <strong>data</strong> și
            <strong>suma</strong> (sau <strong>debit</strong>/<strong>credit</strong>), opțional <strong>descriere</strong>, <strong>tip</strong>, <strong>categorie</strong>.
            Sumele negative sunt cheltuieli. În pasul următor poți verifica și corecta categoriile înainte de salvare.
          </p>
          <div class="form">
            <div class="file-pick">
              <input #file type="file" accept=".csv,text/csv" (change)="readFile($event)" hidden />
              <button mat-stroked-button type="button" (click)="file.click()"><mat-icon>attach_file</mat-icon>Alege fișierul CSV</button>
              <span class="muted small">{{ fileName() || 'niciun fișier ales' }}</span>
            </div>
            <mat-form-field>
              <mat-label>sau lipește conținutul</mat-label>
              <textarea matInput rows="6" [(ngModel)]="csvText" placeholder="Data;Descriere;Suma&#10;01.12.2026;KAUFLAND BRASOV;-245,30"></textarea>
            </mat-form-field>
            <mat-form-field>
              <mat-label>Atribuie implicit tranzacțiile lui</mat-label>
              <mat-select [(ngModel)]="importMember">
                <mat-option value="">Comun (toată familia)</mat-option>
                @for (m of data.members(); track m.id) {
                  <mat-option [value]="m.id">{{ m.name }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            @if (importResult(); as r) {
              <div class="import-result">
                <p><mat-icon class="income">check_circle</mat-icon>Importate: <strong>{{ r.imported }}</strong> · Duplicate ignorate: {{ r.duplicates }} · Rânduri sărite: {{ r.skipped.length }}</p>
                @for (s of r.skipped.slice(0, 5); track s.line) {
                  <p class="muted small">Rândul {{ s.line }}: {{ s.reason }}</p>
                }
              </div>
            }
            <div class="form-actions">
              <button mat-button type="button" (click)="closeImport()">Închide</button>
              <button mat-flat-button type="button" [disabled]="!csvText.trim() || busy()" (click)="analyzeCsv()"><mat-icon>preview</mat-icon>Previzualizează</button>
            </div>
          </div>
        } @else {
          @let preview = importPreview()!;
          @if (importResult(); as r) {
            <div class="import-result" style="margin-bottom: 12px;">
              <p><mat-icon class="income">fact_check</mat-icon>Găsite: <strong>{{ preview.length }}</strong> · Duplicate ignorate: {{ r.duplicates }} · Rânduri sărite: {{ r.skipped.length }}</p>
              @for (s of r.skipped.slice(0, 5); track s.line) {
                <p class="muted small">Rândul {{ s.line }}: {{ s.reason }}</p>
              }
            </div>
          }
          @if (preview.length === 0) {
            <p class="muted empty">Nu există tranzacții noi de importat (toate sunt duplicate sau invalide).</p>
          } @else {
            <div class="csv-preview-list">
              @for (row of preview; track $index) {
                <div class="csv-preview-row" [class.fallback]="row.matchedBy === 'fallback'">
                  <mat-checkbox [(ngModel)]="row.include" [attr.aria-label]="'Include ' + row.description" />
                  <div class="csv-row-info">
                    <strong>{{ row.description || 'Fără descriere' }}</strong>
                    <small class="muted">{{ row.date | dateLabel }} · <span [class.income]="row.type === 'venit'">{{ row.type === 'venit' ? '+' : '−' }}{{ row.amount | lei: true }}</span>
                      @if (row.matchedBy === 'rule') { · <em>regulă salvată</em> }
                      @else if (row.matchedBy === 'fallback') { · <em>neîncadrat automat</em> }
                    </small>
                    @if (row.category_id !== row.originalCategoryId || row.matchedBy === 'fallback') {
                      <div class="csv-rule-row">
                        <mat-checkbox [(ngModel)]="row.saveRule">Reține regula</mat-checkbox>
                        @if (row.saveRule) {
                          <input class="csv-keyword-input" [(ngModel)]="row.keyword" placeholder="cuvânt-cheie" maxlength="40" aria-label="Cuvânt-cheie regulă" />
                        }
                      </div>
                    }
                  </div>
                  <mat-form-field class="dense csv-cat-field">
                    <mat-label>Categorie</mat-label>
                    <mat-select [(ngModel)]="row.category_id">
                      @for (c of categoriesFor(row.type); track c.id) {
                        <mat-option [value]="c.id"><mat-icon class="cat-icon">{{ c.icon }}</mat-icon>{{ c.name }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>
                  <mat-form-field class="dense csv-mem-field">
                    <mat-label>Membru</mat-label>
                    <mat-select [(ngModel)]="row.member_id">
                      <mat-option value="">Comun</mat-option>
                      @for (m of data.members(); track m.id) {
                        <mat-option [value]="m.id">{{ m.name }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>
                </div>
              }
            </div>
          }
          <div class="form-actions">
            <button mat-button type="button" (click)="importPreview.set(null)">Înapoi</button>
            <button mat-flat-button type="button" [disabled]="selectedPreviewCount() === 0 || busy()" (click)="commitPreview()">
              <mat-icon>upload</mat-icon>{{ busy() ? 'Se importă…' : 'Importă ' + selectedPreviewCount() + ' tranzacții' }}
            </button>
          </div>
        }
      </app-modal>
    }

    @if (recurringOpen()) {
      <app-modal title="Tranzacții recurente lunare" [width]="720" (closed)="closeRecurring()">
        @if (recurringForm(); as rf) {
          <form class="form" (ngSubmit)="saveRecurring(rf)">
            <mat-button-toggle-group class="full" name="rtype" [value]="rf.type" (change)="setRecurringType(rf, $event.value)" aria-label="Tipul șablonului">
              <mat-button-toggle value="cheltuiala"><mat-icon>trending_down</mat-icon> Cheltuială</mat-button-toggle>
              <mat-button-toggle value="venit"><mat-icon>trending_up</mat-icon> Venit</mat-button-toggle>
            </mat-button-toggle-group>
            <div class="row-2">
              <mat-form-field>
                <mat-label>Sumă</mat-label>
                <input matInput name="ramount" [(ngModel)]="rf.amount" inputmode="decimal" required cdkFocusInitial />
                <span matTextSuffix>lei</span>
              </mat-form-field>
              <mat-form-field>
                <mat-label>Ziua din lună (1–31)</mat-label>
                <input matInput name="rday" type="number" min="1" max="31" [(ngModel)]="rf.day" required />
              </mat-form-field>
            </div>
            <mat-form-field>
              <mat-label>Categorie</mat-label>
              <mat-select name="rcat" [(ngModel)]="rf.category_id" required>
                @for (g of recurringGroups(rf.type); track g.label) {
                  <mat-optgroup [label]="g.label">
                    @for (c of g.items; track c.id) {
                      <mat-option [value]="c.id"><mat-icon class="cat-icon">{{ c.icon }}</mat-icon>{{ c.name }}</mat-option>
                    }
                  </mat-optgroup>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field>
              <mat-label>Membru</mat-label>
              <mat-select name="rmem" [(ngModel)]="rf.member_id">
                <mat-option value="">Comun (toată familia)</mat-option>
                @for (m of data.members(); track m.id) {
                  <mat-option [value]="m.id">{{ m.name }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field>
              <mat-label>Descriere</mat-label>
              <input matInput name="rdesc" [(ngModel)]="rf.description" maxlength="200" required placeholder="ex. Rată credit, Salariu, Netflix" />
            </mat-form-field>
            <div class="form-actions">
              <button mat-button type="button" (click)="recurringForm.set(null)">Renunță</button>
              <button mat-flat-button type="submit" [disabled]="busy()"><mat-icon>check</mat-icon>Salvează șablonul</button>
            </div>
          </form>
        } @else {
          @if (pendingList().length > 0) {
            <h3 class="sub" style="margin-top: 0;">De generat pentru {{ month.label() }}</h3>
            <div class="recurring-pending-list">
              @for (item of pendingList(); track item.template.id) {
                <div class="recurring-pending-row">
                  <mat-checkbox [(ngModel)]="item.checked" [attr.aria-label]="'Generează ' + item.template.description" />
                  <span class="tx-icon"><mat-icon>{{ item.template.category_icon }}</mat-icon></span>
                  <div class="tx-main">
                    <strong>{{ item.template.description }}</strong>
                    <small>{{ item.date | dateLabel }} · {{ item.template.category_name }}{{ item.template.member_name ? ' · ' + item.template.member_name : '' }}</small>
                  </div>
                  <mat-form-field class="dense recurring-amt-field">
                    <mat-label>Sumă</mat-label>
                    <input matInput type="number" min="1" step="1" [(ngModel)]="item.amount" />
                    <span matTextSuffix>lei</span>
                  </mat-form-field>
                </div>
              }
            </div>
            <div class="form-actions" style="margin-bottom: 18px;">
              <button mat-flat-button type="button" [disabled]="selectedPendingCount() === 0 || busy()" (click)="generateSelected()">
                <mat-icon>playlist_add_check</mat-icon>Generează {{ selectedPendingCount() }} pentru {{ month.label() }}
              </button>
            </div>
          }

          <div class="card-head" style="margin-top: 6px;">
            <h3 class="sub" style="margin: 0;">Șabloane lunare ({{ data.recurring().length }})</h3>
            <button mat-stroked-button type="button" (click)="openRecurringForm(null)"><mat-icon>add</mat-icon>Șablon nou</button>
          </div>
          <ul class="recurring-list">
            @for (r of data.recurring(); track r.id) {
              <li [class.paused]="!r.active">
                <span class="tx-icon"><mat-icon>{{ r.category_icon }}</mat-icon></span>
                <div class="tx-main">
                  <strong>{{ r.description }}</strong>
                  <small>Ziua {{ r.day }} · {{ r.category_name }}{{ r.member_name ? ' · ' + r.member_name : '' }}{{ !r.active ? ' · în pauză' : '' }}</small>
                </div>
                <span class="amount" [class.income]="r.type === 'venit'">{{ r.type === 'venit' ? '+' : '−' }}{{ r.amount | lei }}</span>
                <button mat-icon-button type="button" (click)="toggleRecurring(r)" [matTooltip]="r.active ? 'Pune pe pauză' : 'Reactivează'" [attr.aria-label]="r.active ? 'Pune pe pauză' : 'Reactivează'">
                  <mat-icon>{{ r.active ? 'pause_circle' : 'play_circle' }}</mat-icon>
                </button>
                <button mat-icon-button type="button" (click)="openRecurringForm(r)" matTooltip="Modifică" aria-label="Modifică"><mat-icon>edit</mat-icon></button>
                <button mat-icon-button type="button" (click)="removeRecurring(r)" matTooltip="Șterge" aria-label="Șterge"><mat-icon>delete</mat-icon></button>
              </li>
            } @empty {
              <li class="muted empty">Niciun șablon recurent încă. Adăugați salariul, chiria/rata sau abonamentele lunare.</li>
            }
          </ul>
          <div class="form-actions">
            <button mat-button type="button" (click)="closeRecurring()">Închide</button>
          </div>
        }
      </app-modal>
    }
  `,
})
export class TransactionsPage {
  protected readonly month = inject(MonthService);
  protected readonly data = inject(DataService);
  private readonly toast = inject(ToastService);

  private readonly paginator = viewChild(MatPaginator);
  private readonly sort = viewChild(MatSort);

  protected readonly columns = ['date', 'description', 'category', 'member', 'amount', 'actions'];
  protected readonly dataSource = new MatTableDataSource<Transaction>([]);
  /** Crește la fiecare schimbare de filtru, ca lista să se recalculeze. */
  private readonly filterVersion = signal(0);
  /** Tranzacțiile lunii care trec de filtrele alese. */
  protected readonly rows = computed<Transaction[]>(() => {
    this.filterVersion(); // dependență: recalculăm când se schimbă filtrele
    const [start, end] = monthBounds(this.month.month());
    const q = this.q.trim().toLowerCase();
    return this.data.transactions().filter(
      (t) =>
        t.date >= start &&
        t.date < end &&
        (!this.type || t.type === this.type) &&
        (!this.categoryId || t.category_id === this.categoryId) &&
        (!this.memberId || (this.memberId === 'comun' ? t.member_id === null : t.member_id === this.memberId)) &&
        (!q || t.description.toLowerCase().includes(q) || t.category_name.toLowerCase().includes(q)),
    );
  });
  protected readonly loading = computed(() => !this.data.loaded());
  protected readonly creating = signal(false);
  /** Ecran îngust (telefon)? Atunci afișăm o listă în loc de tabel. */
  protected readonly handset = toSignal(inject(BreakpointObserver).observe('(max-width: 899px)').pipe(map((r) => r.matches)), { initialValue: false });
  protected readonly showFilters = signal(false);
  /** Câte rânduri arată lista de pe telefon (crește cu „Arată mai multe”). */
  protected readonly shown = signal(30);
  /** Parametrul din adresă „?nou=1” (scurtătura „Tranzacție nouă” a aplicației instalate) deschide formularul. */
  readonly nou = input<string>();
  /** „?importa=1” (din pornirea rapidă) deschide direct importul extrasului CSV. */
  readonly importa = input<string>();
  protected readonly editing = signal<Transaction | null>(null);
  protected readonly deleting = signal<Transaction | null>(null);
  protected readonly importing = signal(false);
  protected readonly importResult = signal<ImportResult | null>(null);
  protected readonly importPreview = signal<ImportPreviewItem[] | null>(null);
  protected readonly recurringOpen = signal(false);
  protected readonly recurringForm = signal<RecurringFormState | null>(null);
  protected readonly pendingList = signal<PendingRecurringItem[]>([]);
  protected readonly pendingRecurring = computed(() =>
    pendingRecurringForMonth(this.data.recurring(), this.data.transactions(), this.month.month()),
  );
  protected readonly busy = signal(false);
  /** Ce face importul acum (ex. „Se salvează 14 tranzacții…”); null = nimic în curs. */
  protected readonly importStage = signal<string | null>(null);
  protected readonly fileName = signal('');

  protected type = '';
  protected categoryId = '';
  protected memberId = '';
  protected q = '';
  protected csvText = '';
  protected importMember = ''; // '' = comun (fără membru)
  private searchTimer?: ReturnType<typeof setTimeout>;

  protected readonly totals = computed(() => {
    let income = 0;
    let expenses = 0;
    let saved = 0;
    for (const t of this.rows()) {
      if (t.type === 'venit') income += t.amount;
      else if (t.category_grp === 'economii') saved += t.amount;
      else expenses += t.amount;
    }
    return { income, expenses, saved };
  });

  constructor() {
    // Sortarea după categorie / membru se face după nume, nu după id.
    this.dataSource.sortingDataAccessor = (t, col) => {
      switch (col) {
        case 'category':
          return t.category_name ?? '';
        case 'member':
          return t.member_name ?? '';
        case 'amount':
          return t.type === 'venit' ? t.amount : -t.amount;
        default:
          return (t as unknown as Record<string, string | number>)[col] ?? '';
      }
    };
    effect(() => {
      if (this.nou()) this.creating.set(true);
    });
    effect(() => {
      if (this.importa()) this.importing.set(true);
    });
    effect(() => {
      this.dataSource.paginator = this.paginator() ?? null;
      this.dataSource.sort = this.sort() ?? null;
    });
    effect(() => {
      this.dataSource.data = this.rows();
    });
  }

  /** Câte filtre sunt active (afișat pe butonul „Filtre” de pe telefon). */
  protected activeFilters(): number {
    this.filterVersion();
    return [this.type, this.categoryId, this.memberId, this.q.trim()].filter(Boolean).length;
  }

  /** Apelat când se schimbă un filtru: recalculăm lista și revenim la prima pagină. */
  protected reload(): void {
    this.filterVersion.update((v) => v + 1);
    this.paginator()?.firstPage();
    this.shown.set(30);
  }

  /** Căutarea se aplică după o pauză de 300 ms de la ultima tastă. */
  protected searchChanged(): void {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.reload(), 300);
  }

  /** Șterge tranzacția după confirmare. */
  protected async remove(t: Transaction): Promise<void> {
    try {
      await this.data.deleteTransaction(t.id);
      this.toast.show('Tranzacția a fost ștearsă');
      this.deleting.set(null);
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }

  /** Citește fișierul CSV ales de utilizator (în browser, fără să-l trimită nicăieri). */
  protected readFile(ev: Event): void {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.fileName.set(file.name);
    this.importStage.set(`Se citește fișierul ${file.name}…`);
    const reader = new FileReader();
    reader.onload = () => {
      this.csvText = String(reader.result ?? '');
      this.importResult.set(null);
      this.importStage.set(null);
    };
    reader.onerror = () => {
      this.importStage.set(null);
      this.toast.error('Fișierul nu a putut fi citit');
    };
    reader.readAsText(file, 'utf-8');
  }

  /** Analizează CSV-ul și afișează previzualizarea editabilă înainte de salvare. */
  protected analyzeCsv(): void {
    try {
      const { rows, result } = planImport(this.csvText, this.data.categories(), this.data.transactions(), this.data.merchantRules());
      this.importResult.set(result);
      this.importPreview.set(
        rows.map((r) => ({
          include: true,
          type: r.type,
          amount: r.amount,
          date: r.date,
          description: r.description,
          category_id: r.category_id,
          originalCategoryId: r.category_id,
          member_id: this.importMember,
          matchedBy: r.matchedBy,
          saveRule: false,
          keyword: suggestRuleKeyword(r.description),
        })),
      );
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }

  protected categoriesFor(type: TxType) {
    return this.data.categories().filter((c) => c.type === type);
  }

  protected selectedPreviewCount(): number {
    return (this.importPreview() ?? []).filter((r) => r.include).length;
  }

  /** Salvează rândurile bifate din previzualizarea CSV și regulile noi de comerciant. */
  protected async commitPreview(): Promise<void> {
    const items = (this.importPreview() ?? []).filter((r) => r.include);
    if (items.length === 0) return;
    this.busy.set(true);
    this.importStage.set(`Se salvează ${items.length} tranzacții în baza de date… Poate dura câteva secunde.`);
    try {
      const newRules = items
        .filter((r) => r.saveRule && r.keyword.trim().length >= 2)
        .map((r) => ({ keyword: r.keyword, type: r.type, category_id: r.category_id }));
      const count = await this.data.commitImportRows(
        items.map((r) => ({
          type: r.type,
          amount: r.amount,
          date: r.date,
          description: r.description,
          category_id: r.category_id,
          member_id: r.member_id || null,
        })),
        newRules,
      );
      this.toast.show(`Am importat ${count} tranzacții${newRules.length ? ` și ${newRules.length} reguli` : ''}`);
      this.closeImport();
    } catch (err) {
      this.toast.error(errorMessage(err));
    } finally {
      this.busy.set(false);
      this.importStage.set(null);
    }
  }

  /** Închide fereastra de import și golește formularul. */
  protected closeImport(): void {
    this.importing.set(false);
    this.importResult.set(null);
    this.importPreview.set(null);
    this.csvText = '';
    this.fileName.set('');
  }

  // ===================== Tranzacții recurente =====================

  protected openRecurring(): void {
    this.pendingList.set(
      this.pendingRecurring().map((p) => ({ checked: true, template: p.template, date: p.date, amount: p.template.amount })),
    );
    this.recurringForm.set(null);
    this.recurringOpen.set(true);
  }

  protected closeRecurring(): void {
    this.recurringOpen.set(false);
    this.recurringForm.set(null);
  }

  protected selectedPendingCount(): number {
    return this.pendingList().filter((p) => p.checked).length;
  }

  protected async generateSelected(): Promise<void> {
    const selected = this.pendingList().filter((p) => p.checked);
    if (selected.length === 0) return;
    this.busy.set(true);
    try {
      const n = await this.data.generateRecurring(
        selected.map((s) => ({ template: s.template, date: s.date, amount: s.amount })),
        this.month.month(),
      );
      this.toast.show(`Am generat ${n} tranzacții pentru ${this.month.label()}`);
      this.pendingList.set(
        this.pendingRecurring().map((p) => ({ checked: true, template: p.template, date: p.date, amount: p.template.amount })),
      );
    } catch (err) {
      this.toast.error(errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  protected openRecurringForm(r: RecurringTemplate | null): void {
    this.recurringForm.set(
      r
        ? {
            id: r.id,
            type: r.type,
            amount: String(r.amount).replace('.', ','),
            day: r.day,
            category_id: r.category_id,
            member_id: r.member_id ?? '',
            description: r.description,
            active: r.active,
            last_generated_month: r.last_generated_month,
          }
        : {
            id: null,
            type: 'cheltuiala',
            amount: '',
            day: 1,
            category_id: null,
            member_id: '',
            description: '',
            active: true,
            last_generated_month: null,
          },
    );
  }

  protected setRecurringType(rf: RecurringFormState, type: TxType): void {
    rf.type = type;
    rf.category_id = null;
  }

  protected recurringGroups(type: TxType) {
    const cats = this.data.categories().filter((c) => c.type === type);
    if (type === 'venit') return [{ label: 'Venituri', items: cats }];
    return ['nevoi', 'dorinte', 'economii'].map((g) => ({
      label: GRP_LABEL[g],
      items: cats.filter((c) => (c.grp ?? 'dorinte') === g),
    }));
  }

  protected async saveRecurring(rf: RecurringFormState): Promise<void> {
    if (!rf.category_id) {
      this.toast.error('Alegeți o categorie');
      return;
    }
    this.busy.set(true);
    try {
      await this.data.saveRecurring(rf.id, {
        type: rf.type,
        amount: rf.amount,
        day: rf.day,
        category_id: rf.category_id,
        member_id: rf.member_id || null,
        description: rf.description,
        active: rf.active,
        last_generated_month: rf.last_generated_month,
      });
      this.toast.show('Șablonul recurent a fost salvat');
      this.recurringForm.set(null);
      this.pendingList.set(
        this.pendingRecurring().map((p) => ({ checked: true, template: p.template, date: p.date, amount: p.template.amount })),
      );
    } catch (err) {
      this.toast.error(errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  protected async toggleRecurring(r: RecurringTemplate): Promise<void> {
    try {
      await this.data.toggleRecurring(r);
      this.pendingList.set(
        this.pendingRecurring().map((p) => ({ checked: true, template: p.template, date: p.date, amount: p.template.amount })),
      );
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }

  protected async removeRecurring(r: RecurringTemplate): Promise<void> {
    try {
      await this.data.deleteRecurring(r.id);
      this.toast.show('Șablonul recurent a fost șters');
      this.pendingList.set(
        this.pendingRecurring().map((p) => ({ checked: true, template: p.template, date: p.date, amount: p.template.amount })),
      );
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }

  /** Descarcă tranzacțiile lunii ca fișier CSV (se deschide în Excel). */
  protected exportCsv(): void {
    try {
      const [start, end] = monthBounds(this.month.month());
      const csv = exportCsv(this.data.transactions().filter((t) => t.date >= start && t.date < end));
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `pusculita-${this.month.month()}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }
}
