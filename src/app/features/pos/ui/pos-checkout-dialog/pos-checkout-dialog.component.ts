import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import QRCode from 'qrcode';
import { Client } from '../../../../core/models';
import { SettingsService } from '../../../../core/services/settings.service';
import { M3DialogComponent } from '../../../../shared/components/dialog/dialog.component';
import { M3ButtonComponent } from '../../../../shared/components/button/button.component';
import {
  M3ButtonGroupComponent,
  M3ButtonGroupOption,
} from '../../../../shared/components/button/button-group.component';
import { M3LoadingIndicatorComponent } from '../../../../shared/components/progress/loading-indicator.component';
import { CompletedSaleReceipt, ReceiptDocumentType } from '../../domain/pos-cart.models';
import { QuickPaymentMethod } from '../../application/pos.facade';

export type CheckoutDialogPhase = 'payment' | 'processing' | 'completed';

interface ProcessingSnapshot {
  readonly total: number;
  readonly discountAmount: number;
  readonly clientName: string;
  readonly clientPhone: string;
  readonly channelLabel: string;
  readonly paymentLabel: string;
}

const PAYMENT_GROUP_OPTIONS: M3ButtonGroupOption[] = [
  { id: 'cash', label: 'Efectivo', icon: 'payments' },
  { id: 'yape', label: 'Yape', icon: 'qr_code_scanner' },
  { id: 'plin', label: 'Plin', icon: 'qr_code_2' },
  { id: 'card', label: 'Tarjeta', icon: 'credit_card' },
];

const PAYMENT_LABELS: Record<QuickPaymentMethod, string> = {
  cash: 'Efectivo',
  yape: 'Yape',
  plin: 'Plin',
  card: 'Tarjeta',
};

const DIGITAL_PAYMENT_DESCRIPTIONS: Record<Exclude<QuickPaymentMethod, 'cash'>, string> = {
  yape: 'Confirma el abono instantáneo en tu app Yape antes de emitir el comprobante.',
  plin: 'Confirma la transferencia Plin recibida antes de emitir el comprobante.',
  card: 'Verifica la aprobación en el terminal POS (Visa / Mastercard) antes de emitir.',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 3-Phase Material 3 Expressive Checkout Dialog for Retail POS:
 * 1) Payment Gateway (uniform 440px width, living Login aurora orbs, stable height across all methods)
 * 2) Processing State (frozen amount snapshot — never flashes S/ 0.00 + turbo aurora orbs + 7-polygon indicator)
 * 3) Modern Boutique Receipt (flush celebration aurora header + structured garment voucher + isolated 80mm iframe print)
 */
