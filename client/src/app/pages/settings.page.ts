/**
 * settings.page.ts — Setări: numele familiei, codul de invitație, conturile din familie,
 * notificările, categoriile de venituri și cheltuieli și încărcarea datelor demonstrative.
 */
import { Component, computed, effect, inject, signal, Injector } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatListModule } from '@angular/material/list';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTooltipModule } from '@angular/material/tooltip';
import { collection, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
import { ICON_CHOICES } from '../logic/defaults';
import { Router } from '@angular/router';
import { OnboardingService } from '../shared/onboarding.component';
import { TourService } from '../shared/tour.component';
import { AuthService } from '../core/auth.service';
import { DataService } from '../core/data.service';
import { errorMessage } from '../core/errors';
import { db } from '../core/firebase';
import { GRP_LABEL, todayIso } from '../core/format';
import type { Category, Grp, MerchantRule, TxType } from '../core/models';
import { ThemeService, ToastService } from '../core/state.service';
import { ConfirmComponent, ModalComponent } from '../shared/modal.component';
import { NotificationsCardComponent } from '../shared/notifications-card.component';

/** Datele din formularul de categorie (id null = categorie nouă). */
interface CategoryForm {
  id: string | null;
  name: string;
  type: TxType;
  grp: Grp;
  icon: string;
}

@Component({
  selector: 'app-settings',
  imports: [
    FormsModule, ModalComponent, ConfirmComponent, NotificationsCardComponent,
    MatCardModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatSlideToggleModule, MatListModule, MatTooltipModule,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>Setări</h1>
        <p class="muted">Familia, membrii cu cont și categoriile de venituri și cheltuieli.</p>
      </div>
    </div>

    <section class="grid-2">
      <mat-card>
        <div class="card-head"><h2><mat-icon>person</mat-icon>Profilul meu și aspect</h2></div>
        <form class="form" (ngSubmit)="saveProfile()">
          <mat-form-field>
            <mat-label>Nume afișat</mat-label>
            <input matInput name="uname" [(ngModel)]="displayName" required maxlength="60" />
          </mat-form-field>
          <div class="theme-row">
            <span><mat-icon class="inline">{{ theme.dark() ? 'dark_mode' : 'light_mode' }}</mat-icon> Mod întunecat</span>
            <mat-slide-toggle [checked]="theme.dark()" (change)="theme.toggle()" aria-label="Mod întunecat" />
          </div>
          <div class="form-actions"><button mat-flat-button type="submit"><mat-icon>check</mat-icon>Salvează numele</button></div>
        </form>
      </mat-card>

      <mat-card>
        <div class="card-head"><h2><mat-icon>home</mat-icon>Familia</h2></div>
        <form class="form" (ngSubmit)="saveHousehold()">
          <mat-form-field>
            <mat-label>Numele familiei</mat-label>
            <input matInput name="hname" [(ngModel)]="householdName" [disabled]="!auth.isAdmin()" />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Moneda</mat-label>
            <input matInput value="RON (lei)" disabled />
          </mat-form-field>
          @if (auth.isAdmin()) {
            <div class="form-actions"><button mat-flat-button type="submit"><mat-icon>check</mat-icon>Salvează</button></div>
          }
        </form>
      </mat-card>
    </section>

    <section class="grid-2">
      <mat-card>
        <div class="card-head"><h2><mat-icon>key</mat-icon>Cod de invitație</h2></div>
        <p class="invite-code">{{ auth.household()?.invite_code }}</p>
        <!-- Pe telefon e mai simplu să copiezi codul și să-l trimiți pe WhatsApp -->
        <button mat-button type="button" (click)="copyCode()"><mat-icon>content_copy</mat-icon>Copiază codul</button>
        <p class="muted small">Cine se înregistrează cu acest cod intră în familia voastră și vede același buget.</p>
        @if (auth.isAdmin()) {
          <button mat-stroked-button type="button" (click)="regenerate()"><mat-icon>autorenew</mat-icon>Generează un cod nou</button>
        }
        <h3 class="sub">Conturi în familie</h3>
        <mat-list>
          @for (u of users(); track u.id) {
            <mat-list-item>
              <mat-icon matListItemIcon>{{ u.role === 'admin' ? 'admin_panel_settings' : 'person' }}</mat-icon>
              <span matListItemTitle>{{ u.name }}</span>
              <span matListItemLine>{{ u.email }} · {{ u.role === 'admin' ? 'administrator' : 'membru' }}</span>
            </mat-list-item>
          }
        </mat-list>
      </mat-card>

      <mat-card>
        <div class="card-head"><h2><mat-icon>rule</mat-icon>Reguli automate import CSV</h2></div>
        <p class="muted small">Cuvintele-cheie salvate la importul CSV încadrează automat tranzacțiile viitoare în categoria aleasă.</p>
        <ul class="cat-list">
          @for (r of data.merchantRules(); track r.id) {
            <li>
              <span>„{{ r.keyword }}” → {{ categoryName(r.category_id) }}</span>
              <span></span>
              <span></span>
              <button mat-icon-button type="button" (click)="removeRule(r)" matTooltip="Șterge regula" aria-label="Șterge regula"><mat-icon>delete</mat-icon></button>
            </li>
          } @empty {
            <li class="muted empty">Nu aveți încă reguli personalizate. Le puteți crea din pasul de previzualizare la Import CSV.</li>
          }
        </ul>
      </mat-card>
    </section>

    <section class="grid-2">
      <app-notifications-card />
    </section>

    <mat-card>
      <div class="card-head">
        <h2><mat-icon>category</mat-icon>Categorii</h2>
        <div class="actions">
          <button mat-stroked-button type="button" (click)="restoreDefaults()" matTooltip="Readaugă categoriile implicite care lipsesc"><mat-icon>settings_backup_restore</mat-icon>Categorii implicite</button>
          <button mat-flat-button type="button" (click)="openForm(null)"><mat-icon>add</mat-icon>Categorie nouă</button>
        </div>
      </div>
      <div class="cat-columns">
        @for (col of columns(); track col.label) {
          <div>
            <h3 class="sub">{{ col.label }}</h3>
            <ul class="cat-list">
              @for (c of col.items; track c.id) {
                <li>
                  <span><mat-icon class="cat-icon">{{ c.icon }}</mat-icon>{{ c.name }}</span>
                  <span class="muted small">{{ c.tx_count ?? 0 }} tranz.</span>
                  <button mat-icon-button type="button" (click)="openForm(c)" matTooltip="Modifică" aria-label="Modifică"><mat-icon>edit</mat-icon></button>
                  <button mat-icon-button type="button" (click)="deleting.set(c)" matTooltip="Șterge" aria-label="Șterge"><mat-icon>delete</mat-icon></button>
                </li>
              }
            </ul>
          </div>
        }
      </div>
    </mat-card>

    <mat-card>
      <div class="card-head"><h2><mat-icon>dataset</mat-icon>Backup și date demonstrative</h2></div>
      <p class="muted small">Exportați o copie de siguranță (JSON) înainte de a șterge datele sau pentru arhivă. Restaurarea și datele demo funcționează cât timp familia nu are tranzacții.</p>
      <div class="actions" style="margin-bottom: 12px;">
        <button mat-stroked-button type="button" (click)="exportBackup()" [disabled]="busy()"><mat-icon>download</mat-icon>Exportă backup JSON</button>
        <input #backupFile type="file" accept="application/json,.json" (change)="restoreBackup($event)" hidden />
        <button mat-stroked-button type="button" (click)="backupFile.click()" [disabled]="busy() || data.txDocs().length > 0"><mat-icon>restore</mat-icon>Restaurează backup JSON</button>
        <button mat-stroked-button type="button" (click)="loadDemo()" [disabled]="busy() || data.txDocs().length > 0"><mat-icon>play_circle</mat-icon>{{ busy() ? 'Se încarcă…' : 'Încarcă date demo' }}</button>
      </div>
      <p class="muted small">Ați terminat de încercat? Butonul de mai jos șterge tranzacțiile, bugetele, obiectivele, șabloanele recurente și membrii fără cont. Conturile, familia și categoriile rămân.</p>
      <button mat-stroked-button color="warn" type="button" (click)="clearing.set(true)" [disabled]="busy() || data.txDocs().length === 0"><mat-icon>delete_sweep</mat-icon>Șterge toate datele</button>
    </mat-card>

    <mat-card>
      <div class="card-head"><h2><mat-icon>restart_alt</mat-icon>Ajutor și pornire de la zero</h2></div>
      <p class="muted small">Turul ghidat vă arată din nou unde sunt funcțiile principale. Pornirea rapidă estimează bugetul lunar din câteva cifre (venituri și cheltuieli mari).</p>
      <div class="btn-row">
        <button mat-stroked-button type="button" (click)="tour.start()"><mat-icon>tour</mat-icon>Pornește turul ghidat</button>
        <button mat-stroked-button type="button" (click)="onboarding.start()"><mat-icon>bolt</mat-icon>Pornire rapidă (buget estimat)</button>
      </div>
      @if (auth.isAdmin()) {
        <p class="muted small">„Restart total” aduce familia la starea unui cont nou: se șterg toate tranzacțiile, bugetele, obiectivele, recurentele, regulile de import, membrii fără cont și conversația cu asistentul (pornește o conversație nouă), iar categoriile revin la cele implicite. Rămân doar conturile, familia și codul de invitație. Recomandăm întâi „Exportă backup JSON”.</p>
        <button mat-flat-button class="danger-btn" type="button" (click)="restarting.set(true); restartText = ''" [disabled]="busy()"><mat-icon>restart_alt</mat-icon>Restart total</button>
      }
    </mat-card>

    @if (form(); as f) {
      <app-modal [title]="f.id ? 'Modifică categoria' : 'Categorie nouă'" (closed)="form.set(null)">
        <form class="form" (ngSubmit)="saveCategory(f)">
          <div class="row-2 icon-name">
            <mat-form-field>
              <mat-label>Iconiță</mat-label>
              <!-- Iconițele vin din Angular Material (Material Symbols) -->
              <mat-select name="icon" [(ngModel)]="f.icon" panelWidth="260px" aria-label="Iconiță">
                <mat-select-trigger><mat-icon class="cat-icon">{{ f.icon }}</mat-icon></mat-select-trigger>
                @for (ic of iconChoices; track ic) {
                  <mat-option [value]="ic"><mat-icon class="cat-icon">{{ ic }}</mat-icon>{{ ic }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field>
              <mat-label>Nume</mat-label>
              <input matInput name="name" [(ngModel)]="f.name" required maxlength="40" cdkFocusInitial />
            </mat-form-field>
          </div>
          @if (!f.id) {
            <mat-form-field>
              <mat-label>Tip</mat-label>
              <mat-select name="type" [(ngModel)]="f.type">
                <mat-option value="cheltuiala">Cheltuială</mat-option>
                <mat-option value="venit">Venit</mat-option>
              </mat-select>
            </mat-form-field>
          }
          @if (f.type === 'cheltuiala') {
            <mat-form-field>
              <mat-label>Grup (pentru regula 50/30/20)</mat-label>
              <mat-select name="grp" [(ngModel)]="f.grp">
                <mat-option value="nevoi">Nevoi (esențiale)</mat-option>
                <mat-option value="dorinte">Dorințe</mat-option>
                <mat-option value="economii">Economii și investiții</mat-option>
              </mat-select>
            </mat-form-field>
          }
          <div class="form-actions">
            <button mat-button type="button" (click)="form.set(null)">Renunță</button>
            <button mat-flat-button type="submit"><mat-icon>check</mat-icon>Salvează</button>
          </div>
        </form>
      </app-modal>
    }
    @if (restarting()) {
      <!-- Confirmare mai strictă: utilizatorul scrie RESTART, ca să nu apese din greșeală -->
      <app-modal title="Restart total?" (closed)="restarting.set(false)">
        <p>Toate datele familiei se șterg definitiv și aplicația pornește ca la prima utilizare. Operația nu se poate anula.</p>
        <form class="form" (ngSubmit)="restartAll()">
        <mat-form-field>
          <mat-label>Scrieți RESTART pentru confirmare</mat-label>
          <input matInput name="restartText" [(ngModel)]="restartText" autocomplete="off" autocapitalize="characters" cdkFocusInitial />
        </mat-form-field>
        <div class="form-actions">
          <button mat-button type="button" (click)="restarting.set(false)">Renunță</button>
          <button mat-flat-button class="danger-btn" type="submit" [disabled]="restartText.trim().toUpperCase() !== 'RESTART' || busy()"><mat-icon>restart_alt</mat-icon>{{ busy() ? 'Se șterge…' : 'Restart total' }}</button>
        </div>
        </form>
      </app-modal>
    }
    @if (clearing()) {
      <app-confirm title="Ștergi toate datele familiei?" [message]="'Se șterg ' + data.txDocs().length + ' tranzacții, bugetele, obiectivele și membrii fără cont, pentru toată familia. Nu se poate anula.'" (confirm)="clearAll()" (cancel)="clearing.set(false)" />
    }
    @if (deleting(); as c) {
      <app-confirm title="Ștergi categoria?" [message]="c.name + ' va fi ștearsă (doar dacă nu are tranzacții).'" (confirm)="removeCategory(c)" (cancel)="deleting.set(null)" />
    }
  `,
})
export class SettingsPage {
  protected readonly auth = inject(AuthService);
  protected readonly data = inject(DataService);
  protected readonly theme = inject(ThemeService);
  private readonly toast = inject(ToastService);

  protected displayName = this.auth.user()?.name ?? '';
  protected householdName = this.auth.household()?.name ?? '';
  /** Conturile din familie (citite din colecția `users`). */
  protected readonly users = signal<{ id: string; name: string; email: string; role: string }[]>([]);
  /** Categoriile, fiecare cu numărul de tranzacții care o folosesc. */
  protected readonly categories = computed<Category[]>(() => {
    const counts = new Map<string, number>();
    for (const t of this.data.txDocs()) counts.set(t.category_id, (counts.get(t.category_id) ?? 0) + 1);
    return [...this.data.categories()].sort((a, b) => a.name.localeCompare(b.name, 'ro')).map((c) => ({ ...c, tx_count: counts.get(c.id) ?? 0 }));
  });
  protected readonly form = signal<CategoryForm | null>(null);
  protected readonly deleting = signal<Category | null>(null);
  protected readonly busy = signal(false);
  /** Lista de iconițe Material din care se alege la o categorie. */
  protected readonly iconChoices = ICON_CHOICES;
  /** Fereastra de confirmare pentru „Șterge toate datele” e deschisă? */
  protected readonly clearing = signal(false);
  /** Fereastra pentru „Restart total” e deschisă? */
  protected readonly restarting = signal(false);
  /** Textul scris în fereastra de confirmare (trebuie să fie RESTART). */
  protected restartText = '';
  protected readonly tour = inject(TourService);
  protected readonly onboarding = inject(OnboardingService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);

  /** Categoriile împărțite pe coloane: Venituri, Nevoi, Dorințe, Economii. */
  protected readonly columns = computed(() => {
    const cats = this.categories();
    return [
      { label: 'Venituri', items: cats.filter((c) => c.type === 'venit') },
      { label: GRP_LABEL['nevoi'], items: cats.filter((c) => c.type === 'cheltuiala' && c.grp === 'nevoi') },
      { label: GRP_LABEL['dorinte'], items: cats.filter((c) => c.type === 'cheltuiala' && (c.grp === 'dorinte' || !c.grp)) },
      { label: GRP_LABEL['economii'], items: cats.filter((c) => c.type === 'cheltuiala' && c.grp === 'economii') },
    ];
  });

  constructor() {
    // Ascultăm conturile familiei; regulile Firestore permit doar membrilor aceleiași familii să le vadă.
    effect((onCleanup) => {
      const hid = this.auth.user()?.household_id;
      if (!hid) return;
      const stop: Unsubscribe = onSnapshot(query(collection(db, 'users'), where('householdId', '==', hid)), (snap) =>
        this.users.set(snap.docs.map((d) => ({ id: d.id, name: d.data()['name'], email: d.data()['email'], role: d.data()['role'] }))),
      );
      onCleanup(stop); // oprim ascultarea când pleacăm de pe pagină
    });
    // Completăm câmpurile când se încarcă profilul și familia.
    effect(() => {
      const uName = this.auth.user()?.name;
      if (uName && !this.displayName) this.displayName = uName;
      const name = this.auth.household()?.name;
      if (name && !this.householdName) this.householdName = name;
    });
  }

  /** Salvează numele afișat al utilizatorului curent. */
  protected async saveProfile(): Promise<void> {
    try {
      await this.auth.updateDisplayName(this.displayName);
      this.toast.show('Numele profilului a fost actualizat');
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }

  /** Salvează numele familiei (doar administratorul). */
  protected async saveHousehold(): Promise<void> {
    try {
      await this.data.renameHousehold(this.householdName);
      this.toast.show('Numele familiei a fost salvat');
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }

  /** Copiază codul de invitație în clipboard. */
  protected async copyCode(): Promise<void> {
    const code = this.auth.household()?.invite_code ?? '';
    try {
      await navigator.clipboard.writeText(code);
      this.toast.show('Codul a fost copiat');
    } catch {
      this.toast.error('Nu am putut copia codul; scrieți-l manual: ' + code);
    }
  }

  /** Generează un cod nou de invitație (cel vechi nu mai merge). */
  protected async regenerate(): Promise<void> {
    try {
      await this.data.regenerateInvite();
      this.toast.show('Am generat un cod nou de invitație');
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }

  /** Deschide formularul: gol pentru categorie nouă, completat pentru editare. */
  protected openForm(c: Category | null): void {
    this.form.set(c ? { id: c.id, name: c.name, type: c.type, grp: c.grp ?? 'dorinte', icon: c.icon } : { id: null, name: '', type: 'cheltuiala', grp: 'dorinte', icon: 'label' });
  }

  /** Salvează categoria. */
  protected async saveCategory(f: CategoryForm): Promise<void> {
    try {
      await this.data.saveCategory(f.id, f);
      this.toast.show('Categoria a fost salvată');
      this.form.set(null);
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }

  /** Șterge categoria (doar dacă nu are tranzacții și nu e folosită de aplicație). */
  protected async removeCategory(c: Category): Promise<void> {
    try {
      await this.data.deleteCategory(c);
      this.toast.show('Categoria a fost ștearsă');
    } catch (err) {
      this.toast.error(errorMessage(err));
    } finally {
      this.deleting.set(null);
    }
  }

  /** Readaugă categoriile implicite care lipsesc. */
  protected async restoreDefaults(): Promise<void> {
    try {
      const n = await this.data.restoreDefaultCategories();
      this.toast.show(n ? `Am readăugat ${n} categorii` : 'Toate categoriile implicite există deja');
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }

  /** „Restart total”, după ce utilizatorul a scris RESTART. La final revede turul ghidat. */
  protected async restartAll(): Promise<void> {
    if (this.restartText.trim().toUpperCase() !== 'RESTART') return; // Enter fără cuvântul corect nu face nimic
    this.busy.set(true);
    try {
      await this.data.resetEverything();
      // „Conversație nouă” la asistent: îl încărcăm la cerere, ca pagina de Setări să nu descarce modulul AI.
      const { AssistantService } = await import('../core/assistant.service');
      await this.injector.get(AssistantService).clearHistory();
      this.restarting.set(false);
      this.toast.show('Familia a pornit de la zero');
      await this.router.navigateByUrl('/tablou');
      this.tour.start();
    } catch (err) {
      this.toast.error(errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  /** „Șterge toate datele”, după confirmare. */
  protected async clearAll(): Promise<void> {
    this.clearing.set(false);
    this.busy.set(true);
    try {
      const n = await this.data.clearAllData();
      this.toast.show(`Am șters datele familiei (${n} tranzacții)`);
    } catch (err) {
      this.toast.error(errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  protected categoryName(categoryId: string): string {
    const c = this.data.categories().find((x) => x.id === categoryId);
    return c ? c.name : 'Categorie ștearsă';
  }

  protected async removeRule(r: MerchantRule): Promise<void> {
    try {
      await this.data.deleteMerchantRule(r.id);
      this.toast.show('Regula a fost ștearsă');
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }

  /** Descarcă backup-ul complet al familiei în format JSON. */
  protected exportBackup(): void {
    try {
      const json = this.data.exportBackup();
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `pusculita-backup-${todayIso()}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      this.toast.show('Backup-ul JSON a fost descărcat');
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }

  /** Restaurează datele familiei dintr-un fișier backup JSON. */
  protected async restoreBackup(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.busy.set(true);
    try {
      const text = await file.text();
      const res = await this.data.importBackup(text);
      this.toast.show(`Restaurat: ${res.transactions} tranzacții, ${res.budgets} bugete, ${res.goals} obiective`);
    } catch (err) {
      this.toast.error(errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  /** Încarcă datele demonstrative (vezi logic/demo.ts). */
  protected async loadDemo(): Promise<void> {
    this.busy.set(true);
    try {
      const n = await this.data.loadDemo();
      this.toast.show(`Am adăugat ${n} tranzacții demonstrative`);
    } catch (err) {
      this.toast.error(errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }
}
