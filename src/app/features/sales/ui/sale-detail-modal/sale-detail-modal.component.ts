import { Component, ChangeDetectionStrategy, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Sale } from '../../../../core/models';
import { formatPaymentMethodLabel } from '../../domain/sales.rules';

@Component({
  selector: 'app-sale-detail-modal',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (sale(); as currentSale) {
      <div
        class="fixed inset-0 z-50 flex justify-center items-center bg-stone-900/40 dark:bg-black/60 backdrop-blur-[6px] animate-in fade-in"
        (click)="closed.emit()"
      >
        <div
          class="relative w-full max-w-[400px] mx-4 bg-white dark:bg-[#1c1c1c] shadow-2xl animate-in zoom-in-95 font-sans border border-stone-200/50 dark:border-stone-700/50"
          style="
            clip-path: polygon(
              0 10px, 5% 0, 10% 10px, 15% 0, 20% 10px, 25% 0, 30% 10px, 35% 0, 40% 10px, 45% 0,
              50% 10px, 55% 0, 60% 10px, 65% 0, 70% 10px, 75% 0, 80% 10px, 85% 0, 90% 10px, 95% 0,
              100% 10px, 100% calc(100% - 10px), 95% 100%, 90% calc(100% - 10px), 85% 100%,
              80% calc(100% - 10px), 75% 100%, 70% calc(100% - 10px), 65% 100%, 60% calc(100% - 10px),
              55% 100%, 50% calc(100% - 10px), 45% 100%, 40% calc(100% - 10px), 35% 100%,
              30% calc(100% - 10px), 25% 100%, 20% calc(100% - 10px), 15% 100%, 10% calc(100% - 10px),
              5% 100%, 0 calc(100% - 10px)
            );
          "
          (click)="$event.stopPropagation()"
        >
          <div class="pt-12 px-8 pb-6 flex flex-col items-center text-center relative">
            <button
              type="button"
              (click)="closed.emit()"
              class="absolute top-4 right-4 h-9 w-9 rounded-full hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-center transition-all text-stone-400 hover:text-stone-900 dark:hover:text-stone-200 focus:outline-none focus:ring-2 focus:ring-stone-400"
              aria-label="Cerrar recibo"
            >
              <span class="material-symbols-outlined text-lg">close</span>
            </button>

            <div class="w-14 h-14 bg-stone-900 dark:bg-stone-100 rounded-2xl flex items-center justify-center text-white dark:text-stone-900 mb-5 shadow-lg transform rotate-3">
              <span class="material-symbols-outlined text-2xl">receipt_long</span>
            </div>

            <h2 class="text-xl font-display font-semibold tracking-tighter text-stone-900 dark:text-white uppercase">
              {{ currentSale.saleNumber }}
            </h2>
            <time
              class="mt-2 px-3 py-1 bg-stone-100 dark:bg-stone-800 rounded-full text-[10px] text-stone-500 dark:text-stone-400 uppercase tracking-[0.2em] font-bold"
              [attr.datetime]="currentSale.date"
            >
              {{ currentSale.date | date : 'dd MMMM, yyyy · HH:mm' }}
            </time>
          </div>

          <div class="relative mx-6 border-t-2 border-dashed border-stone-200 dark:border-stone-700">
            <div class="absolute -left-[14px] -top-[14px] w-7 h-7 bg-stone-900/40 dark:bg-black/60 rounded-full backdrop-blur-sm shadow-inner"></div>
            <div class="absolute -right-[14px] -top-[14px] w-7 h-7 bg-stone-900/40 dark:bg-black/60 rounded-full backdrop-blur-sm shadow-inner"></div>
          </div>

          <dl class="px-8 py-6 grid grid-cols-2 gap-6 text-[11px]">
            <div>
              <dt class="text-stone-400 uppercase tracking-[0.2em] mb-1 font-bold text-[10px]">Titular</dt>
              <dd class="font-black text-stone-900 dark:text-stone-100 text-sm uppercase truncate">
                {{ currentSale.customer?.name || 'Cliente General' }}
              </dd>
            </div>
            <div class="text-right">
              <dt class="text-stone-400 uppercase tracking-[0.2em] mb-1 font-bold text-[10px]">Método</dt>
              <dd class="flex items-center justify-end gap-1.5 font-black text-stone-900 dark:text-stone-100 text-sm uppercase">
                <span class="material-symbols-outlined text-[14px]">payments</span>
                {{ paymentLabel(currentSale.paymentMethod) }}
              </dd>
            </div>
          </dl>

          <div class="px-8 pb-8 space-y-5">
            <div class="flex justify-between text-[10px] text-stone-400 uppercase tracking-[0.2em] font-black pb-2 border-b border-stone-100 dark:border-stone-800">
              <span>Concepto</span>
              <span>Subtotal</span>
            </div>

            @for (item of currentSale.items; track item.productId + (item.variantId || '')) {
              <div class="flex justify-between items-start hover:bg-stone-50 dark:hover:bg-stone-800/30 p-1.5 -mx-1.5 rounded transition-colors">
                <div class="flex flex-col gap-0.5">
                  <div class="flex items-baseline gap-2">
                    <span class="text-xs font-black text-stone-900 dark:text-white tabular-nums">{{ item.quantity }}x</span>
                    <span class="text-xs font-bold text-stone-700 dark:text-stone-300 uppercase tracking-tight leading-tight">{{ item.productName }}</span>
                  </div>
                  <div class="text-[10px] text-stone-400 ml-7 flex flex-wrap gap-x-2">
                    <span>P. Unit: S/ {{ item.unitPrice | number : '1.2-2' }}</span>
                    @if (item.size) {
                      <span>Talle: {{ item.size }}</span>
                    }
                    @if (item.color) {
                      <span>Color: {{ item.color }}</span>
                    }
                  </div>
                </div>
                <span class="font-mono text-xs font-bold text-stone-900 dark:text-stone-100 mt-0.5 tabular-nums">
                  S/ {{ item.subtotal | number : '1.2-2' }}
                </span>
              </div>
            }
          </div>

          <div class="px-8 pt-6 pb-10 bg-stone-50/80 dark:bg-white/5 relative backdrop-blur-sm">
            <div class="absolute top-0 left-4 right-4 border-t-2 border-dashed border-stone-200 dark:border-stone-700"></div>

            <dl class="space-y-2 mb-5 text-[11px]">
              <div class="flex justify-between font-bold text-stone-400 uppercase tracking-wide">
                <dt>Base imponible</dt>
                <dd class="text-stone-600 dark:text-stone-300 tabular-nums">S/ {{ currentSale.subtotal | number : '1.2-2' }}</dd>
              </div>
              @if (currentSale.discount > 0) {
                <div class="flex justify-between font-bold text-red-500 uppercase tracking-wide">
                  <dt>Descuento</dt>
                  <dd class="tabular-nums">- S/ {{ currentSale.discount | number : '1.2-2' }}</dd>
                </div>
              }
              <div class="flex justify-between font-bold text-stone-400 uppercase tracking-wide">
                <dt>IGV</dt>
                <dd class="text-stone-600 dark:text-stone-300 tabular-nums">
                  S/ {{ currentSale.total - currentSale.subtotal | number : '1.2-2' }}
                </dd>
              </div>
            </dl>

            <div class="flex justify-between items-center border-t-2 border-stone-800 dark:border-white pt-5">
              <span class="text-sm font-black text-stone-900 dark:text-white uppercase tracking-[0.2em]">Total</span>
              <dd class="text-2xl font-display font-semibold text-stone-900 dark:text-white tracking-tighter tabular-nums">
                S/ {{ currentSale.total | number : '1.2-2' }}
              </dd>
            </div>

            <div class="mt-8 flex flex-col items-center gap-5">
              <button
                type="button"
                (click)="printRequested.emit(currentSale)"
                class="flex items-center gap-2 px-4 py-2 bg-stone-900 dark:bg-white text-white dark:text-stone-900 rounded-full text-xs font-bold uppercase tracking-wider hover:scale-105 transition-transform focus:outline-none focus:ring-2 focus:ring-stone-500"
                aria-label="Imprimir ticket"
              >
                <span class="material-symbols-outlined text-sm">print</span>
                Imprimir
              </button>
              <div class="flex flex-col items-center gap-1">
                <div class="h-1 w-16 bg-stone-200 dark:bg-stone-700 rounded-full"></div>
                <p class="text-[9px] font-black text-stone-400 uppercase tracking-[0.4em]">DenRaf · Zen Enterprise</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    }
  `,
})
export class SaleDetailModalComponent {
  sale = input<Sale | null>(null);

  closed = output<void>();
  printRequested = output<Sale>();

  paymentLabel(method: string): string {
    return formatPaymentMethodLabel(method);
  }
}
