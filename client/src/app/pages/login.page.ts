/**
 * login.page.ts — pagina de autentificare și de creare a unui cont nou.
 *
 * Se poate intra cu contul Google (cel mai simplu) sau cu e-mail și parolă.
 * La prima vizită, contul nou poate crea o familie nouă (devii administrator) sau se poate alătura
 * unei familii existente cu codul de invitație primit de la un membru.
 */
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { errorMessage } from '../core/errors';
import { FIREBASE_READY, USING_EMULATORS } from '../core/firebase';

@Component({
  selector: 'app-login',
  imports: [
    FormsModule, MatCardModule, MatTabsModule, MatFormFieldModule, MatInputModule, MatButtonModule, MatButtonToggleModule, MatIconModule,
    MatProgressBarModule,
  ],
  template: `
    <div class="auth-page">
      <section class="auth-hero">
        <div class="brand big">
          <span class="brand-logo" aria-hidden="true"><mat-icon>savings</mat-icon></span>
          <strong>Pușculița</strong>
        </div>
        <h1>Bugetul familiei, pe înțelesul tuturor.</h1>
        <p>Veniturile și cheltuielile întregii familii într-un singur loc, bugete care te avertizează la timp, obiective de economisire și un asistent AI care îți spune concret unde se duc banii și ce poți îmbunătăți.</p>
        <ul class="hero-points">
          <li><mat-icon>family_restroom</mat-icon>Conturi pentru toți membrii familiei</li>
          <li><mat-icon>donut_large</mat-icon>Regula 50/30/20 aplicată automat</li>
          <li><mat-icon>auto_awesome</mat-icon>Sfaturi personalizate de la asistentul AI</li>
          <li><mat-icon>trending_up</mat-icon>Obiective și simulator de economii</li>
        </ul>
      </section>

      <mat-card class="auth-card">
        @if (!ready) {
          <p class="form-error setup-warning"><mat-icon>warning</mat-icon>Aplicația nu este conectată la Firebase. Completați fișierul <code>client/src/app/core/firebase.config.ts</code> (vezi README).</p>
        }
        @if (emulators) {
          <p class="muted small emulator-note"><mat-icon>science</mat-icon>Mod local: emulatoarele Firebase (datele nu sunt salvate în cloud).</p>
        }
        @if (busy()) {
          <mat-progress-bar mode="indeterminate" class="auth-progress" />
        }
        @if (googleStep()) {
          <!-- Prima vizită cu Google: utilizatorul alege familia -->
          <div class="form tab-body">
            <h2 class="google-title">Bun venit, {{ googleName() }}!</h2>
            <p class="muted">Mai e un pas: creați o familie nouă sau intrați în familia unui membru, cu codul de invitație primit de la el.</p>
            <mat-button-toggle-group class="full" [value]="joining()" (change)="joining.set($event.value)" aria-label="Familie nouă sau invitație">
              <mat-button-toggle [value]="false"><mat-icon>add_home</mat-icon> Familie nouă</mat-button-toggle>
              <mat-button-toggle [value]="true"><mat-icon>key</mat-icon> Am cod de invitație</mat-button-toggle>
            </mat-button-toggle-group>
            @if (joining()) {
              <mat-form-field>
                <mat-label>Codul de invitație primit</mat-label>
                <input matInput name="ginvite" [(ngModel)]="inviteCode" placeholder="ex. K7M2QX" autocapitalize="characters" />
              </mat-form-field>
            } @else {
              <mat-form-field>
                <mat-label>Numele familiei</mat-label>
                <input matInput name="ghousehold" [(ngModel)]="householdName" placeholder="ex. Familia Popescu" />
              </mat-form-field>
            }
            @if (error()) {
              <p class="form-error"><mat-icon>error</mat-icon>{{ error() }}</p>
            }
            <button mat-flat-button class="block" type="button" (click)="finishGoogle()" [disabled]="busy()"><mat-icon>check</mat-icon>{{ busy() ? 'Se creează…' : 'Continuă' }}</button>
            <button mat-button class="block" type="button" (click)="cancelGoogle()" [disabled]="busy()">Renunță</button>
          </div>
        } @else {
        <div class="google-area">
          <button mat-stroked-button type="button" class="block google-btn" (click)="google()" [disabled]="busy() || !ready">
            <svg class="google-logo" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>
            Continuă cu Google
          </button>
          <p class="or-line"><span>sau cu e-mail și parolă</span></p>
        </div>
        <mat-tab-group [selectedIndex]="mode() === 'login' ? 0 : 1" (selectedIndexChange)="mode.set($event === 0 ? 'login' : 'register'); error.set('')" mat-stretch-tabs dynamicHeight>
          <mat-tab label="Autentificare">
            <form class="form tab-body" (ngSubmit)="login()">
              <mat-form-field>
                <mat-label>E-mail</mat-label>
                <mat-icon matPrefix>mail</mat-icon>
                <input matInput name="email" type="email" [(ngModel)]="email" autocomplete="username" required />
              </mat-form-field>
              <mat-form-field>
                <mat-label>Parolă</mat-label>
                <mat-icon matPrefix>lock</mat-icon>
                <input matInput name="password" [type]="showPassword() ? 'text' : 'password'" [(ngModel)]="password" autocomplete="current-password" required />
                <button mat-icon-button matSuffix type="button" (click)="showPassword.set(!showPassword())" [attr.aria-label]="showPassword() ? 'Ascunde parola' : 'Arată parola'">
                  <mat-icon>{{ showPassword() ? 'visibility_off' : 'visibility' }}</mat-icon>
                </button>
              </mat-form-field>
              @if (error()) {
                <p class="form-error"><mat-icon>error</mat-icon>{{ error() }}</p>
              }
              @if (info()) {
                <p class="form-info"><mat-icon>mark_email_read</mat-icon>{{ info() }}</p>
              }
              <button mat-flat-button class="block" type="submit" [disabled]="busy()"><mat-icon>login</mat-icon>{{ busy() ? 'Se verifică…' : 'Intră în cont' }}</button>
              <button mat-button type="button" class="block" (click)="forgot()" [disabled]="busy()">Am uitat parola</button>
            </form>
            <div class="demo-box">
              <p><strong>Prima dată aici?</strong> Creați un cont în fila „Cont nou”. Apoi, din Tabloul de bord, butonul <strong>„Încarcă date demo”</strong> adaugă o familie exemplu cu 7 luni de tranzacții.</p>
              <button mat-stroked-button type="button" class="block" (click)="mode.set('register')" [disabled]="busy()"><mat-icon>person_add</mat-icon>Creează un cont</button>
            </div>
          </mat-tab>

          <mat-tab label="Cont nou">
            <form class="form tab-body" (ngSubmit)="register()">
              <mat-form-field>
                <mat-label>Nume și prenume</mat-label>
                <mat-icon matPrefix>person</mat-icon>
                <input matInput name="name" [(ngModel)]="name" required />
              </mat-form-field>
              <mat-form-field>
                <mat-label>E-mail</mat-label>
                <mat-icon matPrefix>mail</mat-icon>
                <input matInput name="email" type="email" [(ngModel)]="email" autocomplete="username" required />
              </mat-form-field>
              <mat-form-field>
                <mat-label>Parolă</mat-label>
                <mat-icon matPrefix>lock</mat-icon>
                <input matInput name="password" type="password" [(ngModel)]="password" autocomplete="new-password" required minlength="8" />
                <mat-hint>Minim 8 caractere</mat-hint>
              </mat-form-field>
              <mat-button-toggle-group class="full" name="joining" [value]="joining()" (change)="joining.set($event.value)" aria-label="Familie nouă sau invitație">
                <mat-button-toggle [value]="false"><mat-icon>add_home</mat-icon> Familie nouă</mat-button-toggle>
                <mat-button-toggle [value]="true"><mat-icon>key</mat-icon> Am cod de invitație</mat-button-toggle>
              </mat-button-toggle-group>
              @if (joining()) {
                <mat-form-field>
                  <mat-label>Codul de invitație primit</mat-label>
                  <input matInput name="invite" [(ngModel)]="inviteCode" placeholder="ex. K7M2QX" autocapitalize="characters" />
                </mat-form-field>
              } @else {
                <mat-form-field>
                  <mat-label>Numele familiei</mat-label>
                  <input matInput name="household" [(ngModel)]="householdName" placeholder="ex. Familia Popescu" />
                </mat-form-field>
              }
              @if (error()) {
                <p class="form-error"><mat-icon>error</mat-icon>{{ error() }}</p>
              }
              <button mat-flat-button class="block" type="submit" [disabled]="busy()"><mat-icon>person_add</mat-icon>{{ busy() ? 'Se creează…' : 'Creează contul' }}</button>
            </form>
          </mat-tab>
        </mat-tab-group>
        }
      </mat-card>
    </div>
  `,
})
export class LoginPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly mode = signal<'login' | 'register'>('login');
  protected readonly joining = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly showPassword = signal(false);
  protected readonly info = signal(''); // mesaj de confirmare (ex. e-mailul de resetare a fost trimis)
  protected readonly ready = FIREBASE_READY;
  protected readonly emulators = USING_EMULATORS;
  /** Prima vizită cu Google: arătăm pasul „Alege familia” în locul formularelor. */
  protected readonly googleStep = signal(false);
  protected readonly googleName = signal('');

  protected email = '';
  protected password = '';
  protected name = '';
  protected householdName = '';
  protected inviteCode = '';

  /** Butonul „Intră în cont”. */
  protected async login(): Promise<void> {
    await this.run(() => this.auth.login(this.email, this.password));
  }

  /** La deschiderea paginii: dacă ne-am întors de la Google (pe telefon), continuăm autentificarea. */
  async ngOnInit(): Promise<void> {
    this.busy.set(true);
    try {
      const result = await this.auth.checkGoogleRedirect();
      if (result) await this.handleGoogle(result);
    } catch (err) {
      this.error.set(errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  /** Ce facem după Google: intrăm în aplicație sau cerem alegerea familiei. */
  private async handleGoogle(result: 'gata' | 'familie' | 'redirect'): Promise<void> {
    if (result === 'gata') await this.router.navigateByUrl('/tablou');
    else if (result === 'familie') {
      this.googleName.set(this.auth.googleName());
      this.googleStep.set(true);
    }
    // 'redirect': pagina pleacă spre Google, nu mai facem nimic
  }

  /** Butonul „Continuă cu Google”. */
  protected async google(): Promise<void> {
    this.error.set('');
    this.info.set('');
    this.busy.set(true);
    try {
      await this.handleGoogle(await this.auth.loginWithGoogle());
    } catch (err) {
      this.error.set(errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  /** Pasul „Alege familia” după prima autentificare cu Google. */
  protected async finishGoogle(): Promise<void> {
    await this.run(() => this.auth.completeGoogleSignup(this.joining() ? { inviteCode: this.inviteCode } : { householdName: this.householdName }));
  }

  /** Renunță la pasul „Alege familia” și iese din contul Google. */
  protected async cancelGoogle(): Promise<void> {
    await this.auth.cancelGoogleSignup();
    this.googleStep.set(false);
    this.error.set('');
  }

  /** Trimite e-mailul de resetare a parolei la adresa scrisă în câmpul „E-mail”. */
  protected async forgot(): Promise<void> {
    this.error.set('');
    this.info.set('');
    try {
      await this.auth.resetPassword(this.email);
      this.info.set('Dacă adresa are un cont, veți primi un e-mail cu un link pentru o parolă nouă.');
    } catch (err) {
      this.error.set(errorMessage(err));
    }
  }

  /** Butonul „Creează contul”: familie nouă sau alăturare cu cod de invitație. */
  protected async register(): Promise<void> {
    await this.run(() =>
      this.auth.register({
        name: this.name,
        email: this.email,
        password: this.password,
        ...(this.joining() ? { inviteCode: this.inviteCode } : { householdName: this.householdName }),
      }),
    );
  }

  /** Rulează acțiunea cu indicator de încărcare; la succes mergem la Tabloul de bord. */
  private async run(action: () => Promise<void>): Promise<void> {
    this.error.set('');
    this.info.set('');
    this.busy.set(true);
    try {
      await action();
      await this.router.navigateByUrl('/tablou');
    } catch (err) {
      this.error.set(errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }
}
