/**
 * modal.component.ts — ferestrele de dialog ale aplicației.
 *
 *  - ModalComponent (<app-modal>): o fereastră peste pagină, cu titlu și buton de închidere;
 *  - ConfirmComponent (<app-confirm>): fereastra „Ești sigur?” dinaintea unei ștergeri.
 */
import { Component, OnDestroy, TemplateRef, afterNextRender, inject, input, output, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';

/**
 * Fereastră modală bazată pe MatDialog (Angular Material).
 * Paginile o folosesc declarativ: `@if (x()) { <app-modal (closed)="x.set(false)">…</app-modal> }`.
 * La apariție deschide un dialog Material cu conținutul primit; Escape, clic pe fundal sau „X” emit `closed`.
 */
@Component({
  selector: 'app-modal',
  imports: [MatDialogModule, MatButtonModule, MatIconModule],
  template: `
    <ng-template #tpl>
      <div class="dialog-head">
        <h2 mat-dialog-title>{{ title() }}</h2>
        <button mat-icon-button type="button" (click)="closed.emit()" aria-label="Închide"><mat-icon>close</mat-icon></button>
      </div>
      <mat-dialog-content>
        <ng-content />
      </mat-dialog-content>
    </ng-template>
  `,
})
export class ModalComponent implements OnDestroy {
  readonly title = input('');
  readonly width = input(520);
  // output() = un „eveniment” trimis paginii-părinte: (closed)="..." rulează când se închide fereastra.
  readonly closed = output<void>();

  private readonly tpl = viewChild.required<TemplateRef<unknown>>('tpl');
  private readonly dialog = inject(MatDialog);
  private ref?: MatDialogRef<unknown>;
  private destroyed = false;

  constructor() {
    // Deschidem dialogul după ce componenta a apărut pe ecran (afterNextRender).
    afterNextRender(() => {
      if (this.destroyed) return;
      this.ref = this.dialog.open(this.tpl(), {
        width: `${this.width()}px`,
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
        ariaLabel: this.title(),
      });
      this.ref.afterClosed().subscribe(() => {
        if (!this.destroyed) this.closed.emit();
      });
    });
  }

  /** Dacă pagina ascunde componenta, închidem și dialogul. */
  ngOnDestroy(): void {
    this.destroyed = true;
    this.ref?.close();
  }
}

/** Confirmare pentru acțiuni ireversibile (ștergere). */
@Component({
  selector: 'app-confirm',
  imports: [ModalComponent, MatButtonModule, MatIconModule],
  template: `
    <app-modal [title]="title()" [width]="440" (closed)="cancel.emit()">
      <p class="muted">{{ message() }}</p>
      <div class="form-actions">
        <button mat-button type="button" (click)="cancel.emit()">Renunță</button>
        <button mat-flat-button class="danger" type="button" (click)="confirm.emit()" cdkFocusInitial>
          <mat-icon>delete</mat-icon>{{ confirmLabel() }}
        </button>
      </div>
    </app-modal>
  `,
})
export class ConfirmComponent {
  readonly title = input('Ești sigur?');
  readonly message = input('');
  readonly confirmLabel = input('Șterge');
  readonly confirm = output<void>();
  readonly cancel = output<void>();
}
