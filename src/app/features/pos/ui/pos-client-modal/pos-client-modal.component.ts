import { Component, ChangeDetectionStrategy, input, output, signal, effect } from '@angular/core';
import { M3DialogComponent } from '../../../../shared/components/dialog/dialog.component';
import { M3TextFieldComponent } from '../../../../shared/components/text-field/text-field.component';
import { M3ButtonComponent } from '../../../../shared/components/button/button.component';

export interface QuickClientPayload {
  name: string;
  phone: string;
}

@Component({
  selector: 'app-pos-client-modal',
  standalone: true,
  imports: [M3DialogComponent, M3TextFieldComponent, M3ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <m3-dialog
      variant="expressive"
      size="sm"
      tone="secondary"
      icon="person_add"
      headline="Cliente nuevo"
      subtitle="Registro rápido en caja"
      [open]="isOpen()"
      (closed)="closed.emit()"
    >
      <div class="space-y-4">
        @if (errorMessage()) {
          <div
            role="alert"
            class="px-3.5 py-2.5 rounded-m3-md bg-error-box text-on-error-box text-xs font-medium flex items-center gap-2"
          >
            <span class="material-symbols-rounded text-base shrink-0" aria-hidden="true">error</span>
            <span>{{ errorMessage() }}</span>
          </div>
        }

        <m3-text-field
          variant="outlined"
          label="Nombre completo"
          placeholder="Ej. Juan Pérez"
          icon="person"
          [required]="true"
          autocomplete="name"
          [(value)]="name"
        />

        <m3-text-field
          variant="outlined"
          label="Celular o teléfono"
          placeholder="Ej. 988123456"
          type="tel"
          inputMode="tel"
          icon="call"
          [required]="true"
          autocomplete="tel"
          [(value)]="phone"
        />
      </div>

      <div dialog-actions class="flex items-center gap-2">
        <m3-button variant="text" size="sm" (action)="closed.emit()">Cancelar</m3-button>
        <m3-button variant="filled" size="sm" icon="check" (action)="submit()">
          Guardar cliente
        </m3-button>
      </div>
    </m3-dialog>
  `,
})
export class PosClientModalComponent {
  readonly isOpen = input.required<boolean>();
  readonly initialName = input<string>('');
  readonly errorMessage = input<string>('');

  readonly saved = output<QuickClientPayload>();
  readonly closed = output<void>();

  readonly name = signal('');
  readonly phone = signal('');

  constructor() {
    effect(() => {
      if (this.isOpen()) {
        this.name.set(this.initialName());
        this.phone.set('');
      }
    });
  }

  submit(): void {
    this.saved.emit({
      name: this.name().trim(),
      phone: this.phone().trim(),
    });
  }
}
