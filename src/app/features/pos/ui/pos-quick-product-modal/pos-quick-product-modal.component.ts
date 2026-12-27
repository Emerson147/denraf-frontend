import { Component, ChangeDetectionStrategy, input, output, signal, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { M3DialogComponent } from '../../../../shared/components/dialog/dialog.component';
import { M3TextFieldComponent } from '../../../../shared/components/text-field/text-field.component';
import { M3ButtonComponent } from '../../../../shared/components/button/button.component';

export interface QuickProductPayload {
  readonly name: string;
  readonly category: string;
  readonly price: number;
  readonly stock: number;
  readonly cost: number;
  readonly size: string;
  readonly color: string;
  readonly barcode: string;
}

const QUICK_SIZE_PRESETS = ['S', 'M', 'L', 'XL', 'Única'] as const;

function looksLikeCode(raw: string): boolean {
  const trimmed = raw.trim();
  return /^(bar-|sku-|\d{6,})/i.test(trimmed) || (!trimmed.includes(' ') && /\d{4,}/.test(trimmed));
}

/**
 * Express M3 Dialog for "hot sales" in POS:
 * Captures minimal fields (name, final price, stock, category + optional cost/variant/SKU),
 * persists a real Product in PostgreSQL, and adds 1 unit directly to the active Nota Comercial.
 */
@Component({
  selector: 'app-pos-quick-product-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, M3DialogComponent, M3TextFieldComponent, M3ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .qp-accordion-panel {
        display: grid;
        grid-template-rows: 0fr;
        opacity: 0;
        transition:
          grid-template-rows 280ms var(--md-sys-motion-easing-emphasized, cubic-bezier(0.2, 0, 0, 1)),
          opacity 200ms var(--md-sys-motion-easing-standard, cubic-bezier(0.2, 0, 0, 1));
      }

      .qp-accordion-panel.is-open {
        grid-template-rows: 1fr;
        opacity: 1;
      }

      .qp-accordion-inner {
        overflow: hidden;
        transform: translateY(-6px);
        transition: transform 280ms var(--md-sys-motion-easing-emphasized, cubic-bezier(0.2, 0, 0, 1));
      }

      .qp-accordion-panel.is-open .qp-accordion-inner {
        transform: translateY(0);
      }

      .qp-chevron {
        transition: transform 260ms var(--md-sys-motion-easing-emphasized, cubic-bezier(0.2, 0, 0, 1));
      }

      .qp-chevron.is-open {
        transform: rotate(180deg);
      }

      @media (prefers-reduced-motion: reduce) {
        .qp-accordion-panel,
        .qp-accordion-inner,
        .qp-chevron {
          transition: none;
        }
      }
    `,
  ],
  template: `
    <m3-dialog
      variant="expressive"
      size="sm"
      tone="primary"
      icon="bolt"
      headline="Venta en caliente"
      subtitle="Crea la prenda rápido y súmala a la nota"
      [open]="isOpen()"
      [managedClose]="true"
      [viewTransitionName]="viewTransitionName()"
      closeLabel="Cancelar registro rápido"
      (closeRequested)="onCancel()"
    >
      <div class="space-y-3.5">
        @if (errorMessage()) {
          <div
            role="alert"
            class="px-3.5 py-2.5 rounded-m3-md bg-error-box text-on-error-box text-xs font-medium flex items-center gap-2"
          >
            <span class="material-symbols-rounded text-base shrink-0" aria-hidden="true">error</span>
            <span>{{ errorMessage() }}</span>
          </div>
        }

        <!-- Name -->
        <m3-text-field
          variant="outlined"
          label="Nombre de la prenda"
          placeholder="Ej. Polera oversize negra"
          icon="checkroom"
          [required]="true"
          [(value)]="name"
        />

        <!-- Final Price + Initial Stock -->
        <div class="grid grid-cols-2 gap-3">
          <m3-text-field
            variant="outlined"
            label="Precio final (S/)"
            placeholder="85.00"
            type="number"
            inputMode="decimal"
            icon="sell"
            [required]="true"
            [(value)]="priceText"
          />

          <m3-text-field
            variant="outlined"
            label="Stock inicial"
            placeholder="1"
            type="number"
            inputMode="numeric"
            icon="inventory_2"
            [required]="true"
            [(value)]="stockText"
          />
        </div>

        <!-- Category (quick chips + free input) -->
        <div class="space-y-1.5">
          <m3-text-field
            variant="outlined"
            label="Categoría"
            placeholder="General"
            icon="category"
            [(value)]="category"
          />
          @if (categories().length > 0) {
            <div class="flex flex-wrap gap-1.5 pt-0.5">
              @for (cat of categories().slice(0, 6); track cat) {
                <button
                  type="button"
                  (click)="category.set(cat)"
                  class="px-2.5 py-1 rounded-m3-full text-[11px] font-semibold cursor-pointer m3-transition-fast"
                  [class]="category().toLowerCase() === cat.toLowerCase()
                    ? 'bg-primary-box text-on-primary-box'
                    : 'bg-surface-low text-muted hover:text-main'"
                >
                  {{ cat }}
                </button>
              }
            </div>
          }
        </div>

        <!-- Optional Details Accordion (Smooth M3 Expressive Grid 0fr -> 1fr Expansion) -->
        <div class="rounded-m3-lg bg-surface-low/80 border border-outline-sub/45 overflow-hidden">
          <button
            type="button"
            [attr.aria-expanded]="showOptional()"
            aria-controls="qp-optional-panel"
            (click)="showOptional.set(!showOptional())"
            class="w-full px-3 py-2 flex items-center justify-between gap-2 text-xs font-semibold text-main hover:bg-surface-high/60 cursor-pointer m3-transition-fast"
          >
            <span class="inline-flex items-center gap-1.5">
              <span class="material-symbols-rounded text-[16px] text-primary" aria-hidden="true">tune</span>
              <span>Costo, talla o código (opcional)</span>
            </span>
            <span
              class="material-symbols-rounded text-[18px] text-muted qp-chevron"
              [class.is-open]="showOptional()"
              aria-hidden="true"
            >
              expand_more
            </span>
          </button>

          <div
            id="qp-optional-panel"
            class="qp-accordion-panel"
            [class.is-open]="showOptional()"
            [attr.inert]="showOptional() ? null : ''"
          >
            <div class="qp-accordion-inner">
              <div class="px-3 pb-3 pt-2 space-y-2.5 border-t border-outline-sub/35">
                <div class="grid grid-cols-2 gap-2.5">
                  <m3-text-field
                    variant="outlined"
                    label="Costo compra (S/)"
                    placeholder="0.00"
                    type="number"
                    inputMode="decimal"
                    [(value)]="costText"
                  />
                  <m3-text-field
                    variant="outlined"
                    label="Código / SKU"
                    placeholder="Opcional"
                    [(value)]="barcode"
                  />
                </div>

                <div class="grid grid-cols-2 gap-2.5">
                  <m3-text-field
                    variant="outlined"
                    label="Talla"
                    placeholder="Ej. M"
                    [(value)]="size"
                  />
                  <m3-text-field
                    variant="outlined"
                    label="Color"
                    placeholder="Ej. Negro"
                    [(value)]="color"
                  />
                </div>

                <div class="flex flex-wrap gap-1">
                  @for (preset of sizePresets; track preset) {
                    <button
                      type="button"
                      (click)="size.set(preset)"
                      class="px-2 py-0.5 rounded-m3-xs text-[10px] font-bold cursor-pointer m3-transition-fast"
                      [class]="size().toUpperCase() === preset.toUpperCase()
                        ? 'bg-primary text-on-primary'
                        : 'bg-surface text-muted hover:text-main'"
                    >
                      {{ preset }}
                    </button>
                  }
                </div>
              </div>
            </div>
          </div>
        </div>

        <p class="text-[11px] text-muted leading-snug">
          Se guardará en <strong>Productos</strong> con el precio final para que luego puedas completar foto, costo real y más tallas.
        </p>
      </div>

      <div dialog-actions class="flex items-center gap-2">
        <m3-button variant="text" size="sm" [disabled]="isSaving()" (action)="onCancel()">
          Cancelar
        </m3-button>
        <m3-button
          variant="filled"
          size="sm"
          icon="add_shopping_cart"
          [morph]="true"
          [loading]="isSaving()"
          [disabled]="isSaving()"
          (action)="submit()"
        >
          Crear y añadir
        </m3-button>
      </div>
    </m3-dialog>
  `,
})
export class PosQuickProductModalComponent {
  readonly isOpen = input.required<boolean>();
  readonly initialQuery = input<string>('');
  readonly categories = input<readonly string[]>([]);
  readonly isSaving = input<boolean>(false);
  readonly errorMessage = input<string>('');
  readonly viewTransitionName = input<string | null>(null);

  readonly saved = output<QuickProductPayload>();
  readonly closed = output<void>();

  readonly sizePresets = QUICK_SIZE_PRESETS;
  readonly name = signal('');
  readonly priceText = signal('');
  readonly stockText = signal('1');
  readonly category = signal('General');
  readonly costText = signal('');
  readonly size = signal('');
  readonly color = signal('');
  readonly barcode = signal('');
  readonly showOptional = signal(false);

  constructor() {
    effect(() => {
      if (this.isOpen()) {
        const seed = this.initialQuery().trim();
        const isCode = seed.length > 0 && looksLikeCode(seed);
        this.name.set(isCode ? '' : seed);
        this.barcode.set(isCode ? seed : '');
        this.priceText.set('');
        this.stockText.set('1');
        this.category.set(this.categories()[0] || 'General');
        this.costText.set('');
        this.size.set('');
        this.color.set('');
        this.showOptional.set(isCode);
      }
    });
  }

  onCancel(): void {
    if (this.isSaving()) return;
    this.closed.emit();
  }

  submit(): void {
    if (this.isSaving()) return;
    const price = Number.parseFloat(this.priceText());
    const stock = Number.parseInt(this.stockText(), 10);
    const parsedCost = Number.parseFloat(this.costText());

    this.saved.emit({
      name: this.name().trim(),
      category: this.category().trim() || 'General',
      price: Number.isFinite(price) ? Math.round(price * 100) / 100 : 0,
      stock: Number.isFinite(stock) ? stock : 0,
      cost: Number.isFinite(parsedCost) && parsedCost >= 0 ? Math.round(parsedCost * 100) / 100 : 0,
      size: this.size().trim(),
      color: this.color().trim(),
      barcode: this.barcode().trim(),
    });
  }
}
