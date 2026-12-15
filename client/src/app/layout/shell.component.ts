/**
 * shell.component.ts — „rama” aplicației după autentificare (Angular Material):
 *  - pe calculator: meniu lateral fix (mat-sidenav) + bara de sus (mat-toolbar);
 *  - pe telefon: meniul lateral devine sertar, iar jos apare o bară de navigare
 *    cu paginile folosite des și butonul mare „+” pentru o tranzacție nouă;
 *  - bara de sus are selectorul de lună și meniul contului;
 *  - un banner anunță când nu există internet (datele se sincronizează ulterior).
 */
import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatMenuModule } from '@angular/material/menu';
import { MatSidenavContent, MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SwUpdate, type VersionReadyEvent } from '@angular/service-worker';
import { MatSnackBar } from '@angular/material/snack-bar';
import { filter, map } from 'rxjs';
import { APP_VERSION, BUILT_AT } from '../core/version';
import { AuthService } from '../core/auth.service';
import { DataService } from '../core/data.service';
import { MonthService, ThemeService } from '../core/state.service';
import { OnboardingComponent } from '../shared/onboarding.component';
import { TourComponent, TourService } from '../shared/tour.component';
import { TransactionFormComponent } from '../shared/transaction-form.component';

interface NavItem {
  path: string;
  label: string;
  icon: string;
}

