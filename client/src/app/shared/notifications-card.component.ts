/**
 * notifications-card.component.ts — cardul „Notificări” din Setări.
 *
 * Pornește sau oprește notificările pe dispozitivul curent, alege tipurile dorite
 * (alerte de buget, plățile recurente, rezumatul lunii) și trimite o notificare de test.
 * Dacă dispozitivul nu poate primi notificări, explică de ce și ce e de făcut.
 */
import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule, type MatSlideToggleChange } from '@angular/material/slide-toggle';
import { errorMessage } from '../core/errors';
import { NOTIFY_KINDS, NotificationsService, type NotifyKind } from '../core/notifications.service';
import { ToastService } from '../core/state.service';

@Component({
  selector: 'app-notifications-card',
  imports: [MatCardModule, MatButtonModule, MatIconModule, MatSlideToggleModule],
  template: `
    <mat-card>
      <div class="card-head"><h2><mat-icon>notifications</mat-icon>Notificări</h2></div>
      @switch (n.blocker()) {
        @case ('emulator') {
          <p class="muted small">Pe emulatoarele locale nu există Cloud Messaging. Notificările merg pe aplicația publicată.</p>
        }
        @case ('config') {
          <p class="muted small">Notificările nu sunt încă configurate: lipsește cheia „Web Push” în <code>firebase.config.ts</code>.</p>
        }
        @case ('iphone') {
          <p class="muted small">Pe iPhone, notificările merg doar după ce adăugați aplicația pe ecranul principal: în Safari, Partajează → „Adaugă pe ecranul principal”. Apoi deschideți-o de acolo.</p>
        }
        @case ('browser') {
          <p class="muted small">Acest browser nu suportă notificările web. Încercați Chrome, Edge, Firefox sau Safari.</p>
        }
        @case ('denied') {
          <p class="muted small">Notificările sunt blocate pentru acest site. Le puteți permite din setările browserului (iconița de lângă adresă), apoi reîncărcați pagina.</p>
        }
        @default {
          <div class="theme-row">
            <span><mat-icon class="inline">{{ n.enabled() ? 'notifications_active' : 'notifications_off' }}</mat-icon> Pe acest dispozitiv</span>
            <mat-slide-toggle [checked]="n.enabled()" [disabled]="busy()" (change)="toggleDevice($event)" aria-label="Notificări pe acest dispozitiv" />
          </div>
          @if (n.enabled()) {
            <button mat-stroked-button type="button" [disabled]="busy()" (click)="test()"><mat-icon>send</mat-icon>Trimite o notificare de test</button>
          } @else {
            <p class="muted small">Le porniți separat pe fiecare telefon sau calculator.</p>
          }
        }
      }
      <h3 class="sub">Ce primiți</h3>
      @for (k of kinds; track k.key) {
        <div class="theme-row">
          <span>{{ k.label }}<br /><span class="muted small">{{ k.hint }}</span></span>
          <mat-slide-toggle [checked]="n.prefs()[k.key]" (change)="setPref(k.key, $event.checked)" [attr.aria-label]="k.label" />
        </div>
      }
    </mat-card>
  `,
})
export class NotificationsCardComponent implements OnInit, OnDestroy {
  protected readonly n = inject(NotificationsService);
  private readonly toast = inject(ToastService);
  protected readonly kinds = NOTIFY_KINDS;
  protected readonly busy = signal(false);

  ngOnInit(): void {
    void this.n.init();
  }

  ngOnDestroy(): void {
    this.n.dispose();
  }

  /** Comutatorul „Pe acest dispozitiv”. */
  protected async toggleDevice(ev: MatSlideToggleChange): Promise<void> {
    const on = ev.checked;
    this.busy.set(true);
    try {
      if (on) {
        await this.n.enable();
        this.toast.show('Notificările sunt pornite pe acest dispozitiv');
      } else {
        await this.n.disable();
        this.toast.show('Notificările sunt oprite pe acest dispozitiv');
      }
    } catch (err) {
      this.toast.error(errorMessage(err));
    } finally {
      // Dacă pornirea a eșuat, comutatorul revine la starea reală (altfel ar rămâne „pornit” degeaba).
      ev.source.checked = this.n.enabled();
      this.busy.set(false);
    }
  }

  /** Butonul „Trimite o notificare de test”. */
  protected async test(): Promise<void> {
    this.busy.set(true);
    try {
      // Mesajul apare înainte de trimitere: serverul așteaptă 5 secunde, cât să ieși din aplicație.
      // Întâi una locală (fără server), apoi cea de la server: așa vedem unde e o eventuală problemă.
      await this.n.showLocalTest();
      this.toast.show('Notificarea de la server vine în 5 secunde. Ieșiți acum din aplicație sau blocați ecranul.');
      await this.n.sendTest();
    } catch (err) {
      this.toast.error(errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  /** Pornește sau oprește un tip de notificare (pentru toate dispozitivele mele). */
  protected async setPref(kind: NotifyKind, on: boolean): Promise<void> {
    try {
      await this.n.setPref(kind, on);
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }
}
