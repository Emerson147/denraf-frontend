import { Component, ChangeDetectionStrategy, input, output, signal, effect } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { UiAnimatedDialogComponent } from '../../../../shared/ui/ui-animated-dialog/ui-animated-dialog.component';

export interface QuickClientPayload {
  name: string;
  phone: string;
}

@Component({
  selector: 'app-pos-client-modal',
  standalone: true,
  imports: [FormsModule, UiAnimatedDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-ui-animated-dialog
      [isOpen]="isOpen()"
      (isOpenChange)="closed.emit()"
      [maxWidth]="'sm'"
    >
      <div class="space-y-5">
        <div class="flex items-center gap-3 border-b border-stone-100 dark:border-stone-700 pb-4">
          <div class="w-10 h-10 rounded-xl bg-stone-100 dark:bg-stone-800 flex items-center justify-center">
            <span class="material-symbols-outlined text-stone-600 dark:text-stone-300">person_add</span>
          </div>
          <div>
            <h2 class="text-lg font-bold text-stone-800 dark:text-stone-100">Cliente Nuevo</h2>
            <p class="text-[10px] text-stone-500 uppercase tracking-widest font-bold">
              Registro en Caja
            </p>
          </div>
        </div>

        @if (errorMessage()) {
          <div class="px-3 py-2 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600">
            {{ errorMessage() }}
          </div>
        }

        <div class="space-y-4">
          <div class="space-y-1.5">
            <label class="text-xs font-bold text-stone-700 dark:text-stone-300">
              Nombre Completo <span class="text-red-500">*</span>
            </label>
            <input
              type="text"
              [ngModel]="name()"
              (ngModelChange)="name.set($event)"
              placeholder="Ej. Juan Pérez"
              class="w-full px-4 py-2.5 bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-xl focus:ring-2 focus:ring-stone-400 outline-none text-sm"
            />
          </div>
          <div class="space-y-1.5">
            <label class="text-xs font-bold text-stone-700 dark:text-stone-300">
              Celular o Teléfono <span class="text-red-500">*</span>
            </label>
            <input
              type="tel"
              [ngModel]="phone()"
              (ngModelChange)="phone.set($event)"
              placeholder="Ej. 988..."
              class="w-full px-4 py-2.5 bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-xl focus:ring-2 focus:ring-stone-400 outline-none text-sm"
            />
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3 pt-3">
          <button
            type="button"
            (click)="closed.emit()"
            class="px-4 py-3 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 font-bold text-sm rounded-xl hover:bg-stone-50 transition-all"
          >
            CANCELAR
          </button>
          <button
            type="button"
            (click)="submit()"
            class="px-4 py-3 bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 font-bold text-sm rounded-xl hover:bg-black transition-all shadow-lg shadow-stone-900/20 active:scale-95"
          >
            GUARDAR
          </button>
        </div>
      </div>
    </app-ui-animated-dialog>
  `,
})
export class PosClientModalComponent {
  isOpen = input.required<boolean>();
  initialName = input<string>('');
  errorMessage = input<string>('');

  saved = output<QuickClientPayload>();
  closed = output<void>();

  name = signal('');
  phone = signal('');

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
