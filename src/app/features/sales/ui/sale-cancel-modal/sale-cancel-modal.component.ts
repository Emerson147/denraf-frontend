import { Component, ChangeDetectionStrategy, input, output, signal, effect } from '@angular/core';
import { FormsModule } from '@angular/forms';

export interface CancelSaleConfirmation {
  reason: string;
  restoreStock: boolean;
}

@Component({
  selector: 'app-sale-cancel-modal',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (isOpen()) {
      <div
        class="fixed inset-0 z-50 flex justify-center items-center bg-stone-900/40 dark:bg-black/60 backdrop-blur-sm animate-in fade-in"
        (click)="closed.emit()"
      >
        <div
          class="bg-white dark:bg-[#1c1c1e] w-[400px] rounded-3xl p-6 shadow-2xl animate-in zoom-in-95 text-center"
          (click)="$event.stopPropagation()"
        >
          <div class="h-14 w-14 rounded-2xl bg-stone-100 dark:bg-stone-800 mx-auto flex items-center justify-center mb-5 text-stone-900 dark:text-white">
            <span class="material-symbols-outlined text-2xl">block</span>
          </div>
          <h3 class="text-xl font-bold mb-2 tracking-tight text-stone-900 dark:text-white">
            Anular esta Venta
          </h3>
          <p class="text-sm text-stone-500 mb-6 px-4">
            Se invalidará la factura y los fondos no contarán en los balances contables.
          </p>

          <input
            [ngModel]="reason()"
            (ngModelChange)="reason.set($event)"
            placeholder="Motivo (Ej: Devolución, Error)"
            class="w-full mb-4 px-4 py-3 bg-stone-100 dark:bg-stone-800 border-none rounded-xl text-sm focus:ring-2 focus:ring-red-500/30 placeholder:text-stone-400"
          />

          <label class="flex items-center gap-3 p-3 bg-stone-50 dark:bg-stone-800/50 rounded-xl mb-6 cursor-pointer text-left hover:bg-stone-100 transition-colors">
            <input
              type="checkbox"
              [ngModel]="restoreStock()"
              (ngModelChange)="restoreStock.set($event)"
              class="w-5 h-5 rounded border-stone-300 text-stone-900 focus:ring-stone-900"
            />
            <div>
              <p class="text-sm font-semibold">Devolver inventario</p>
              <p class="text-xs text-stone-500">Volver a sumar stock de los artículos vendidos</p>
            </div>
          </label>
          <div class="flex gap-3">
            <button
              type="button"
              (click)="closed.emit()"
              class="flex-1 py-3 bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 font-semibold rounded-xl hover:bg-stone-200 transition-colors"
            >
              Atrás
            </button>
            <button
              type="button"
              (click)="submit()"
              class="flex-1 py-3 bg-stone-900 dark:bg-white text-white dark:text-stone-900 font-bold rounded-xl hover:bg-red-600 hover:text-white dark:hover:bg-red-600 dark:hover:text-white shadow-md hover:shadow-red-600/20 transition-all active:scale-95"
            >
              Anular Ahora
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class SaleCancelModalComponent {
  isOpen = input.required<boolean>();

  confirmed = output<CancelSaleConfirmation>();
  closed = output<void>();

  reason = signal('');
  restoreStock = signal(true);

  constructor() {
    effect(() => {
      if (this.isOpen()) {
        this.reason.set('');
        this.restoreStock.set(true);
      }
    });
  }

  submit(): void {
    this.confirmed.emit({
      reason: this.reason().trim() || 'Sin motivo',
      restoreStock: this.restoreStock(),
    });
  }
}
