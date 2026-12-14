/**
 * tour.component.ts — turul ghidat al aplicației (tutorialul de la prima intrare).
 *
 * Cum funcționează:
 *  - fiecare pas are un „țintă” (un element marcat în pagină cu atributul `data-tour="..."`);
 *  - restul ecranului se întunecă, iar ținta rămâne luminată (un „spot”);
 *  - lângă țintă apare un card cu explicația și o săgeată care arată spre ea;
 *  - pe telefon unele elemente sunt în altă parte (ex. bara de jos), așa că un pas poate avea
 *    mai multe ținte: se alege prima care e vizibilă pe ecran.
 *
 * Turul pornește singur o singură dată pentru fiecare utilizator (ținem minte în localStorage)
 * și poate fi reluat oricând din meniul contului sau din Setări.
 */
import { Component, HostListener, Injectable, computed, effect, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { OnboardingService } from './onboarding.component';

/** Un pas al turului. */
interface TourStep {
  /** Valorile atributului data-tour căutate, în ordine (prima vizibilă câștigă). Gol = card în mijlocul ecranului. */
  targets: string[];
  icon: string;
  title: string;
  text: string;
}

/** Pașii turului: principalele funcții ale aplicației. */
const STEPS: TourStep[] = [
  { targets: [], icon: 'savings', title: 'Bun venit în Pușculița!', text: 'Vă arăt în câțiva pași unde găsiți funcțiile principale. Puteți sări peste tur oricând și îl puteți relua din meniul contului.' },
  { targets: ['month'], icon: 'calendar_month', title: 'Luna analizată', text: 'Toate paginile arată datele lunii alese aici. Cu săgețile treceți la lunile anterioare.' },
  { targets: ['add', 'add-mobile'], icon: 'add_circle', title: 'Adăugați o tranzacție', text: 'Un venit sau o cheltuială, în câteva secunde: sumă, categorie, membru și dată.' },
  { targets: ['nav-tranzactii', 'bottom-tranzactii'], icon: 'receipt_long', title: 'Tranzacții', text: 'Lista completă, cu filtre și căutare. Tot aici importați extrasul băncii (CSV) și setați tranzacțiile recurente (salariu, chirie, abonamente).' },
  { targets: ['nav-bugete', 'bottom-bugete'], icon: 'account_balance_wallet', title: 'Bugete', text: 'O limită lunară pe fiecare categorie. Aplicația vă avertizează de la 85% și estimează unde ajungeți la final de lună.' },
  { targets: ['nav-obiective', 'menu'], icon: 'flag', title: 'Obiective și investiții', text: 'Strângeți bani pentru o vacanță sau un fond de urgență și vedeți, în simulator, efectul dobânzii compuse.' },
  { targets: ['nav-asistent', 'bottom-asistent'], icon: 'auto_awesome', title: 'Asistentul AI', text: 'Întrebați „Unde cheltuim prea mult?” și primiți un răspuns cu sume calculate din datele familiei.' },
  { targets: ['theme'], icon: 'dark_mode', title: 'Mod întunecat', text: 'Comutați între tema luminoasă și cea întunecată.' },
  { targets: ['account'], icon: 'person', title: 'Contul și setările', text: 'De aici ajungeți la Setări: codul de invitație pentru familie, categorii, backup, ștergerea datelor și reluarea acestui tur.' },
];

/** Starea turului, accesibilă din toată aplicația (ex. butonul „Tur ghidat”). */
@Injectable({ providedIn: 'root' })
export class TourService {
  /** Indexul pasului afișat, sau null când turul e închis. */
  readonly step = signal<number | null>(null);

  /** Pornește turul de la primul pas. */
  start(): void {
    this.step.set(0);
  }

  /** Pornește turul doar dacă utilizatorul nu l-a văzut încă. */
  startOnce(uid: string): void {
    if (localStorage.getItem(this.key(uid))) return;
    localStorage.setItem(this.key(uid), '1');
    setTimeout(() => this.start(), 900); // lăsăm pagina să se încarce
  }

  /** Uită că turul a fost văzut (după „Restart total”, utilizatorul îl revede). */
  forget(uid: string): void {
    localStorage.removeItem(this.key(uid));
  }

  private key(uid: string): string {
    return `pusculita_tour_${uid}`;
  }
}

@Component({
  selector: 'app-tour',
  imports: [MatButtonModule, MatIconModule],
  template: `
    @if (current(); as s) {
      <div class="tour-layer" role="dialog" aria-modal="true" [attr.aria-label]="s.title">
        <!-- „Spotul”: un dreptunghi transparent cu o umbră uriașă care întunecă restul ecranului -->
        @if (rect(); as r) {
          <div class="tour-spot" [style.top.px]="r.top - 6" [style.left.px]="r.left - 6" [style.width.px]="r.width + 12" [style.height.px]="r.height + 12"></div>
        } @else {
          <div class="tour-dim"></div>
        }
        <div class="tour-card" [class.centered]="!rect()" [class.above]="placement() === 'above'" [style.top.px]="placement() === 'above' ? null : cardTop()" [style.bottom.px]="placement() === 'above' ? cardBottom() : null" [style.left.px]="cardLeft()">
          @if (rect()) {
            <!-- Săgeata care arată spre element -->
            <span class="tour-arrow" [style.left.px]="arrowLeft()"></span>
          }
          <div class="tour-head">
            <span class="tour-icon"><mat-icon>{{ s.icon }}</mat-icon></span>
            <strong>{{ s.title }}</strong>
          </div>
          <p>{{ s.text }}</p>
          <div class="tour-foot">
            <span class="muted small">{{ index() + 1 }} / {{ total }}</span>
            <span class="spacer"></span>
            <button mat-button type="button" (click)="close()">Sari peste</button>
            @if (index() > 0) {
              <button mat-button type="button" (click)="go(-1)">Înapoi</button>
            }
            <button mat-flat-button type="button" (click)="index() === total - 1 ? close() : go(1)">
              {{ index() === total - 1 ? 'Gata' : 'Mai departe' }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class TourComponent {
  protected readonly total = STEPS.length;
  /** Lățimea cardului (px); pe telefon se micșorează după ecran. */
  private readonly cardWidth = () => Math.min(340, window.innerWidth - 24);

  protected readonly index = computed(() => this.tour.step() ?? 0);
  protected readonly current = computed(() => (this.tour.step() === null ? null : STEPS[this.tour.step()!]));
  /** Poziția elementului evidențiat pe ecran (null = pas fără țintă). */
  protected readonly rect = signal<DOMRect | null>(null);
  /** Cardul stă sub element, sau deasupra dacă jos nu are loc (ex. bara de jos pe telefon). */
  protected readonly placement = computed(() => {
    const r = this.rect();
    return r && r.bottom + 220 > window.innerHeight ? 'above' : 'below';
  });

  private readonly onboarding = inject(OnboardingService);

  constructor(private readonly tour: TourService) {
    // La fiecare pas nou căutăm ținta și o măsurăm.
    effect(() => {
      if (this.tour.step() !== null) setTimeout(() => this.measure(), 0);
    });
  }

  /** Coordonata de sus a cardului (când stă sub element sau în mijloc). */
  protected cardTop(): number {
    const r = this.rect();
    return r ? r.bottom + 18 : Math.max(24, window.innerHeight / 2 - 120);
  }

  /** Distanța de la marginea de jos a ecranului (când cardul stă deasupra elementului). */
  protected cardBottom(): number {
    return window.innerHeight - this.rect()!.top + 18;
  }

  /** Coordonata din stânga a cardului: centrat pe element, dar fără să iasă din ecran. */
  protected cardLeft(): number {
    const w = this.cardWidth();
    const r = this.rect();
    const center = r ? r.left + r.width / 2 : window.innerWidth / 2;
    return Math.min(Math.max(12, center - w / 2), window.innerWidth - w - 12);
  }

  /** Unde stă săgeata în interiorul cardului, ca să arate exact spre mijlocul elementului. */
  protected arrowLeft(): number {
    const r = this.rect()!;
    return Math.min(Math.max(16, r.left + r.width / 2 - this.cardLeft() - 9), this.cardWidth() - 34);
  }

  protected go(delta: number): void {
    this.tour.step.set(this.index() + delta);
  }

  protected close(): void {
    this.tour.step.set(null);
    // Familie fără date: după tur oferim „Hai să pornim în 2 minute” (shared/onboarding.component.ts).
    this.onboarding.offerAfterTour();
  }

  /** Esc închide turul; săgețile stânga/dreapta schimbă pasul. */
  @HostListener('document:keydown', ['$event'])
  protected onKey(e: KeyboardEvent): void {
    if (this.tour.step() === null) return;
    if (e.key === 'Escape') this.close();
    if (e.key === 'ArrowRight' && this.index() < this.total - 1) this.go(1);
    if (e.key === 'ArrowLeft' && this.index() > 0) this.go(-1);
  }

  /** La redimensionare sau rotirea telefonului recalculăm poziția. */
  @HostListener('window:resize')
  protected measure(): void {
    const s = this.current();
    if (!s) return;
    for (const name of s.targets) {
      const el = document.querySelector<HTMLElement>(`[data-tour="${name}"]`);
      const r = el?.getBoundingClientRect();
      // Vizibil = are dimensiuni și e în interiorul ecranului (meniul lateral închis pe telefon nu contează).
      if (r && r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= window.innerWidth + 1) {
        this.rect.set(r);
        return;
      }
    }
    this.rect.set(null); // nicio țintă vizibilă: cardul apare în mijloc
  }
}
