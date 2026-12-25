import {
  Component,
  ChangeDetectionStrategy,
  ElementRef,
  computed,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Product, ProductVariant } from '../../../../core/models';
import { M3ButtonComponent } from '../../../../shared/components/button/button.component';

export interface VariantConfirmPayload {
  readonly variant: ProductVariant;
  readonly note: string;
}

interface ColorMatrixCell {
  readonly color: string;
  readonly variant: ProductVariant | null;
  readonly inCart: number;
  readonly remaining: number;
}

const SIZE_ORDER: Record<string, number> = {
  XXS: 1,
  XS: 2,
  S: 3,
  M: 4,
  L: 5,
  XL: 6,
  XXL: 7,
  XXXL: 8,
  UNICA: 99,
  ÚNICA: 99,
};

const COLOR_SWATCH_MAP: Record<string, string> = {
  negro: '#18181b',
  blanco: '#fafafa',
  azul: '#2563eb',
  'azul marino': '#1e3a8a',
  celeste: '#38bdf8',
  rojo: '#dc2626',
  vino: '#7f1d1d',
  guinda: '#881337',
  amarillo: '#eab308',
  mostaza: '#ca8a04',
  verde: '#16a34a',
  oliva: '#4d7c0f',
  gris: '#71717a',
  plomo: '#52525b',
  beige: '#d6c7a9',
  arena: '#d6c5a3',
  crema: '#f5f0e1',
  cafe: '#78350f',
  café: '#78350f',
  marron: '#78350f',
  marrón: '#78350f',
  rosa: '#f472b6',
  rosado: '#f472b6',
  morado: '#7c3aed',
  lila: '#a78bfa',
  naranja: '#f97316',
};

export function compareGarmentSizes(a: string, b: string): number {
  const keyA = a.trim().toUpperCase();
  const keyB = b.trim().toUpperCase();
  const rankA = SIZE_ORDER[keyA];
  const rankB = SIZE_ORDER[keyB];
  if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
  if (rankA !== undefined) return -1;
  if (rankB !== undefined) return 1;
  const numA = Number(keyA);
  const numB = Number(keyB);
  if (Number.isFinite(numA) && Number.isFinite(numB)) return numA - numB;
  return keyA.localeCompare(keyB);
}

/**
 * Fashion-Retail Portrait Garment Variant Modal (M3 Expressive).
 * Portrait 3:4 garment showcase on the left (desktop) / compact header (mobile),
 * canonical Size -> Stable All-Colors matrix (zero vertical layout shift when switching sizes),
 * live cart-subtracted stock, and optional garment note.
 */
