import { Component, ChangeDetectionStrategy, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Product, ProductVariant } from '../../../../core/models';
import { UiAnimatedDialogComponent } from '../../../../shared/ui/ui-animated-dialog/ui-animated-dialog.component';

@Component({
  selector: 'app-pos-variant-modal',
  standalone: true,
  imports: [CommonModule, UiAnimatedDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-ui-animated-dialog
      [isOpen]="isOpen()"
      (isOpenChange)="closed.emit()"
      [maxWidth]="'sm'"
    >
      @if (product(); as prod) {
        <div class="space-y-6">
          <!-- Imagen del producto -->
          <div class="flex items-center gap-4 pb-4 border-b border-stone-100 dark:border-stone-800">
            <div class="h-16 w-16 rounded-xl bg-stone-50 dark:bg-stone-900 overflow-hidden shrink-0">
              <img
                [src]="prod.image"
                [alt]="prod.name"
                loading="lazy"
                class="h-full w-full object-cover"
              />
            </div>
            <div>
              <h3 class="text-sm font-bold text-stone-900 dark:text-stone-100 leading-tight">
                {{ prod.name }}
              </h3>
              <p class="text-sm font-bold text-stone-500 mt-0.5">
                S/ {{ prod.price | number : '1.2-2' }}
              </p>
            </div>
          </div>

          <!-- Lista de variantes -->
          <div class="space-y-2">
            <p class="text-[10px] font-bold text-stone-400 dark:text-stone-500 uppercase tracking-widest mb-3">
              Variantes Disponibles
            </p>
            <div class="grid grid-cols-2 gap-2 max-h-60 overflow-y-auto no-scrollbar">
              @for (variant of prod.variants; track variant.id) {
                <button
                  type="button"
                  (click)="variantSelected.emit(variant)"
                  [disabled]="variant.stock === 0"
                  class="w-full text-left transition-all duration-200"
                  [ngClass]="variant.stock === 0 ? 'opacity-40 cursor-not-allowed' : 'active:scale-95'"
                >
                  <div
                    class="p-3 rounded-xl border transition-colors flex flex-col gap-1"
                    [ngClass]="
                      selectedVariant()?.id === variant.id
                        ? 'border-stone-900 dark:border-white bg-stone-900 dark:bg-white text-white dark:text-stone-900'
                        : 'border-stone-200 dark:border-stone-800 bg-white dark:bg-[#111111] hover:border-stone-400 text-stone-900 dark:text-stone-100'
                    "
                  >
                    <span class="font-bold text-xs">{{ variant.size }} • {{ variant.color }}</span>
                    <span class="text-[10px] opacity-70">
                      {{ variant.stock === 0 ? 'Agotado' : variant.stock + ' disp.' }}
                    </span>
                  </div>
                </button>
              }
            </div>
          </div>

          <!-- Botón de confirmación -->
          <button
            type="button"
            (click)="confirmed.emit()"
            [disabled]="!selectedVariant() || selectedVariant()!.stock === 0"
            class="w-full py-3 rounded-xl font-medium text-sm transition-all duration-500 shadow-sm"
            [ngClass]="
              selectedVariant() && selectedVariant()!.stock > 0
                ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-black dark:hover:bg-stone-200 hover:shadow-md active:scale-[0.98]'
                : 'bg-stone-100 dark:bg-stone-800 text-stone-400 dark:text-stone-500 cursor-not-allowed'
            "
          >
            @if (selectedVariant()) {
              <span class="flex items-center justify-center gap-2">
                <span class="material-symbols-outlined text-base">add_shopping_cart</span>
                <span>Agregar al Carrito</span>
              </span>
            } @else {
              Selecciona una variante
            }
          </button>
        </div>
      }
    </app-ui-animated-dialog>
  `,
})
export class PosVariantModalComponent {
  isOpen = input.required<boolean>();
  product = input<Product | null>(null);
  selectedVariant = input<ProductVariant | null>(null);

  variantSelected = output<ProductVariant>();
  confirmed = output<void>();
  closed = output<void>();
}