@Component({
  selector: 'app-pos-checkout-dialog',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    M3DialogComponent,
    M3ButtonComponent,
    M3ButtonGroupComponent,
    M3LoadingIndicatorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <m3-dialog
      [variant]="phase() === 'completed' ? 'basic' : 'expressive'"
      size="sm"
      customClass="pos-checkout-dialog"
      tone="primary"
      [icon]="phase() === 'completed' ? null : 'point_of_sale'"
      [headline]="dialogHeadline()"
      [subtitle]="dialogSubtitle()"
      [showCloseButton]="phase() === 'payment'"
      [open]="isOpen()"
      [managedClose]="true"
      [viewTransitionName]="viewTransitionName()"
      closeLabel="Cancelar cobro"
      (closeRequested)="onDismissRequested()"
    >
      <!-- ════════════════════════════════════════════════════════════
           PHASE 1 & 2: LIVING LOGIN AURORA BANNER (Frozen during processing)
           ════════════════════════════════════════════════════════════ -->
      @if (phase() !== 'completed') {
        <div class="space-y-3.5">
          <!-- Living Monochromatic OKLCH Tonal Aurora Banner -->
          <div
            class="m3-aurora-glow pos-aurora-surface rounded-m3-xl p-4 flex items-center justify-between gap-3"
            [class.pos-aurora-turbo]="phase() === 'processing'"
          >
            <div class="m3-aurora-layer" aria-hidden="true">
              <span class="m3-aurora-orb m3-aurora-orb-1"></span>
              <span class="m3-aurora-orb m3-aurora-orb-2"></span>
              <span class="m3-aurora-orb m3-aurora-orb-3"></span>
            </div>

            <div class="min-w-0 relative z-10">
              <p class="text-[10px] font-bold uppercase tracking-[0.09em] text-muted">
                Monto a liquidar
              </p>
              <p class="text-3xl font-display font-bold text-primary tabular-nums leading-tight mt-0.5">
                S/ {{ displayTotal() | number: '1.2-2' }}
              </p>
              @if (displayDiscountAmount() > 0) {
                <p class="text-[11px] font-semibold text-success mt-0.5 tabular-nums">
                  Ahorro: -S/ {{ displayDiscountAmount() | number: '1.2-2' }}
                </p>
              }
            </div>

            <div class="text-right shrink-0 space-y-0.5 relative z-10">
              <p class="text-xs font-bold text-main truncate max-w-[148px]">
                {{ displayClientName() }}
              </p>
              <p class="text-[11px] text-muted font-mono tabular-nums">
                {{ displayClientPhone() }}
              </p>
              <p class="text-[10px] font-bold uppercase tracking-wider text-primary">
                CANAL: {{ displayChannelLabel() }}
              </p>
            </div>
          </div>

          <!-- PHASE 1: PAYMENT GATEWAY (Zero-shift fade prevents initial scrollbar flash) -->
          @if (phase() === 'payment') {
            <div class="space-y-3 pos-soft-fade">
              <!-- Payment Method Selector -->
              <div class="space-y-1.5">
                <p class="text-[10px] font-bold uppercase tracking-[0.09em] text-muted">
                  Método de pago
                </p>
                <m3-button-group
                  class="block w-full"
                  variant="connected"
                  size="xs"
                  ariaLabel="Método de pago"
                  customClass="pos-gateway-group"
                  [options]="paymentOptions"
                  [value]="[selectedPaymentMethod()]"
                  (selectionChange)="onPaymentGroupChange($event)"
                />
              </div>

              <!-- Uniform-Height Method Detail Panel -->
              <div class="rounded-m3-xl bg-surface p-3.5 border border-outline-sub/45 min-h-[202px] flex flex-col justify-between gap-3">
                @if (selectedPaymentMethod() === 'cash') {
                  <div class="space-y-2.5 pos-soft-fade">
                    <div class="flex items-center justify-between gap-2">
                      <label for="pos-gateway-cash" class="text-xs font-bold text-main">
                        Efectivo recibido
                      </label>
                      <button
                        type="button"
                        (click)="exactCashRequested.emit()"
                        class="text-xs font-semibold text-primary hover:underline focus-ring-m3 rounded-m3-xs px-1 cursor-pointer"
                      >
                        Monto exacto
                      </button>
                    </div>

                    <div class="relative rounded-m3-md border border-outline-sub focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 bg-surface-low/50 px-3 py-2 flex items-center gap-2.5 m3-transition-fast">
                      <span class="material-symbols-rounded text-[19px] text-muted shrink-0" aria-hidden="true">
                        payments
                      </span>
                      <div class="flex-1 min-w-0">
                        <span class="block text-[10px] font-medium text-muted leading-none">
                          Monto entregado por cliente (S/)
                        </span>
                        <input
                          id="pos-gateway-cash"
                          type="number"
                          min="0"
                          step="0.50"
                          inputmode="decimal"
                          [value]="cashReceived() > 0 ? cashReceived() : ''"
                          (input)="onCashInput($any($event.target).value)"
                          [placeholder]="total() | number: '1.2-2'"
                          class="w-full bg-transparent text-base font-display font-bold text-main tabular-nums focus:outline-none mt-1"
                        />
                      </div>
                    </div>

                    <div class="flex flex-wrap items-center gap-1.5">
                      @for (bill of smartCashBills(); track bill) {
                        <button
                          type="button"
                          (click)="billSelected.emit(bill)"
                          class="flex-1 min-w-[58px] py-1.5 px-2 rounded-m3-full border border-outline-sub/70 bg-surface hover:bg-surface-low text-[11px] font-semibold text-main tabular-nums state-layer cursor-pointer m3-transition-fast"
                        >
                          S/ {{ bill }}
                        </button>
                      }
                      <button
                        type="button"
                        (click)="cashDeltaRequested.emit(10)"
                        class="py-1.5 px-2.5 rounded-m3-full bg-primary-box/75 text-on-primary-box hover:bg-primary hover:text-on-primary text-[11px] font-bold tabular-nums cursor-pointer m3-transition-fast"
                      >
                        +10
                      </button>
                      <button
                        type="button"
                        (click)="cashDeltaRequested.emit(20)"
                        class="py-1.5 px-2.5 rounded-m3-full bg-primary-box/75 text-on-primary-box hover:bg-primary hover:text-on-primary text-[11px] font-bold tabular-nums cursor-pointer m3-transition-fast"
                      >
                        +20
                      </button>
                    </div>
                  </div>

                  <div class="pt-2 border-t border-outline-sub/45 flex items-center justify-between gap-2">
                    <span class="text-xs font-medium text-muted">
                      {{ hasCashShortfall() ? 'Monto faltante:' : 'Vuelto a devolver:' }}
                    </span>
                    <span
                      class="inline-flex items-center gap-1 text-base font-display font-bold tabular-nums"
                      [class]="hasCashShortfall() ? 'text-error' : 'text-success'"
                    >
                      <span class="material-symbols-rounded text-[17px]" aria-hidden="true">
                        {{ hasCashShortfall() ? 'error' : 'check_circle' }}
                      </span>
                      <span>
                        S/ {{ (hasCashShortfall() ? cashShortfall() : changeDue()) | number: '1.2-2' }}
                      </span>
                    </span>
                  </div>
                } @else {
                  <!-- Structured Digital / Card Panel (Same density & height as Cash panel!) -->
                  <div class="space-y-3 pos-soft-fade">
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-xs font-bold text-main">
                        Cobro electrónico · {{ activePaymentLabel() }}
                      </span>
                      <span class="px-2 py-0.5 rounded-m3-full bg-primary-box/75 text-on-primary-box text-[10px] font-bold uppercase tracking-wider">
                        Monto exacto
                      </span>
                    </div>

                    <div class="rounded-m3-lg bg-surface-low/80 p-3 flex items-center gap-3">
                      <div class="h-11 w-11 rounded-m3-md bg-primary-box text-on-primary-box grid place-items-center shrink-0">
                        <span class="material-symbols-rounded text-[22px]" aria-hidden="true">
                          {{ activePaymentIcon() }}
                        </span>
                      </div>
                      <p class="text-xs text-muted leading-relaxed">
                        {{ digitalPaymentHint() }}
                      </p>
                    </div>
                  </div>

                  <div class="pt-2 border-t border-outline-sub/45 flex items-center justify-between gap-2">
                    <span class="text-xs font-medium text-muted">Importe a acreditar:</span>
                    <span class="inline-flex items-center gap-1 text-base font-display font-bold text-success tabular-nums">
                      <span class="material-symbols-rounded text-[17px]" aria-hidden="true">verified</span>
                      <span>S/ {{ total() | number: '1.2-2' }}</span>
                    </span>
                  </div>
                }
              </div>
            </div>
          }

          <!-- PHASE 2: TURBO MONOCHROMATIC AURORA PROCESSING -->
          @if (phase() === 'processing') {
            <div class="m3-aurora-glow pos-aurora-surface pos-aurora-turbo rounded-m3-xl px-5 py-7 min-h-[246px] flex flex-col items-center justify-center text-center gap-3 pos-soft-fade">
              <div class="m3-aurora-layer" aria-hidden="true">
                <span class="m3-aurora-orb m3-aurora-orb-1"></span>
                <span class="m3-aurora-orb m3-aurora-orb-2"></span>
                <span class="m3-aurora-orb m3-aurora-orb-3"></span>
              </div>

              <div class="relative z-10 flex flex-col items-center gap-3">
                <m3-loading-indicator
                  size="lg"
                  color="primary"
                  ariaLabel="Procesando cobro y sincronizando inventario"
                />
                <div class="space-y-1">
                  <p class="text-sm font-display font-bold text-main">
                    Procesando cobro y actualizando stock
                  </p>
                  <p class="text-xs text-muted max-w-[280px]">
                    Registrando {{ documentLabel() }} y sincronizando el Dashboard en tiempo real...
                  </p>
                </div>
                <span class="px-3 py-1 rounded-m3-full bg-surface/90 text-xs font-bold text-main tabular-nums shadow-xs">
                  {{ displayPaymentLabel() }} · S/ {{ displayTotal() | number: '1.2-2' }}
                </span>
              </div>
            </div>
          }
        </div>
      }

      <!-- ════════════════════════════════════════════════════════════
           PHASE 3: MODERN BOUTIQUE RECEIPT (Same 440px visual language)
           ════════════════════════════════════════════════════════════ -->
      @if (phase() === 'completed' && completedSale(); as receipt) {
        <div class="space-y-3.5 text-main pos-soft-fade">
          <!-- Celebration Hero Banner (Same Monochromatic Tonal Aurora Language) -->
          <div class="m3-aurora-glow pos-aurora-surface rounded-m3-xl p-4 text-center space-y-1.5">
            <div class="m3-aurora-layer" aria-hidden="true">
              <span class="m3-aurora-orb m3-aurora-orb-1"></span>
              <span class="m3-aurora-orb m3-aurora-orb-2"></span>
              <span class="m3-aurora-orb m3-aurora-orb-3"></span>
            </div>

            <div class="relative z-10 flex flex-col items-center">
              <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-m3-full bg-success-box/90 text-on-success-box text-[11px] font-bold uppercase tracking-wider">
                <span class="material-symbols-rounded text-[15px]" aria-hidden="true">check_circle</span>
                <span>Venta completada</span>
              </div>
              <p class="text-3xl font-display font-bold text-main tabular-nums mt-2 leading-none">
                S/ {{ receipt.total | number: '1.2-2' }}
              </p>
              <div class="flex flex-wrap items-center justify-center gap-1.5 mt-2">
                <span class="px-2.5 py-0.5 rounded-m3-full bg-surface/90 text-[11px] font-bold text-main">
                  {{ receipt.paymentLabel }}
                </span>
                @if (receipt.changeDue > 0) {
                  <span class="px-2.5 py-0.5 rounded-m3-full bg-success-box/90 text-on-success-box text-[11px] font-bold tabular-nums">
                    Vuelto S/ {{ receipt.changeDue | number: '1.2-2' }}
                  </span>
                }
              </div>
            </div>
          </div>

          <!-- Modern Structured Boutique Voucher Card -->
          <div class="rounded-m3-xl bg-surface border border-outline-sub/55 overflow-hidden">
            <div class="px-4 py-3 flex items-center justify-between gap-3 border-b border-dashed border-outline-sub/70">
              <div class="flex items-center gap-2.5 min-w-0">
                <div class="h-8 w-8 rounded-m3-md bg-primary text-on-primary grid place-items-center text-xs font-display font-extrabold shrink-0">
                  DR
                </div>
                <div class="min-w-0">
                  <p class="text-xs font-display font-bold text-main truncate uppercase">
                    {{ settingsService.config()?.businessName || 'DENRAF' }}
                  </p>
                  <p class="text-[10px] text-muted truncate">
                    RUC {{ settingsService.config()?.ruc || '20123456789' }}
                  </p>
                </div>
              </div>

              <div class="text-right shrink-0">
                <span class="inline-block px-2 py-0.5 rounded-m3-xs bg-primary-box/75 text-on-primary-box text-[10px] font-bold uppercase tracking-wider">
                  {{ receipt.documentType === 'boleta' ? 'Boleta' : 'Nota' }}
                </span>
                <p class="text-[11px] font-mono font-bold text-main mt-0.5">
                  {{ receipt.saleNumber }}
                </p>
              </div>
            </div>

            <div class="px-4 py-2 bg-surface-low/60 flex flex-wrap items-center justify-between gap-2 text-[11px] border-b border-outline-sub/40">
              <span class="inline-flex items-center gap-1.5 font-semibold text-main truncate max-w-[190px]">
                <span class="material-symbols-rounded text-[15px] text-primary" aria-hidden="true">person</span>
                <span class="truncate">{{ receipt.clientName }}</span>
              </span>
              <span class="text-muted tabular-nums">
                {{ receipt.channelLabel }} · {{ receipt.createdAt | date: 'dd/MM HH:mm' }}
              </span>
            </div>

            <div class="px-4 py-2.5 space-y-2 max-h-36 overflow-y-auto m3-scrollbar">
              @for (item of receipt.items; track item.product.id + '-' + (item.variant?.id || 'base')) {
                <div class="flex items-start justify-between gap-2.5 text-xs">
                  <div class="flex items-start gap-2 min-w-0">
                    <span class="px-1.5 py-0.5 rounded-m3-xs bg-surface-low text-main text-[10px] font-bold tabular-nums shrink-0">
                      {{ item.quantity }}×
                    </span>
                    <div class="min-w-0">
                      <p class="font-semibold text-main leading-snug truncate">{{ item.product.name }}</p>
                      @if (item.variant) {
                        <p class="text-[10px] text-muted">{{ item.variant.size }} · {{ item.variant.color }}</p>
                      }
                      @if (item.note) {
                        <p class="text-[10px] text-muted italic truncate">{{ item.note }}</p>
                      }
                    </div>
                  </div>
                  <span class="font-bold text-main tabular-nums shrink-0">
                    S/ {{ item.product.price * item.quantity | number: '1.2-2' }}
                  </span>
                </div>
              }
            </div>

            <div class="px-4 py-2.5 border-t border-dashed border-outline-sub/70 space-y-1 text-[11px]">
              @if (receipt.discountAmount > 0) {
                <div class="flex justify-between text-success font-semibold">
                  <span>Descuento ({{ receipt.discountPercent }}%)</span>
                  <span class="tabular-nums">-S/ {{ receipt.discountAmount | number: '1.2-2' }}</span>
                </div>
              }
              <div class="flex justify-between text-muted">
                <span>Op. Gravada</span>
                <span class="tabular-nums">S/ {{ receipt.subtotal | number: '1.2-2' }}</span>
              </div>
              <div class="flex justify-between text-muted">
                <span>IGV ({{ taxPercent() }}%)</span>
                <span class="tabular-nums">S/ {{ receipt.tax | number: '1.2-2' }}</span>
              </div>
              <div class="flex justify-between text-xs font-bold text-main pt-1">
                <span>Recibido ({{ receipt.paymentLabel }})</span>
                <span class="tabular-nums">S/ {{ receipt.amountPaid | number: '1.2-2' }}</span>
              </div>
            </div>

            @if (qrCode()) {
              <div class="px-4 py-2.5 bg-surface-low/60 border-t border-outline-sub/40 flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <p class="text-[10px] font-bold uppercase tracking-wider text-muted">
                    Comprobante verificado
                  </p>
                  <p class="text-[11px] text-muted truncate">
                    {{ settingsService.config()?.address || 'Jr. La Moda 123, Huancayo' }}
                  </p>
                </div>
                <div class="bg-white p-1 rounded-m3-xs shrink-0">
                  <img [src]="qrCode()" alt="QR comprobante" class="w-12 h-12" />
                </div>
              </div>
            }
          </div>
        </div>
      }

      <!-- ════════════════════════════════════════════════════════════
           DIALOG FOOTER ACTIONS (Per Phase)
           ════════════════════════════════════════════════════════════ -->
      <div dialog-actions class="flex items-center justify-center sm:justify-end gap-2 w-full">
        @if (phase() === 'payment') {
          <m3-button variant="text" size="sm" (action)="onDismissRequested()">
            Cancelar
          </m3-button>
          <m3-button
            variant="filled"
            size="sm"
            icon="check_circle"
            [morph]="true"
            [disabled]="hasCashShortfall() || total() <= 0"
            (action)="onConfirm()"
          >
            Confirmar y emitir
          </m3-button>
        } @else if (phase() === 'processing') {
          <m3-button variant="text" size="sm" [disabled]="true">Cancelar</m3-button>
          <m3-button variant="filled" size="sm" [loading]="true" [disabled]="true">
            Emitiendo comprobante...
          </m3-button>
        } @else if (phase() === 'completed') {
          <m3-button variant="tonal" size="sm" icon="print" (action)="printReceipt()">
            Imprimir
          </m3-button>
          @if (completedSale()?.clientPhone) {
            <m3-button variant="tonal" size="sm" icon="chat" (action)="sendReceiptWhatsApp()">
              WhatsApp
            </m3-button>
          }
          <m3-button variant="filled" size="sm" icon="shopping_cart" [morph]="true" (action)="onNewSale()">
            Nueva venta
          </m3-button>
        }
      </div>
    </m3-dialog>
  `,
  styles: [
    `
      :host ::ng-deep dialog.m3-dialog.pos-checkout-dialog {
        width: min(444px, calc(100vw - 1.5rem));
        border: none;
      }

      :host ::ng-deep dialog.m3-dialog.pos-checkout-dialog .m3-dialog-body {
        scrollbar-gutter: auto;
      }

      :host ::ng-deep .pos-gateway-group {
        display: flex;
        width: 100%;
      }

      :host ::ng-deep .pos-gateway-group > .m3-group-item {
        flex: 1 1 0%;
        justify-content: center;
      }

      @keyframes posSoftFade {
        from {
          opacity: 0;
        }
        to {
          opacity: 1;
        }
      }

      .pos-soft-fade {
        animation: posSoftFade var(--md-sys-motion-duration-short4, 200ms)
          var(--md-sys-motion-easing-standard, cubic-bezier(0.2, 0, 0, 1)) both;
      }

      /* Monochromatic OKLCH Tonal Aurora (Single --seed-hue with light/mid/deep tonal variants) */
      .pos-aurora-surface {
        background-color: var(--md-sys-color-surface-container-low);
        background-image: linear-gradient(
          135deg,
          color-mix(in oklch, var(--md-sys-color-primary-container) 78%, var(--md-sys-color-surface)) 0%,
          color-mix(in oklch, var(--md-sys-color-primary-container) 42%, var(--md-sys-color-surface-container-low)) 55%,
          color-mix(in oklch, var(--md-sys-color-primary-container) 68%, var(--md-sys-color-surface-container)) 100%
        );
        --m3-aurora-opacity-low: 0.62;
        --m3-aurora-opacity-high: 0.90;
      }

      .pos-aurora-surface .m3-aurora-layer {
        filter: saturate(1.1);
      }

      .pos-aurora-surface .m3-aurora-orb-1 {
        --m3-orb-color: oklch(68% 0.17 var(--seed-hue) / 0.42);
      }

      .pos-aurora-surface .m3-aurora-orb-2 {
        --m3-orb-color: oklch(80% 0.12 var(--seed-hue) / 0.36);
      }

      .pos-aurora-surface .m3-aurora-orb-3 {
        --m3-orb-color: oklch(54% 0.15 var(--seed-hue) / 0.28);
      }

      /* Turbo Aurora Speed during payment processing */
      .pos-aurora-turbo {
        --m3-aurora-opacity-low: 0.78;
        --m3-aurora-opacity-high: 0.98;
      }

      .pos-aurora-turbo .m3-aurora-orb-1 {
        animation-duration: 2.1s !important;
      }

      .pos-aurora-turbo .m3-aurora-orb-2 {
        animation-duration: 2.6s !important;
      }

      .pos-aurora-turbo .m3-aurora-orb-3 {
        animation-duration: 3.1s !important;
      }
    `,
  ],
})
export class PosCheckoutDialogComponent {
  readonly settingsService = inject(SettingsService);

  readonly isOpen = input.required<boolean>();
  readonly phase = input<CheckoutDialogPhase>('payment');
  readonly viewTransitionName = input<string | null>(null);
  readonly receiptType = input<ReceiptDocumentType>('nota');
  readonly channelLabel = input<string>('Tienda');
  readonly selectedClient = input<Client | null>(null);
  readonly total = input<number>(0);
  readonly discountAmount = input<number>(0);
  readonly selectedPaymentMethod = input<QuickPaymentMethod>('cash');
  readonly cashReceived = input<number>(0);
  readonly changeDue = input<number>(0);
  readonly smartCashBills = input<readonly number[]>([20, 50, 100]);
  readonly completedSale = input<CompletedSaleReceipt | null>(null);

  readonly paymentMethodSelected = output<QuickPaymentMethod>();
  readonly cashReceivedChanged = output<number>();
  readonly exactCashRequested = output<void>();
  readonly billSelected = output<number>();
  readonly cashDeltaRequested = output<number>();
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();
  readonly newSaleRequested = output<void>();
  readonly printed = output<void>();
  readonly whatsappSent = output<void>();

  readonly paymentOptions = PAYMENT_GROUP_OPTIONS;
  readonly qrCode = signal<string>('');
  private readonly frozenSnapshot = signal<ProcessingSnapshot | null>(null);

  readonly taxPercent = computed(() => this.settingsService.config()?.taxPercent || 18);

  readonly documentLabel = computed(() =>
    this.receiptType() === 'boleta' ? 'Boleta de Venta' : 'Nota de Venta'
  );

  readonly dialogHeadline = computed(() => {
    if (this.phase() === 'completed') return '';
    return this.documentLabel();
  });

  readonly dialogSubtitle = computed(() => {
    if (this.phase() === 'processing') return 'Registrando venta y actualizando inventario';
    if (this.phase() === 'payment') return 'Pasarela de cobro';
    return null;
  });

  readonly activePaymentLabel = computed(() => PAYMENT_LABELS[this.selectedPaymentMethod()]);

  readonly activePaymentIcon = computed(() => {
    const m = this.selectedPaymentMethod();
    return PAYMENT_GROUP_OPTIONS.find((o) => o.id === m)?.icon ?? 'payments';
  });

  readonly digitalPaymentHint = computed(() => {
    const m = this.selectedPaymentMethod();
    if (m === 'cash') return '';
    return DIGITAL_PAYMENT_DESCRIPTIONS[m];
  });

  // Display values stay frozen during 'processing' even after cart clears in finalizeCheckout()
  readonly displayTotal = computed(() =>
    this.phase() === 'processing' ? (this.frozenSnapshot()?.total ?? this.total()) : this.total()
  );

  readonly displayDiscountAmount = computed(() =>
    this.phase() === 'processing'
      ? (this.frozenSnapshot()?.discountAmount ?? this.discountAmount())
      : this.discountAmount()
  );

  readonly displayClientName = computed(() =>
    this.phase() === 'processing'
      ? (this.frozenSnapshot()?.clientName ?? 'Clientes Varios')
      : (this.selectedClient()?.name || 'Clientes Varios')
  );

  readonly displayClientPhone = computed(() =>
    this.phase() === 'processing'
      ? (this.frozenSnapshot()?.clientPhone ?? 'Sin teléfono')
      : (this.selectedClient()?.phone || 'Sin teléfono')
  );

  readonly displayChannelLabel = computed(() =>
    this.phase() === 'processing'
      ? (this.frozenSnapshot()?.channelLabel ?? this.channelLabel())
      : this.channelLabel()
  );

  readonly displayPaymentLabel = computed(() =>
    this.phase() === 'processing'
      ? (this.frozenSnapshot()?.paymentLabel ?? this.activePaymentLabel())
      : this.activePaymentLabel()
  );

  readonly cashShortfall = computed(() => {
    if (this.selectedPaymentMethod() !== 'cash') return 0;
    const received = this.cashReceived();
    if (received <= 0) return 0;
    return received < this.total() ? Math.round((this.total() - received) * 100) / 100 : 0;
  });

  readonly hasCashShortfall = computed(() => this.cashShortfall() > 0.005);

  constructor() {
    effect(() => {
      const currentPhase = this.phase();
      if (currentPhase === 'payment') {
        this.frozenSnapshot.set(null);
      }
      const receipt = this.completedSale();
      if (currentPhase === 'completed' && receipt) {
        void this.generateQr(receipt);
      }
    });
  }

  onPaymentGroupChange(selection: string[]): void {
    const first = selection[0] as QuickPaymentMethod | undefined;
    if (first) {
      this.paymentMethodSelected.emit(first);
    }
  }

  onCashInput(raw: string): void {
    const parsed = Number.parseFloat(raw);
    this.cashReceivedChanged.emit(Number.isFinite(parsed) && parsed > 0 ? parsed : 0);
  }

  onDismissRequested(): void {
    if (this.phase() === 'processing') return;
    if (this.phase() === 'completed') {
      this.newSaleRequested.emit();
      return;
    }
    this.cancelled.emit();
  }

  onConfirm(): void {
    if (this.phase() !== 'payment' || this.hasCashShortfall() || this.total() <= 0) return;
    // Freeze displayed figures BEFORE parent clears cart so Phase 2 never flashes S/ 0.00
    this.frozenSnapshot.set({
      total: this.total(),
      discountAmount: this.discountAmount(),
      clientName: this.selectedClient()?.name || 'Clientes Varios',
      clientPhone: this.selectedClient()?.phone || 'Sin teléfono',
      channelLabel: this.channelLabel(),
      paymentLabel: this.activePaymentLabel(),
    });
    this.confirmed.emit();
  }

  onNewSale(): void {
    this.frozenSnapshot.set(null);
    this.newSaleRequested.emit();
  }

  /**
   * Prints a clean standalone 80mm thermal receipt via an isolated iframe so native <dialog>
   * Top Layer overflow/clipping never cuts off the receipt in Chrome/Edge/Firefox PDF or thermal print.
   */
  printReceipt(): void {
    const receipt = this.completedSale();
    if (!receipt || typeof document === 'undefined') return;

    const businessName = escapeHtml(this.settingsService.config()?.businessName || 'DENRAF');
    const ruc = escapeHtml(this.settingsService.config()?.ruc || '20123456789');
    const address = escapeHtml(this.settingsService.config()?.address || 'Jr. La Moda 123, Huancayo');
    const docTitle =
      receipt.documentType === 'boleta'
        ? 'BOLETA DE VENTA ELECTRÓNICA'
        : 'NOTA DE VENTA COMERCIAL';
    const dateStr = receipt.createdAt.toLocaleString('es-PE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    const itemsHtml = receipt.items
      .map((item) => {
        const lineTotal = (item.product.price * item.quantity).toFixed(2);
        const variantLine = item.variant
          ? `<div class="sub">${escapeHtml(item.variant.size)} · ${escapeHtml(item.variant.color)}</div>`
          : '';
        const noteLine = item.note ? `<div class="sub italic">Nota: ${escapeHtml(item.note)}</div>` : '';
        return `
          <tr>
            <td class="qty">${item.quantity}x</td>
            <td class="desc">${escapeHtml(item.product.name)}${variantLine}${noteLine}</td>
            <td class="amt">S/ ${lineTotal}</td>
          </tr>`;
      })
      .join('');

    const discountRow =
      receipt.discountAmount > 0
        ? `<div class="row"><span>Descuento (${receipt.discountPercent}%)</span><span>-S/ ${receipt.discountAmount.toFixed(2)}</span></div>`
        : '';

    const changeRow =
      receipt.changeDue > 0
        ? `<div class="row bold"><span>Vuelto</span><span>S/ ${receipt.changeDue.toFixed(2)}</span></div>`
        : '';

    const qrBlock = this.qrCode()
      ? `<div class="qr"><img src="${this.qrCode()}" alt="QR" /></div>`
      : '';

    const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(receipt.saleNumber)}</title>
  <style>
    @page { size: 80mm auto; margin: 4mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0 auto;
      padding: 8px 6px;
      width: 72mm;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      color: #111;
      background: #fff;
      font-size: 11px;
      line-height: 1.4;
    }
    .center { text-align: center; }
    .brand { font-size: 14px; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; }
    .doc { font-size: 11px; font-weight: 700; margin-top: 6px; }
    .num { font-family: ui-monospace, monospace; font-size: 12px; font-weight: 700; margin-top: 2px; }
    .muted { color: #555; font-size: 10px; }
    .divider { border-top: 1px dashed #999; margin: 8px 0; }
    .row { display: flex; justify-content: space-between; gap: 8px; margin: 2px 0; }
    .bold { font-weight: 700; }
    .total { font-size: 14px; font-weight: 800; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; }
    td { vertical-align: top; padding: 3px 0; }
    .qty { width: 24px; font-weight: 700; }
    .desc { padding-right: 6px; }
    .amt { text-align: right; font-weight: 600; white-space: nowrap; }
    .sub { font-size: 9.5px; color: #555; }
    .italic { font-style: italic; }
    .qr { text-align: center; margin-top: 10px; }
    .qr img { width: 84px; height: 84px; }
    .thanks { text-align: center; font-size: 10px; font-weight: 600; margin-top: 6px; }
  </style>
</head>
<body>
  <div class="center">
    <div class="brand">${businessName}</div>
    <div class="muted">R.U.C. ${ruc}</div>
    <div class="muted">${address}</div>
    <div class="doc">${docTitle}</div>
    <div class="num">${escapeHtml(receipt.saleNumber)}</div>
  </div>
  <div class="divider"></div>
  <div class="row"><span>Fecha: ${escapeHtml(dateStr)}</span><span>Caja: 01</span></div>
  <div class="row"><span>Cliente: ${escapeHtml(receipt.clientName)}</span><span>Canal: ${escapeHtml(receipt.channelLabel)}</span></div>
  ${receipt.clientPhone ? `<div class="muted">Tel: ${escapeHtml(receipt.clientPhone)}</div>` : ''}
  <div class="divider"></div>
  <table>
    <tbody>${itemsHtml}</tbody>
  </table>
  <div class="divider"></div>
  ${discountRow}
  <div class="row"><span>Op. Gravada</span><span>S/ ${receipt.subtotal.toFixed(2)}</span></div>
  <div class="row"><span>I.G.V. (${this.taxPercent()}%)</span><span>S/ ${receipt.tax.toFixed(2)}</span></div>
  <div class="row total"><span>TOTAL A PAGAR</span><span>S/ ${receipt.total.toFixed(2)}</span></div>
  <div class="divider"></div>
  <div class="row"><span>Forma de pago</span><span class="bold">${escapeHtml(receipt.paymentLabel)}</span></div>
  <div class="row"><span>Importe recibido</span><span>S/ ${receipt.amountPaid.toFixed(2)}</span></div>
  ${changeRow}
  ${qrBlock}
  <div class="thanks">¡Gracias por su compra!</div>
</body>
</html>`;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentDocument || iframe.contentWindow?.document;
    const frameWin = iframe.contentWindow;
    if (!frameDoc || !frameWin) {
      iframe.remove();
      return;
    }

    frameDoc.open();
    frameDoc.write(html);
    frameDoc.close();

    const cleanup = () => {
      setTimeout(() => iframe.remove(), 300);
    };

    frameWin.onafterprint = cleanup;
    setTimeout(() => {
      frameWin.focus();
      frameWin.print();
      this.printed.emit();
      setTimeout(() => {
        if (document.body.contains(iframe)) iframe.remove();
      }, 60_000);
    }, 150);
  }

  sendReceiptWhatsApp(): void {
    const receipt = this.completedSale();
    if (!receipt?.clientPhone) return;

    const businessName = this.settingsService.config()?.businessName || 'DENRAF';
    const address = this.settingsService.config()?.address || 'Jr. La Moda 123, Huancayo';

    let message = `Hola *${receipt.clientName}*, gracias por tu compra en *${businessName}*.\n\n`;
    message += `Comprobante: *${receipt.saleNumber}*\n`;
    message += `Fecha: ${receipt.createdAt.toLocaleDateString('es-PE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })}\n\n*Detalle:*\n`;

    for (const item of receipt.items) {
      const lineTotal = (item.product.price * item.quantity).toFixed(2);
      const variant = item.variant ? ` (${item.variant.size} - ${item.variant.color})` : '';
      message += `• ${item.quantity}x ${item.product.name}${variant} — S/ ${lineTotal}\n`;
    }

    if (receipt.discountAmount > 0) {
      message += `\nDescuento (${receipt.discountPercent}%): -S/ ${receipt.discountAmount.toFixed(2)}\n`;
    }
    message += `Op. Gravada: S/ ${receipt.subtotal.toFixed(2)}\n`;
    message += `IGV (${this.taxPercent()}%): S/ ${receipt.tax.toFixed(2)}\n`;
    message += `*TOTAL: S/ ${receipt.total.toFixed(2)}*\n`;
    message += `Pago: ${receipt.paymentLabel}\n`;
    if (receipt.changeDue > 0) {
      message += `Vuelto: S/ ${receipt.changeDue.toFixed(2)}\n`;
    }
    message += `\n_${address}_`;

    const cleanPhone = receipt.clientPhone.replace(/\D/g, '');
    window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`, '_blank');
    this.whatsappSent.emit();
  }

  private async generateQr(receipt: CompletedSaleReceipt): Promise<void> {
    try {
      const businessName = this.settingsService.config()?.businessName || 'DENRAF';
      const content = `${businessName} ${receipt.saleNumber}\nTotal: S/${receipt.total.toFixed(2)}\n${receipt.items.length} items`;
      const url = await QRCode.toDataURL(content, {
        width: 136,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#000000', light: '#ffffff' },
      });
      this.qrCode.set(url);
    } catch (error) {
      console.error('Error generando QR:', error);
    }
  }
}
