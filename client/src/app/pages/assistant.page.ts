/**
 * assistant.page.ts — pagina Asistent AI: conversația cu „Pușculița AI” și, alături,
 * analiza automată a lunii (sfaturile calculate în logic/finance.ts).
 * Răspunsurile vin de la Gemini (Firebase AI Logic) sau, ca rezervă, de la motorul local.
 * Când Gemini propune o acțiune (tranzacție, buget, contribuție), sub răspuns apare un card cu
 * „Confirm” / „Renunț”; doar „Confirm” salvează ceva.
 */
import { Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatTooltipModule } from '@angular/material/tooltip';
import { AssistantService } from '../core/assistant.service';
import { DataService } from '../core/data.service';
import { errorMessage } from '../core/errors';
import { FORMAT_PIPES } from '../core/format';
import type { ChatMessage } from '../core/models';
import type { ActionProposal } from '../logic/ai-tools';
import { MonthService, ToastService } from '../core/state.service';
import { computeInsights } from '../logic/finance';
import { InsightsComponent } from '../shared/widgets';

/** Un card de propunere și starea lui pe ecran. */
interface ProposalView {
  p: ActionProposal;
  state: 'asteptare' | 'salvare' | 'salvat' | 'anulat' | 'eroare';
  error?: string;
}

@Component({
  selector: 'app-assistant',
  imports: [
    FormsModule, InsightsComponent, MatCardModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatChipsModule,
    MatTooltipModule, ...FORMAT_PIPES,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>Asistent AI</h1>
        <p class="muted">Întreabă orice despre bugetul familiei. Asistentul caută în datele voastre și poate propune tranzacții, bugete sau contribuții, pe care le confirmați voi.</p>
      </div>
      <div class="actions">
        <mat-chip-set aria-label="Modul asistentului">
          <mat-chip [class.chip-ai]="mode === 'gemini'" [matTooltip]="mode === 'gemini' ? 'Răspunsurile vin de la modelul Gemini (Google), prin Firebase AI Logic; fără internet răspunde motorul local' : 'Analiză pe reguli, fără internet (emulatoarele locale nu au acces la Gemini)'">
            <mat-icon matChipAvatar>{{ mode === 'gemini' ? 'auto_awesome' : 'memory' }}</mat-icon>
            {{ mode === 'gemini' ? 'Gemini (' + model + ')' : 'Motor local de analiză' }}
          </mat-chip>
        </mat-chip-set>
        <button mat-stroked-button type="button" (click)="clear()" [disabled]="messages().length === 0"><mat-icon>restart_alt</mat-icon>Conversație nouă</button>
      </div>
    </div>

    <div class="assistant-layout">
      <mat-card class="chat">
        <div class="chat-log" #log>
          @if (messages().length === 0) {
            <div class="chat-empty">
              <span class="chat-hero"><mat-icon>auto_awesome</mat-icon></span>
              <p>Bună! Sunt <strong>Pușculița AI</strong>. Analizez veniturile și cheltuielile familiei și vă spun concret unde puteți economisi.</p>
              <p class="muted small">Alegeți o întrebare de mai jos sau scrieți-o pe a voastră.</p>
            </div>
          }
          @for (m of messages(); track $index) {
            <div class="msg" [class.user]="m.role === 'user'">
              @if (m.role === 'assistant') {
                <span class="msg-avatar" aria-hidden="true"><mat-icon>savings</mat-icon></span>
                <div class="msg-body">
                  <div class="bubble" [innerHTML]="m.content | markdown"></div>
                  @for (v of proposalsFor(m); track v.p.id) {
                    <div class="proposal-card" [class.done]="v.state === 'salvat' || v.state === 'anulat'">
                      <div class="proposal-head">
                        <mat-icon>{{ proposalIcon[v.p.kind] }}</mat-icon>
                        <strong>{{ v.p.title }}</strong>
                      </div>
                      <p class="proposal-text">{{ v.p.summary }}</p>
                      @switch (v.state) {
                        @case ('salvat') {
                          <p class="proposal-state ok"><mat-icon>check_circle</mat-icon>Salvat</p>
                        }
                        @case ('anulat') {
                          <p class="proposal-state muted"><mat-icon>block</mat-icon>Anulat</p>
                        }
                        @default {
                          @if (v.state === 'eroare') {
                            <p class="proposal-state error"><mat-icon>error</mat-icon>{{ v.error }}</p>
                          }
                          <div class="proposal-actions">
                            <button mat-button type="button" (click)="dismiss(v)" [disabled]="v.state === 'salvare'">Renunț</button>
                            <button mat-flat-button type="button" (click)="confirm(v)" [disabled]="v.state === 'salvare'"><mat-icon>check</mat-icon>Confirm</button>
                          </div>
                        }
                      }
                    </div>
                  }
                </div>
              } @else {
                <div class="bubble">{{ m.content }}</div>
              }
            </div>
          }
          @if (thinking()) {
            <div class="msg"><span class="msg-avatar"><mat-icon>savings</mat-icon></span><div class="bubble typing"><i></i><i></i><i></i></div></div>
          }
        </div>
        <div class="suggestions">
          @for (s of suggestions; track s) {
            <button mat-stroked-button type="button" class="suggest" (click)="send(s)" [disabled]="thinking()">{{ s }}</button>
          }
        </div>
        <form class="chat-input" (ngSubmit)="send(text)">
          <mat-form-field class="grow">
            <mat-label>Întrebarea ta</mat-label>
            <input matInput name="text" [(ngModel)]="text" placeholder="ex. Ce cheltuieli am putea reduce luna viitoare?" maxlength="1000" autocomplete="off" />
          </mat-form-field>
          <button mat-fab extended type="submit" [disabled]="!text.trim() || thinking()" class="send-btn"><mat-icon>send</mat-icon>Trimite</button>
        </form>
        <p class="muted small disclaimer"><mat-icon class="inline">info</mat-icon> Sfaturile au scop educativ și nu înlocuiesc un consultant financiar autorizat.</p>
      </mat-card>

      <mat-card class="insights-card">
        <div class="card-head"><h2><mat-icon>insights</mat-icon>Analiză automată · {{ month.label() }}</h2></div>
        <app-insights [insights]="insights()" />
      </mat-card>
    </div>
  `,
})
export class AssistantPage {
  protected readonly month = inject(MonthService);
  private readonly data = inject(DataService);
  private readonly assistant = inject(AssistantService);
  private readonly toast = inject(ToastService);
  private readonly log = viewChild<ElementRef<HTMLDivElement>>('log');

  /** Mesajele trimise acum, afișate imediat, până apar în istoricul salvat. */
  private readonly pending = signal<ChatMessage[]>([]);
  /** Conversația afișată: istoricul din Firestore + mesajele în curs. */
  protected readonly messages = computed(() => [...this.assistant.history(), ...this.pending()]);
  /** Sfaturile automate pentru luna selectată. */
  protected readonly insights = computed(() => computeInsights(this.data.finData(), this.month.month()));
  protected readonly thinking = signal(false);
  protected readonly mode = this.assistant.mode.mode;
  protected readonly model = this.assistant.mode.model;
  protected text = '';

  /** Propunerile asistentului, după created_at-ul mesajului la care au apărut (doar în sesiunea curentă). */
  private readonly proposals = signal<Map<number, ProposalView[]>>(new Map());
  /** Iconița cardului, după tipul propunerii. */
  protected readonly proposalIcon: Record<ActionProposal['kind'], string> = {
    tranzactie: 'receipt_long',
    buget: 'account_balance_wallet',
    contributie: 'savings',
  };

  /** Întrebările-exemplu afișate ca butoane. */
  protected readonly suggestions = [
    'Unde cheltuim prea mult?',
    'Ce am putea reduce?',
    'Cât ar trebui să economisim lunar?',
    'Cum ne facem un fond de urgență?',
    'Merită să investim? De unde începem?',
    'Cât costă abonamentele noastre?',
    'Cum stăm cu obiectivele?',
    'Rezumatul lunii',
  ];

  constructor() {
    this.assistant.watchHistory(); // pornește citirea istoricului din Firestore
    // Derulează la ultimul mesaj ori de câte ori apare unul nou.
    effect(() => {
      this.messages();
      this.thinking();
      const el = this.log()?.nativeElement;
      if (el) setTimeout(() => (el.scrollTop = el.scrollHeight));
    });
  }

  /** Trimite întrebarea și afișează răspunsul. */
  protected async send(text: string): Promise<void> {
    const message = text.trim();
    if (!message || this.thinking()) return;
    this.text = '';
    this.pending.set([{ role: 'user', content: message }]);
    this.thinking.set(true);
    try {
      const r = await this.assistant.ask(message, this.month.month());
      if (r.notice) this.toast.show(r.notice);
      if (r.proposals.length > 0) {
        const map = new Map(this.proposals());
        map.set(r.createdAt, r.proposals.map((p) => ({ p, state: 'asteptare' as const })));
        this.proposals.set(map);
      }
    } catch (err) {
      this.toast.error(errorMessage(err));
    } finally {
      this.pending.set([]); // acum mesajele sunt în istoricul salvat
      this.thinking.set(false);
    }
  }

  /** Cardurile de propunere afișate sub un mesaj al asistentului. */
  protected proposalsFor(m: ChatMessage): ProposalView[] {
    return m.created_at === undefined ? [] : (this.proposals().get(m.created_at) ?? []);
  }

  /** Schimbă starea unui card (creăm o hartă nouă, ca Angular să redeseneze). */
  private setState(v: ProposalView, state: ProposalView['state'], error?: string): void {
    v.state = state;
    v.error = error;
    this.proposals.set(new Map(this.proposals()));
  }

  /** „Confirm”: abia acum se salvează acțiunea propusă. */
  protected async confirm(v: ProposalView): Promise<void> {
    if (v.state === 'salvare' || v.state === 'salvat') return; // al doilea clic nu mai salvează o dată
    this.setState(v, 'salvare');
    try {
      await this.assistant.confirm(v.p);
      this.setState(v, 'salvat');
      this.toast.show('Salvat.');
    } catch (err) {
      this.setState(v, 'eroare', errorMessage(err));
    }
  }

  /** „Renunț”: nu se salvează nimic. */
  protected dismiss(v: ProposalView): void {
    if (v.state !== 'salvare') this.setState(v, 'anulat');
  }

  /** „Conversație nouă”: șterge istoricul. */
  protected async clear(): Promise<void> {
    this.proposals.set(new Map());
    try {
      await this.assistant.clearHistory();
    } catch (err) {
      this.toast.error(errorMessage(err));
    }
  }
}