@Component({
  selector: 'app-pos-variant-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, M3ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      dialog.m3-dialog.pos-variant-dialog {
        width: min(560px, calc(100vw - 1.5rem));
        border: none;
        background-color: transparent;
      }
    `,
  ],
  template: `
    <dialog
      #dialogEl
      class="m3-dialog m3-dialog-expressive pos-variant-dialog p-0 overflow-hidden"
      [class.is-vt-managed]="!!viewTransitionName()"
      [style.view-transition-name]="viewTransitionName()"
      aria-labelledby="pos-variant-title"
      (cancel)="onNativeCancel($event)"
      (keydown.escape)="onNativeCancel($event)"
      (pointerdown)="onBackdropDown($event)"
      (pointerup)="onBackdropUp($event)"
    >
      @if (product(); as prod) {
        <div class="flex flex-col sm:flex-row max-h-[calc(100dvh-2rem)] text-main">
          <!-- LEFT COLUMN (Desktop): Full-Height Portrait 3:4 Garment Showcase -->
          <div
            class="hidden sm:flex sm:w-[208px] shrink-0 relative overflow-hidden flex-col justify-between"
            [class.bg-black]="!!prod.image"
            [class.bg-surface-low]="!prod.image"
          >
            @if (prod.image) {
              <img
                [src]="prod.image"
                [alt]="prod.name"
                class="absolute inset-0 h-full w-full object-cover"
              />
              <div class="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-black/25 pointer-events-none"></div>
            } @else {
              <div class="absolute inset-0 hero-mesh-m3 grid place-items-center">
                <span class="material-symbols-rounded text-[56px] text-primary/40" aria-hidden="true">
                  checkroom
                </span>
              </div>
              <div class="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent pointer-events-none"></div>
            }

            <div class="relative z-10 p-3">
              <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-m3-full bg-surface/90 backdrop-blur-sm text-main text-[10px] font-bold uppercase tracking-wider shadow-xs">
                <span class="material-symbols-rounded text-[13px] text-primary" aria-hidden="true">checkroom</span>
                <span>{{ prod.category }}</span>
              </span>
            </div>

            <div class="relative z-10 p-3.5 text-white space-y-0.5">
              <p class="text-[10px] font-mono opacity-80 uppercase truncate">
                {{ prod.barcode || prod.id.slice(0, 8) }}
              </p>
              <p class="text-2xl font-display font-bold tabular-nums leading-tight">
                S/ {{ prod.price | number: '1.2-2' }}
              </p>
            </div>
          </div>

          <!-- RIGHT COLUMN: Stable Size -> All-Colors Matrix -->
          <div class="flex-1 min-w-0 flex flex-col max-h-[calc(100dvh-2rem)] bg-surface-high">
            <!-- Header (with compact portrait thumb on mobile only) -->
            <header class="px-4 sm:px-5 pt-4 pb-3.5 border-b border-outline-sub/55 flex items-start justify-between gap-3 shrink-0">
              <div class="flex items-start gap-3 min-w-0">
                <!-- Mobile-only portrait 3:4 thumbnail -->
                <div class="sm:hidden w-14 aspect-[3/4] rounded-m3-md overflow-hidden bg-surface-low shrink-0 relative">
                  @if (prod.image) {
                    <img [src]="prod.image" [alt]="prod.name" class="h-full w-full object-cover" />
                  } @else {
                    <div class="h-full w-full hero-mesh-m3 grid place-items-center">
                      <span class="material-symbols-rounded text-[22px] text-primary/45" aria-hidden="true">checkroom</span>
                    </div>
                  }
                </div>

                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                    <span
                      class="inline-flex items-center gap-1 font-bold tabular-nums"
                      [class]="totalRemaining() === 0 ? 'text-error' : (totalRemaining() <= 3 ? 'text-warning' : 'text-success')"
                    >
                      <span class="material-symbols-rounded text-[13px]" aria-hidden="true">
                        {{ totalRemaining() <= 3 ? 'warning' : 'inventory_2' }}
                      </span>
                      <span>
                        {{ totalRemaining() === 0 ? 'Todo en nota' : totalRemaining() + (totalRemaining() === 1 ? ' disponible' : ' disponibles') }}
                      </span>
                    </span>
                    <span class="sm:hidden text-muted" aria-hidden="true">·</span>
                    <span class="sm:hidden font-display font-bold text-primary tabular-nums">
                      S/ {{ prod.price | number: '1.2-2' }}
                    </span>
                  </div>
                  <h2 id="pos-variant-title" class="text-base sm:text-lg font-display font-bold text-main leading-tight mt-0.5 truncate">
                    {{ prod.name }}
                  </h2>
                  @if (prod.brand) {
                    <p class="text-[11px] text-muted truncate">{{ prod.brand }}</p>
                  }
                </div>
              </div>

              <m3-button
                [iconOnly]="true"
                variant="text"
                size="sm"
                icon="close"
                ariaLabel="Cerrar selector de tallas"
                (action)="closed.emit()"
              />
            </header>

            <!-- Body -->
            <div class="flex-1 min-h-0 overflow-y-auto m3-scrollbar px-4 sm:px-5 py-4 space-y-4">
              <!-- Axis 1: Ordered Sizes -->
              <div class="space-y-2">
                <div class="flex items-center justify-between">
                  <p class="text-[10px] font-bold uppercase tracking-[0.09em] text-muted">
                    1. Talla
                  </p>
                  <span class="text-[10px] font-semibold text-muted tabular-nums">
                    {{ sizeGroups().length }} {{ sizeGroups().length === 1 ? 'talla' : 'tallas' }}
                  </span>
                </div>
                <div class="grid grid-cols-3 gap-2">
                  @for (sizeEntry of sizeGroups(); track sizeEntry.size) {
                    @let isSizeActive = activeSize() === sizeEntry.size;
                    <button
                      type="button"
                      [disabled]="sizeEntry.remaining === 0"
                      (click)="selectSize(sizeEntry.size)"
                      class="flex items-center justify-between gap-1 px-2.5 py-2 rounded-m3-md text-xs font-bold state-layer focus-ring-m3 m3-transition-fast cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      [class]="isSizeActive
                        ? 'bg-primary text-on-primary shadow-xs'
                        : 'bg-surface text-main hover:bg-surface-low'"
                    >
                      <span>{{ sizeEntry.size }}</span>
                      <span class="text-[10px] font-medium opacity-80 tabular-nums">
                        {{ sizeEntry.remaining }} u.
                      </span>
                    </button>
                  }
                </div>
              </div>

              <!-- Axis 2: Zero-Jump Stable All-Colors Matrix -->
              <div class="space-y-2">
                <p class="text-[10px] font-bold uppercase tracking-[0.09em] text-muted">
                  2. Color en talla {{ activeSize() }}
                </p>
                <div class="grid grid-cols-2 gap-2 content-start">
                  @for (cell of colorMatrix(); track cell.color) {
                    @let isSelected = !!cell.variant && selectedVariant()?.id === cell.variant.id && cell.remaining > 0;
                    <button
                      type="button"
                      [disabled]="!cell.variant || cell.remaining === 0"
                      (click)="cell.variant && variantSelected.emit(cell.variant)"
                      class="flex items-center justify-between gap-2 px-2.5 py-2 rounded-m3-lg text-left state-layer focus-ring-m3 m3-transition-fast cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      [class]="isSelected
                        ? 'bg-primary-box text-on-primary-box ring-2 ring-primary'
                        : 'bg-surface text-main hover:bg-surface-low'"
                    >
                      <div class="flex items-center gap-2 min-w-0">
                        <span
                          class="h-3.5 w-3.5 rounded-full shrink-0 border border-outline-sub/80"
                          [style.background-color]="colorSwatch(cell.color)"
                          aria-hidden="true"
                        ></span>
                        <div class="min-w-0">
                          <p class="text-xs font-bold truncate leading-tight">{{ cell.color }}</p>
                          <p class="text-[10px] opacity-75 tabular-nums truncate mt-0.5">
                            @if (!cell.variant) {
                              No en {{ activeSize() }}
                            } @else if (cell.variant.stock === 0) {
                              Agotado
                            } @else if (cell.remaining === 0) {
                              En nota ({{ cell.inCart }}/{{ cell.variant.stock }})
                            } @else if (cell.inCart > 0) {
                              {{ cell.remaining }} disp. · {{ cell.inCart }} en nota
                            } @else {
                              {{ cell.remaining }} {{ cell.remaining === 1 ? 'disp.' : 'disp.' }}
                            }
                          </p>
                        </div>
                      </div>

                      @if (isSelected) {
                        <span class="material-symbols-rounded text-[15px] shrink-0" aria-hidden="true">
                          check_circle
                        </span>
                      }
                    </button>
                  }
                </div>
              </div>

              <!-- Optional Garment Note -->
              <div class="space-y-1.5">
                <label for="pos-variant-note" class="text-[10px] font-bold uppercase tracking-[0.09em] text-muted block">
                  Indicaciones (opcional)
                </label>
                <div class="relative">
                  <span class="absolute left-3 top-1/2 -translate-y-1/2 material-symbols-rounded text-[16px] text-muted pointer-events-none" aria-hidden="true">
                    edit_note
                  </span>
                  <input
                    id="pos-variant-note"
                    type="text"
                    [ngModel]="note()"
                    (ngModelChange)="note.set($event)"
                    placeholder="Empaque regalo, basta ajustada..."
                    class="w-full h-9 pl-9 pr-3 rounded-m3-lg bg-surface text-xs text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>
              </div>
            </div>

            <!-- Footer Actions -->
            <footer class="px-4 sm:px-5 py-3.5 border-t border-outline-sub/55 flex items-center justify-end gap-2 shrink-0 bg-surface-high">
              <m3-button variant="text" size="sm" (action)="closed.emit()">Cancelar</m3-button>
              <m3-button
                variant="filled"
                size="sm"
                icon="shopping_bag"
                [morph]="true"
                [disabled]="!canConfirmSelected()"
                (action)="confirm()"
              >
                Añadir · S/ {{ prod.price | number: '1.2-2' }}
              </m3-button>
            </footer>
          </div>
        </div>
      }
    </dialog>
  `,
})
export class PosVariantModalComponent {
  readonly isOpen = input.required<boolean>();
  readonly product = input<Product | null>(null);
  readonly selectedVariant = input<ProductVariant | null>(null);
  readonly cartVariantCounts = input<ReadonlyMap<string, number>>(new Map());
  readonly viewTransitionName = input<string | null>(null);

  readonly variantSelected = output<ProductVariant>();
  readonly confirmed = output<VariantConfirmPayload>();
  readonly closed = output<void>();

  readonly note = signal('');
  readonly activeSize = signal<string>('');
  private readonly dialogRef = viewChild<ElementRef<HTMLDialogElement>>('dialogEl');
  private pressedOutside = false;

  readonly sizeGroups = computed(() => {
    const variants = this.product()?.variants ?? [];
    const grouped = new Map<string, number>();
    for (const v of variants) {
      const rem = this.remainingStock(v);
      grouped.set(v.size, (grouped.get(v.size) ?? 0) + rem);
    }
    return Array.from(grouped.entries())
      .map(([size, remaining]) => ({ size, remaining }))
      .sort((a, b) => compareGarmentSizes(a.size, b.size));
  });

  /**
   * Keeps ALL unique product colors mounted in a fixed order across size switches
   * so the modal height NEVER jumps when toggling between S, M, L, XXL.
   */
  readonly colorMatrix = computed<ColorMatrixCell[]>(() => {
    const variants = this.product()?.variants ?? [];
    const size = this.activeSize();
    const allColors = Array.from(new Set(variants.map((v) => v.color))).sort((a, b) =>
      a.localeCompare(b)
    );

    return allColors.map((color) => {
      const variant = variants.find((v) => v.size === size && v.color === color) ?? null;
      const inCart = variant ? this.inCartCount(variant.id) : 0;
      const remaining = variant ? Math.max(0, variant.stock - inCart) : 0;
      return { color, variant, inCart, remaining };
    });
  });

  readonly totalRemaining = computed(() => {
    const variants = this.product()?.variants ?? [];
    return variants.reduce((sum, v) => sum + this.remainingStock(v), 0);
  });

  constructor() {
    effect(() => {
      const open = this.isOpen();
      const el = this.dialogRef()?.nativeElement;
      if (open) {
        this.note.set('');
        const current = this.selectedVariant();
        if (current && this.remainingStock(current) > 0) {
          this.activeSize.set(current.size);
        } else {
          const firstWithStock =
            this.sizeGroups().find((s) => s.remaining > 0) ?? this.sizeGroups()[0];
          this.activeSize.set(firstWithStock?.size ?? '');
        }
      }

      if (!el) return;
      if (open && !el.hasAttribute('open')) {
        if (typeof el.showModal === 'function') {
          try {
            el.showModal();
          } catch {
            el.setAttribute('open', '');
          }
        } else {
          el.setAttribute('open', '');
        }
      } else if (!open && el.hasAttribute('open')) {
        if (typeof el.close === 'function') {
          try {
            el.close();
          } catch {
            el.removeAttribute('open');
          }
        } else {
          el.removeAttribute('open');
        }
      }
    });
  }

  colorSwatch(colorName: string): string {
    const normalized = colorName.trim().toLowerCase();
    return COLOR_SWATCH_MAP[normalized] ?? 'var(--md-sys-color-primary)';
  }

  inCartCount(variantId: string): number {
    return this.cartVariantCounts().get(variantId) ?? 0;
  }

  remainingStock(variant: ProductVariant): number {
    return Math.max(0, variant.stock - this.inCartCount(variant.id));
  }

  selectSize(size: string): void {
    this.activeSize.set(size);
    const matching = (this.product()?.variants ?? []).filter((v) => v.size === size);
    const firstAvailable = matching.find((v) => this.remainingStock(v) > 0);
    if (firstAvailable) {
      this.variantSelected.emit(firstAvailable);
    }
  }

  canConfirmSelected(): boolean {
    const selected = this.selectedVariant();
    return !!selected && this.remainingStock(selected) > 0;
  }

  confirm(): void {
    const selected = this.selectedVariant();
    if (!selected || this.remainingStock(selected) <= 0) return;
    this.confirmed.emit({ variant: selected, note: this.note().trim() });
  }

  onNativeCancel(event: Event): void {
    event.preventDefault();
    this.closed.emit();
  }

  onBackdropDown(event: PointerEvent): void {
    const el = this.dialogRef()?.nativeElement;
    if (!el) return;
    const r = el.getBoundingClientRect();
    this.pressedOutside =
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom;
  }

  onBackdropUp(event: PointerEvent): void {
    const el = this.dialogRef()?.nativeElement;
    if (!el || !this.pressedOutside) {
      this.pressedOutside = false;
      return;
    }
    const r = el.getBoundingClientRect();
    const stillOutside =
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom;
    this.pressedOutside = false;
    if (stillOutside) {
      this.closed.emit();
    }
  }
}
