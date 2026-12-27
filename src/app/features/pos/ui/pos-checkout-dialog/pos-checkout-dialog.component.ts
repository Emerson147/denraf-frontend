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
import { printThermalReceipt } from '../../../../core/utils/thermal-receipt-printer';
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
           PHASE 1 & 2: SOLID M3 EXPRESSIVE TONAL BANNER (Frozen during processing)
           ════════════════════════════════════════════════════════════ -->
      @if (phase() !== 'completed') {
        <div class="space-y-3.5">
          <!-- Crisp Solid M3 Expressive Tonal Summary Card -->
          <div
            class="rounded-m3-xl bg-primary-box/45 border border-primary/15 p-4 flex items-center justify-between gap-3"
          >
            <div class="min-w-0">
              <p class="text-[11px] font-semibold text-muted">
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

            <div class="text-right shrink-0 space-y-0.5">
              <p class="text-xs font-bold text-main truncate max-w-[148px]">
                {{ displayClientName() }}
              </p>
              <p class="text-[11px] text-muted tabular-nums">
                {{ displayClientPhone() }}
              </p>
              <p class="text-[11px] font-semibold text-primary">
                {{ displayChannelLabel() }}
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
                          (keydown.enter)="onConfirm()"
                          [placeholder]="total() | number: '1.2-2'"
                          class="w-full bg-transparent text-base font-display font-bold text-main tabular-nums focus:outline-none mt-1"
                        />
                      </div>
                    </div>

                    <div class="flex flex-wrap items-center gap-1.5">
                      @for (bill of smartCashBills(); track $index) {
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

                    @if (digitalQrDetails(); as wallet) {
                      <div class="rounded-m3-lg bg-surface-low/80 p-3 flex items-center gap-3">
                        @if (wallet.qrUrl) {
                          <div class="bg-white p-1.5 rounded-m3-md shrink-0 border border-outline-sub/40">
                            <img [src]="wallet.qrUrl" [alt]="'QR ' + wallet.label" class="w-20 h-20 object-contain" />
                          </div>
                        } @else {
                          <div class="h-11 w-11 rounded-m3-md bg-primary-box text-on-primary-box grid place-items-center shrink-0">
                            <span class="material-symbols-rounded text-[22px]" aria-hidden="true">
                              {{ activePaymentIcon() }}
                            </span>
                          </div>
                        }
                        <div class="min-w-0 flex-1 space-y-1">
                          <p class="text-xs text-muted leading-relaxed">
                            {{ digitalPaymentHint() }}
                          </p>
                          @if (wallet.phone) {
                            <div class="flex items-center gap-2 pt-0.5">
                              <span class="font-mono text-xs font-bold text-main">{{ wallet.phone }}</span>
                              <button
                                type="button"
                                (click)="copyWalletPhone(wallet.phone)"
                                class="text-[11px] font-bold text-primary hover:underline cursor-pointer"
                              >
                                {{ copiedWalletPhone() ? 'Copiado' : 'Copiar' }}
                              </button>
                            </div>
                          }
                        </div>
                      </div>
                    } @else {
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
                    }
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

          <!-- PHASE 2: SOLID M3 PROCESSING STATE -->
          @if (phase() === 'processing') {
            <div class="rounded-m3-xl bg-surface-low border border-outline-sub/45 px-5 py-7 min-h-[246px] flex flex-col items-center justify-center text-center gap-3 pos-soft-fade">
              <div class="flex flex-col items-center gap-3">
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
                    Registrando {{ documentLabel() }} y sincronizando en tiempo real...
                  </p>
                </div>
                <span class="px-3 py-1 rounded-m3-full bg-surface text-xs font-bold text-main tabular-nums border border-outline-sub/40">
                  {{ displayPaymentLabel() }} · S/ {{ displayTotal() | number: '1.2-2' }}
                </span>
              </div>
            </div>
          }
        </div>
      }

      <!-- ════════════════════════════════════════════════════════════
           PHASE 3: MODERN BOUTIQUE RECEIPT (Solid M3 Expressive)
           ════════════════════════════════════════════════════════════ -->
      @if (phase() === 'completed' && completedSale(); as receipt) {
        <div class="space-y-3 text-main pos-soft-fade">
          <!-- Solid M3 Expressive Success Banner -->
          <div class="rounded-m3-xl bg-success-box/40 border border-success/20 p-4 text-center space-y-1.5">
            <div class="flex flex-col items-center">
              <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-m3-full bg-success-box text-on-success-box text-[11px] font-bold tracking-wide">
                <span class="material-symbols-rounded text-[15px]" aria-hidden="true">check_circle</span>
                <span>Venta completada</span>
              </div>
              <p class="text-3xl font-display font-bold text-main tabular-nums mt-2 leading-none">
                S/ {{ receipt.total | number: '1.2-2' }}
              </p>
              <div class="flex flex-wrap items-center justify-center gap-1.5 mt-2">
                <span class="px-2.5 py-0.5 rounded-m3-full bg-surface text-[11px] font-bold text-main border border-outline-sub/40">
                  {{ receipt.paymentLabel }}
                </span>
                @if (receipt.changeDue > 0) {
                  <span class="px-2.5 py-0.5 rounded-m3-full bg-success-box text-on-success-box text-[11px] font-bold tabular-nums">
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
                @if (settingsService.config()?.logoUrl) {
                  <img
                    [src]="settingsService.config()?.logoUrl"
                    alt="Logo"
                    class="h-8 w-8 rounded-m3-md object-contain bg-surface-low p-0.5 shrink-0"
                  />
                } @else {
                  <div class="h-8 w-8 rounded-m3-md bg-primary text-on-primary grid place-items-center text-xs font-display font-extrabold shrink-0">
                    DR
                  </div>
                }
                <div class="min-w-0">
                  <p class="text-xs font-display font-bold text-main truncate uppercase">
                    {{ settingsService.config()?.businessName || 'DENRAF' }}
                  </p>
                  <p class="text-[10px] text-muted truncate">
                    RUC {{ settingsService.config()?.ruc || '20123456789' }}
                    @if (settingsService.config()?.phone) {
                      <span> · {{ settingsService.config()?.phone }}</span>
                    }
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

            <div class="px-4 py-2 bg-surface-low/60 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] border-b border-outline-sub/40">
              <span class="inline-flex items-center gap-1.5 font-semibold text-main truncate max-w-[185px]">
                <span class="material-symbols-rounded text-[15px] text-primary" aria-hidden="true">person</span>
                <span class="truncate">{{ receipt.clientName }}</span>
              </span>
              <span class="text-muted tabular-nums">
                {{ receipt.channelLabel }} · {{ receipt.createdAt | date: 'dd/MM HH:mm' }}
              </span>
              @if (receipt.cashierName) {
                <span class="w-full text-[10px] text-muted">
                  Atendió: <strong class="font-semibold text-main">{{ receipt.cashierName }}</strong>
                </span>
              }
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
                <span>{{ taxPercent() > 0 ? 'IGV (' + taxPercent() + '%)' : 'Exonerado (0%)' }}</span>
                <span class="tabular-nums">S/ {{ receipt.tax | number: '1.2-2' }}</span>
              </div>
              <div class="flex justify-between text-xs font-bold text-main pt-1 border-t border-outline-sub/35">
                <span>Total</span>
                <span class="tabular-nums">S/ {{ receipt.total | number: '1.2-2' }}</span>
              </div>
              <div class="flex justify-between text-muted">
                <span>Recibido ({{ receipt.paymentLabel }})</span>
                <span class="tabular-nums">S/ {{ receipt.amountPaid | number: '1.2-2' }}</span>
              </div>
              @if (receipt.changeDue > 0) {
                <div class="flex justify-between text-success font-semibold">
                  <span>Vuelto</span>
                  <span class="tabular-nums">S/ {{ receipt.changeDue | number: '1.2-2' }}</span>
                </div>
              }
            </div>

            @if (qrCode()) {
              <div class="px-4 py-2.5 bg-surface-low/60 border-t border-outline-sub/40 flex items-start justify-between gap-3">
                <div class="min-w-0 flex-1 space-y-0.5">
                  <p class="text-[10px] font-bold uppercase tracking-wider text-muted">
                    Comprobante verificado
                  </p>
                  <p class="text-[11px] text-muted leading-snug">
                    {{ settingsService.config()?.address || 'Jr. La Moda 123, Huancayo' }}
                  </p>
                  @if (settingsService.config()?.ticketFooterMessage) {
                    <p class="text-[10px] text-muted/90 leading-snug break-words pt-0.5">
                      {{ settingsService.config()?.ticketFooterMessage }}
                    </p>
                  }
                </div>
                <div class="bg-white p-1 rounded-m3-xs shrink-0">
                  <img [src]="qrCode()" alt="QR comprobante" class="w-12 h-12" />
                </div>
              </div>
            }
          </div>

          <!-- Inline Quick WhatsApp Phone Strip for Walk-in Customers -->
          @if (showQuickWhatsAppInput()) {
            <div class="rounded-m3-lg bg-surface-low border border-outline-sub/55 p-2.5 flex items-center gap-2 pos-soft-fade">
              <span class="material-symbols-rounded text-[18px] text-primary shrink-0" aria-hidden="true">chat</span>
              <input
                type="tel"
                inputmode="tel"
                placeholder="Celular del cliente (opcional)"
                [ngModel]="quickWhatsAppPhone()"
                (ngModelChange)="quickWhatsAppPhone.set($event)"
                (keydown.enter)="sendReceiptWhatsApp(quickWhatsAppPhone())"
                aria-label="Número de WhatsApp del cliente"
                class="flex-1 min-w-0 bg-transparent text-xs font-medium text-main placeholder:text-muted focus:outline-none tabular-nums"
              />
              <button
                type="button"
                (click)="sendReceiptWhatsApp(quickWhatsAppPhone())"
                class="px-3 py-1 rounded-m3-full bg-primary text-on-primary text-[11px] font-bold cursor-pointer hover:opacity-95 m3-transition-fast shrink-0"
              >
                Enviar
              </button>
            </div>
          }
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
          <m3-button variant="tonal" size="sm" icon="chat" (action)="onWhatsAppAction()">
            WhatsApp
          </m3-button>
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
  readonly copiedWalletPhone = signal<boolean>(false);
  readonly showQuickWhatsAppInput = signal<boolean>(false);
  readonly quickWhatsAppPhone = signal<string>('');
  private readonly frozenSnapshot = signal<ProcessingSnapshot | null>(null);
  private lastAutoPrintedSaleNumber: string | null = null;

  readonly taxPercent = computed(() => this.settingsService.config()?.taxPercent ?? 18);

  readonly digitalQrDetails = computed(() => {
    const method = this.selectedPaymentMethod();
    const cfg = this.settingsService.config();
    if (method === 'yape' && (cfg?.yapeQrUrl || cfg?.yapePhone)) {
      return { label: 'Yape', qrUrl: cfg.yapeQrUrl?.trim() || '', phone: cfg.yapePhone?.trim() || '' };
    }
    if (method === 'plin' && (cfg?.plinQrUrl || cfg?.plinPhone)) {
      return { label: 'Plin', qrUrl: cfg.plinQrUrl?.trim() || '', phone: cfg.plinPhone?.trim() || '' };
    }
    return null;
  });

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
        this.showQuickWhatsAppInput.set(false);
        this.quickWhatsAppPhone.set('');
      }
      const receipt = this.completedSale();
      if (currentPhase === 'completed' && receipt) {
        void this.generateQr(receipt);
        if (
          this.settingsService.config()?.autoPrint &&
          receipt.saleNumber &&
          this.lastAutoPrintedSaleNumber !== receipt.saleNumber
        ) {
          this.lastAutoPrintedSaleNumber = receipt.saleNumber;
          setTimeout(() => this.printReceipt(), 260);
        }
      }
    });
  }

  copyWalletPhone(phone: string): void {
    navigator?.clipboard?.writeText(phone).catch(() => {});
    this.copiedWalletPhone.set(true);
    setTimeout(() => this.copiedWalletPhone.set(false), 1800);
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

    const config = this.settingsService.config();
    printThermalReceipt(
      {
        businessName: config?.businessName || 'DENRAF',
        ruc: config?.ruc || '20123456789',
        address: config?.address || 'Jr. La Moda 123, Huancayo',
        businessPhone: config?.phone || undefined,
        logoUrl: config?.logoUrl || undefined,
        footerMessage: config?.ticketFooterMessage || undefined,
        documentTitle:
          receipt.documentType === 'boleta'
            ? 'BOLETA DE VENTA ELECTRÓNICA'
            : 'NOTA DE VENTA COMERCIAL',
        saleNumber: receipt.saleNumber,
        createdAt: receipt.createdAt,
        clientName: receipt.clientName,
        clientPhone: receipt.clientPhone || undefined,
        channelLabel: receipt.channelLabel,
        cashierName: receipt.cashierName || undefined,
        items: receipt.items.map((item) => ({
          name: item.product.name,
          quantity: item.quantity,
          lineTotal: item.product.price * item.quantity,
          variantLabel: item.variant ? `${item.variant.size} · ${item.variant.color}` : undefined,
          note: item.note || undefined,
        })),
        discountAmount: receipt.discountAmount,
        discountLabel: `Descuento (${receipt.discountPercent}%)`,
        subtotal: receipt.subtotal,
        tax: receipt.tax,
        taxPercent: this.taxPercent(),
        total: receipt.total,
        paymentLabel: receipt.paymentLabel,
        amountPaid: receipt.amountPaid,
        changeDue: receipt.changeDue,
        qrDataUrl: this.qrCode() || undefined,
      },
      () => this.printed.emit()
    );
  }

  onWhatsAppAction(): void {
    const receipt = this.completedSale();
    if (!receipt) return;
    if (receipt.clientPhone) {
      this.sendReceiptWhatsApp(receipt.clientPhone);
    } else {
      this.showQuickWhatsAppInput.update((open) => !open);
    }
  }

  sendReceiptWhatsApp(overridePhone?: string): void {
    const receipt = this.completedSale();
    if (!receipt) return;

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

    const rawPhone = (overridePhone ?? receipt.clientPhone ?? '').replace(/\D/g, '');
    const waUrl = rawPhone
      ? `https://wa.me/${rawPhone}?text=${encodeURIComponent(message)}`
      : `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(waUrl, '_blank');
    this.showQuickWhatsAppInput.set(false);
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
