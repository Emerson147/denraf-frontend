import { Component, ChangeDetectionStrategy, input, output, signal, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Sale } from '../../../../core/models';
import { M3DialogComponent } from '../../../../shared/components/dialog/dialog.component';
import { M3ButtonComponent } from '../../../../shared/components/button/button.component';
import { M3TextFieldComponent } from '../../../../shared/components/text-field/text-field.component';
import { M3CheckboxComponent } from '../../../../shared/components/checkbox/checkbox.component';
import { M3ChipComponent } from '../../../../shared/components/chip/chip.component';

export interface CancelSaleConfirmation {
  reason: string;
  restoreStock: boolean;
}

const QUICK_REASONS = ['Devolución', 'Error de cobro', 'Cambio de talla'] as const;

@Component({
  selector: 'app-sale-cancel-modal',
  standalone: true,
  imports: [
    CommonModule,
    M3DialogComponent,
    M3ButtonComponent,
    M3TextFieldComponent,
    M3CheckboxComponent,
    M3ChipComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host ::ng-deep dialog.m3-dialog.sale-cancel-dialog {
        width: min(440px, calc(100vw - 1.5rem));
        border: none;
      }
    `,
  ],
  template: `
    <m3-dialog
      variant="expressive"
      size="sm"
      tone="error"
      icon="block"
      headline="Anular venta"
      subtitle="Esta acción invalidará el comprobante en los balances contables."
      [open]="isOpen()"
      [managedClose]="true"
      [viewTransitionName]="viewTransitionName()"
      customClass="sale-cancel-dialog"
      (closeRequested)="closed.emit()"
    >
      <div class="space-y-4">
        @if (sale(); as target) {
          <div class="rounded-m3-lg bg-error-box/45 px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div class="min-w-0">
              <p class="font-mono text-xs font-bold text-on-error-box truncate">{{ target.saleNumber }}</p>
              <p class="text-[11px] text-on-error-box/80 truncate">
                {{ target.customer?.name || 'Clientes Varios' }} · {{ target.items.length }}
                {{ target.items.length === 1 ? 'prenda' : 'prendas' }}
              </p>
            </div>
            <span class="font-display font-bold text-sm text-on-error-box tabular-nums shrink-0">
              S/ {{ target.total | number: '1.2-2' }}
            </span>
          </div>
        }

        <div class="space-y-2">
          <div class="flex flex-wrap items-center gap-1.5">
            @for (preset of quickReasons; track preset) {
              <m3-chip
                type="filter"
                [selected]="reason() === preset"
                (action)="reason.set(preset)"
              >
                {{ preset }}
              </m3-chip>
            }
          </div>

          <m3-text-field
            variant="outlined"
            label="Motivo de anulación"
            placeholder="Ej: Devolución, error en método de pago..."
            icon="edit_note"
            [value]="reason()"
            (valueChange)="reason.set($event)"
          />
        </div>

        <div class="rounded-m3-lg bg-surface-low px-3 py-2.5">
          <m3-checkbox
            label="Devolver stock al inventario"
            description="Sumará automáticamente las unidades vendidas al catálogo"
            [checked]="restoreStock()"
            (checkedChange)="restoreStock.set($event)"
          />
        </div>
      </div>

      <div dialog-actions class="flex items-center justify-end gap-2 w-full">
        <m3-button variant="text" size="sm" (action)="closed.emit()">
          Cancelar
        </m3-button>
        <m3-button
          variant="filled"
          size="sm"
          icon="block"
          customClass="!bg-error !text-on-error"
          (action)="submit()"
        >
          Confirmar anulación
        </m3-button>
      </div>
    </m3-dialog>
  `,
})
export class SaleCancelModalComponent {
  readonly isOpen = input.required<boolean>();
  readonly sale = input<Sale | null>(null);
  readonly viewTransitionName = input<string | null>(null);

  readonly confirmed = output<CancelSaleConfirmation>();
  readonly closed = output<void>();

  readonly quickReasons = QUICK_REASONS;
  readonly reason = signal('');
  readonly restoreStock = signal(true);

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
      reason: this.reason().trim() || 'Sin motivo especificado',
      restoreStock: this.restoreStock(),
    });
  }
}