/** Evenimentul (nestandard) prin care Chrome/Android oferă instalarea aplicației. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
}

@Component({
  selector: 'app-shell',
  imports: [
    RouterOutlet, RouterLink, RouterLinkActive, TransactionFormComponent, TourComponent, OnboardingComponent,
    MatSidenavModule, MatToolbarModule, MatListModule, MatIconModule, MatButtonModule, MatMenuModule, MatTooltipModule, MatDividerModule,
  ],
  template: `
    <mat-sidenav-container class="layout">
      <mat-sidenav #drawer class="sidebar" [mode]="handset() ? 'over' : 'side'" [opened]="!handset()">
        <a class="brand" routerLink="/tablou" (click)="handset() && drawer.close()">
          <span class="brand-logo" aria-hidden="true"><mat-icon>savings</mat-icon></span>
          <span>
            <strong>Pușculița</strong>
            <small>{{ auth.household()?.name }}</small>
          </span>
        </a>
        <mat-nav-list class="nav">
          @for (item of nav; track item.path) {
            <a mat-list-item [routerLink]="item.path" [attr.data-tour]="'nav-' + item.path.slice(1)" routerLinkActive #rla="routerLinkActive" [activated]="rla.isActive" (click)="handset() && drawer.close()">
              <mat-icon matListItemIcon>{{ item.icon }}</mat-icon>
              <span matListItemTitle>{{ item.label }}</span>
            </a>
          }
        </mat-nav-list>
        <div class="sidebar-foot">
          <span class="muted small">Pușculița v{{ version }} · {{ builtAt }}</span>
        </div>
      </mat-sidenav>

      <mat-sidenav-content class="main">
        <mat-toolbar class="topbar">
          @if (handset()) {
            <button mat-icon-button type="button" (click)="drawer.toggle()" aria-label="Meniu" data-tour="menu"><mat-icon>menu</mat-icon></button>
          }
          <div class="month-picker" data-tour="month" role="group" aria-label="Luna selectată">
            <button mat-icon-button type="button" (click)="month.prev()" matTooltip="Luna anterioară" aria-label="Luna anterioară"><mat-icon>chevron_left</mat-icon></button>
            <span class="month-label"><mat-icon>calendar_month</mat-icon>{{ month.label() }}</span>
            <button mat-icon-button type="button" (click)="month.next()" [disabled]="month.isCurrent()" matTooltip="Luna următoare" aria-label="Luna următoare"><mat-icon>chevron_right</mat-icon></button>
            @if (!month.isCurrent()) {
              <button mat-button type="button" (click)="month.reset()">Luna curentă</button>
            }
          </div>
          <span class="spacer"></span>
          @if (!handset()) {
            <button mat-flat-button type="button" class="add-btn" data-tour="add" (click)="adding.set(true)" aria-label="Tranzacție nouă"><mat-icon>add</mat-icon><span class="btn-text">Tranzacție</span></button>
          }
          <button mat-icon-button type="button" data-tour="theme" (click)="theme.toggle()" [matTooltip]="theme.dark() ? 'Mod luminos' : 'Mod întunecat'" [attr.aria-label]="theme.dark() ? 'Mod luminos' : 'Mod întunecat'">
            <mat-icon>{{ theme.dark() ? 'light_mode' : 'dark_mode' }}</mat-icon>
          </button>
          <button mat-icon-button type="button" class="account-btn" data-tour="account" [matMenuTriggerFor]="account" [matTooltip]="auth.user()?.name ?? ''" aria-label="Contul meu">
            <span class="avatar">{{ initials() }}</span>
          </button>
          <mat-menu #account="matMenu" xPosition="before">
            <div class="menu-user">
              <strong>{{ auth.user()?.name }}</strong>
              <small>{{ auth.user()?.email }}</small>
              <small>{{ auth.isAdmin() ? 'Administrator familie' : 'Membru familie' }}</small>
            </div>
            <mat-divider />
            <a mat-menu-item routerLink="/setari"><mat-icon>settings</mat-icon>Setări</a>
            <button mat-menu-item type="button" (click)="tour.start()"><mat-icon>tour</mat-icon>Tur ghidat</button>
            @if (installEvent()) {
              <button mat-menu-item type="button" (click)="install()"><mat-icon>install_mobile</mat-icon>Instalează aplicația</button>
            }
            <button mat-menu-item type="button" (click)="auth.logout()"><mat-icon>logout</mat-icon>Ieșire din cont</button>
          </mat-menu>
        </mat-toolbar>
        @if (!online()) {
          <div class="offline-banner" role="status">
            <mat-icon>cloud_off</mat-icon>Fără internet. Puteți lucra în continuare; modificările se trimit automat când revine conexiunea.
          </div>
        }
        <main class="content" [class.with-bottom-nav]="handset()">
          <router-outlet />
        </main>
      </mat-sidenav-content>
    </mat-sidenav-container>

    @if (handset()) {
      <!-- Bara de jos, doar pe telefon: paginile folosite des + butonul „+” -->
      <nav class="bottom-nav" aria-label="Navigare rapidă">
        @for (item of bottomNav; track item.path) {
          <a [routerLink]="item.path" routerLinkActive="active" [attr.aria-label]="item.label" [attr.data-tour]="'bottom-' + item.path.slice(1)">
            <mat-icon>{{ item.icon }}</mat-icon><span>{{ item.short }}</span>
          </a>
          @if ($index === 1) {
            <button type="button" class="bottom-add" data-tour="add-mobile" (click)="adding.set(true)" aria-label="Tranzacție nouă"><mat-icon>add</mat-icon></button>
          }
        }
      </nav>
    }

    <!-- Turul ghidat (tutorialul): se afișează peste tot restul când e pornit -->
    <app-tour />
    <app-onboarding />

    @if (adding()) {
      <app-transaction-form (closed)="adding.set(false)" (saved)="adding.set(false)" />
    }
  `,
})
export class ShellComponent {
  protected readonly auth = inject(AuthService);
  protected readonly month = inject(MonthService);
  protected readonly theme = inject(ThemeService);
  protected readonly tour = inject(TourService);
  // Injectat aici ca să pornească ascultarea datelor familiei imediat după autentificare.
  private readonly data = inject(DataService);

  protected readonly adding = signal(false);
  /** Versiunea și momentul build-ului, afișate jos în meniul lateral (vezi scripts/stamp-version.mjs). */
  protected readonly version = APP_VERSION;
  protected readonly builtAt = BUILT_AT;
  /** Pe ecrane mici meniul lateral devine sertar (mod „over”). */
  protected readonly handset = toSignal(inject(BreakpointObserver).observe('(max-width: 899px)').pipe(map((r) => r.matches)), { initialValue: false });

  /** Există conexiune la internet? (evenimentele „online”/„offline” ale browserului) */
  protected readonly online = signal(navigator.onLine);
  /** Oferta de instalare primită de la browser (doar Chrome/Edge pe Android și desktop). */
  protected readonly installEvent = signal<InstallPromptEvent | null>(null);

  /** Paginile din meniul lateral. */
  protected readonly nav: NavItem[] = [
    { path: '/tablou', label: 'Tablou de bord', icon: 'dashboard' },
    { path: '/tranzactii', label: 'Tranzacții', icon: 'receipt_long' },
    { path: '/bugete', label: 'Bugete', icon: 'account_balance_wallet' },
    { path: '/familie', label: 'Familie', icon: 'family_restroom' },
    { path: '/obiective', label: 'Obiective și investiții', icon: 'savings' },
    { path: '/asistent', label: 'Asistent AI', icon: 'auto_awesome' },
    { path: '/rapoarte', label: 'Rapoarte', icon: 'analytics' },
    { path: '/setari', label: 'Setări', icon: 'settings' },
  ];

  /** Paginile din bara de jos (telefon); butonul „+” stă la mijloc. */
  protected readonly bottomNav = [
    { path: '/tablou', label: 'Tablou de bord', short: 'Acasă', icon: 'dashboard' },
    { path: '/tranzactii', label: 'Tranzacții', short: 'Tranzacții', icon: 'receipt_long' },
    { path: '/bugete', label: 'Bugete', short: 'Bugete', icon: 'account_balance_wallet' },
    { path: '/asistent', label: 'Asistent AI', short: 'Asistent', icon: 'auto_awesome' },
  ];

  private readonly scroller = viewChild(MatSidenavContent);

  constructor() {
    // Urmărim conexiunea și oferta de instalare; ascultătorii se scot când componenta dispare.
    const setOnline = () => this.online.set(navigator.onLine);
    const onInstall = (e: Event) => {
      e.preventDefault(); // nu lăsăm browserul să afișeze singur oferta; o punem în meniul contului
      this.installEvent.set(e as InstallPromptEvent);
    };
    window.addEventListener('online', setOnline);
    window.addEventListener('offline', setOnline);
    window.addEventListener('beforeinstallprompt', onInstall);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('online', setOnline);
      window.removeEventListener('offline', setOnline);
      window.removeEventListener('beforeinstallprompt', onInstall);
    });
    // Versiune nouă publicată: service worker-ul o descarcă în fundal, iar noi propunem reîncărcarea.
    const sw = inject(SwUpdate);
    if (sw.isEnabled) {
      const snack = inject(MatSnackBar);
      sw.versionUpdates.pipe(filter((e): e is VersionReadyEvent => e.type === 'VERSION_READY'), takeUntilDestroyed()).subscribe(() => {
        snack.open('Există o versiune nouă a aplicației.', 'Actualizează').onAction().subscribe(() => location.reload());
      });
      // Verificăm și când aplicația revine în prim-plan (pe telefon rămâne deschisă zile întregi).
      const check = () => document.visibilityState === 'visible' && sw.checkForUpdate().catch(() => undefined);
      document.addEventListener('visibilitychange', check);
      inject(DestroyRef).onDestroy(() => document.removeEventListener('visibilitychange', check));
    }
    // Prima intrare a utilizatorului: pornim turul ghidat (o singură dată).
    const uid = this.auth.user()?.id;
    if (uid) this.tour.startOnce(uid);
    // Conținutul se derulează în mat-sidenav-content, deci revenim sus la fiecare pagină nouă.
    inject(Router)
      .events.pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe(() => this.scroller()?.scrollTo({ top: 0 }));
  }

  /** Afișează fereastra browserului pentru instalarea aplicației pe ecranul principal. */
  protected async install(): Promise<void> {
    await this.installEvent()?.prompt();
    this.installEvent.set(null);
  }

  /** Inițialele utilizatorului, pentru avatar (ex. „Andrei Ionescu” → „AI”). */
  protected initials(): string {
    const name = this.auth.user()?.name ?? '';
    return name
      .split(' ')
      .map((p) => p[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();
  }
}
