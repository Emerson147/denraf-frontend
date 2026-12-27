import {
  Component,
  ChangeDetectionStrategy,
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
import { Sale } from '../../../../core/models';
import { SettingsService } from '../../../../core/services/settings.service';
import { printThermalReceipt } from '../../../../core/utils/thermal-receipt-printer';
import { M3DialogComponent } from '../../../../shared/components/dialog/dialog.component';
import { M3ButtonComponent } from '../../../../shared/components/button/button.component';
import {
  formatPaymentMethodLabel,
  formatSaleAuditClipboard,
  formatSpanishDate,
  formatSpanishTime,
  getPaymentMethodIcon,
  isSaleCancelled,
  parseSaleNotesMetadata,
  resolveSaleStatusBadge,
} from '../../domain/sales.rules';

/**
 * Boutique M3 Expressive Sale Receipt & Audit Dialog.
 * Uses variant="basic" + showCloseButton="false" + customClass="sale-detail-dialog" so there is
 * zero empty top header, a single close trigger inside the aurora hero, and real parsed channel/cash lines.
 */
@Component({
  selector: 'app-sale-detail-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, M3DialogComponent, M3ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host ::ng-deep dialog.m3-dialog.sale-detail-dialog {
        width: min(444px, calc(100vw - 1.5rem));
        border: none;
      }

      :host ::ng-deep dialog.m3-dialog.sale-detail-dialog .m3-dialog-body {
        scrollbar-gutter: auto;
      }

      @keyframes saleSoftFade {
        from {
          opacity: 0;
        }
        to {
          opacity: 1;
        }
      }

      .sale-soft-fade {
        animation: saleSoftFade var(--md-sys-motion-duration-short4, 200ms)
          var(--md-sys-motion-easing-standard, cubic-bezier(0.2, 0, 0, 1)) both;
      }
    `,
  ],
  template: `
    <m3-dialog
      variant="basic"
      size="sm"
      [open]="!!sale()"
      [managedClose]="true"
      [showCloseButton]="false"
      [viewTransitionName]="viewTransitionName()"
      customClass="sale-detail-dialog"
      [headline]="''"
      (closeRequested)="closed.emit()"
    >
      @if (sale(); as currentSale) {
        @let meta = metadata();
        <div class="space-y-3.5 sale-soft-fade">
          <!-- Solid M3 Expressive Status Banner (Zero Glassy Aurora) -->
          <div
            class="relative rounded-m3-xl p-5 text-center border"
            [class]="cancelled()
              ? 'bg-error-box/40 border-error/20'
              : 'bg-primary-box/45 border-primary/15'"
          >
            <div class="absolute top-2.5 right-2.5 z-20">
              <m3-button
                [iconOnly]="true"
                variant="text"
                size="sm"
                icon="close"
                ariaLabel="Cerrar comprobante"
                (action)="closed.emit()"
              />
            </div>

            <div class="flex flex-col items-center gap-1.5">
              <span
                class="inline-flex items-center gap-1.5 px-3 py-1 rounded-m3-full text-[11px] font-bold uppercase tracking-wider"
                [class]="statusBadge().class"
              >
                <span class="material-symbols-rounded text-[15px]" aria-hidden="true">
                  {{ cancelled() ? 'block' : (currentSale.status === 'pending' ? 'schedule' : 'check_circle') }}
                </span>
                <span>{{ statusBadge().label }}</span>
              </span>

              <p
                class="text-3xl font-display font-bold tabular-nums leading-none mt-1"
                [class]="cancelled() ? 'text-error line-through opacity-80' : 'text-main'"
              >
                S/ {{ currentSale.total | number: '1.2-2' }}
              </p>

              <div class="flex flex-wrap items-center justify-center gap-1.5 mt-0.5">
                <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-m3-full bg-surface text-[11px] font-semibold text-main border border-outline-sub/40">
                  <span class="material-symbols-rounded text-[14px] text-primary" aria-hidden="true">
                    {{ paymentIcon(currentSale.paymentMethod) }}
                  </span>
                  <span>{{ paymentLabel(currentSale.paymentMethod) }}</span>
                </span>
                <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-m3-full bg-surface text-[11px] font-semibold text-muted border border-outline-sub/40">
                  <span>{{ meta.channelLabel }}</span>
                </span>
              </div>
            </div>
          </div>

          <!-- Modern Boutique Receipt Body -->
          <div class="rounded-m3-xl bg-surface border border-outline-sub/55 p-4 space-y-3">
            <!-- Business + Copyable Sale Number -->
            <div class="flex items-start justify-between gap-3 pb-3 border-b border-outline-sub/45">
              <div class="flex items-center gap-2.5 min-w-0">
                @if (settingsService.config()?.logoUrl) {
                  <img
                    [src]="settingsService.config()?.logoUrl"
                    alt="Logo"
                    class="h-9 w-9 rounded-m3-md object-contain bg-surface-low p-0.5 shrink-0"
                  />
                } @else {
                  <div class="h-9 w-9 rounded-m3-md bg-primary text-on-primary font-display font-bold text-xs grid place-items-center shrink-0">
                    DR
                  </div>
                }
                <div class="min-w-0">
                  <p class="text-xs font-display font-bold uppercase tracking-wide text-main truncate">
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
                <button
                  type="button"
                  (click)="copyAuditSummary(currentSale)"
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-m3-xs bg-primary-box/70 hover:bg-primary-box text-on-primary-box text-[10px] font-bold uppercase m3-transition-fast cursor-pointer"
                  title="Copiar resumen contable completo"
                >
                  <span class="material-symbols-rounded text-[12px]" aria-hidden="true">
                    {{ copied() ? 'check' : 'content_copy' }}
                  </span>
                  <span>{{ copied() ? 'Copiado' : (meta.documentLabel || 'Copiar') }}</span>
                </button>
                <p class="text-xs font-mono font-bold text-main mt-0.5">{{ currentSale.saleNumber }}</p>
              </div>
            </div>

            <!-- Client, Vendor & Spanish Timestamp -->
            <div class="grid grid-cols-2 gap-2 text-[11px] pb-2.5 border-b border-outline-sub/35">
              <div class="min-w-0">
                <p class="text-[10px] font-semibold uppercase tracking-wider text-muted">Cliente</p>
                <p class="font-semibold text-main truncate mt-0.5">
                  {{ currentSale.customer?.name || 'Clientes Varios' }}
                </p>
                @if (currentSale.customer?.phone) {
                  <p class="text-[10px] text-muted tabular-nums">{{ currentSale.customer?.phone }}</p>
                }
              </div>
              <div class="text-right min-w-0">
                <p class="text-[10px] font-semibold uppercase tracking-wider text-muted">Fecha y atención</p>
                <p class="font-semibold text-main tabular-nums mt-0.5">
                  {{ formatDate(currentSale.date) }} · {{ formatTime(currentSale.date) }}
                </p>
                <p class="text-[10px] text-muted truncate">Por {{ vendorName() }}</p>
              </div>
            </div>

            <!-- Sold Garments -->
            <div class="space-y-2 max-h-44 overflow-y-auto m3-scrollbar pr-0.5">
              @for (item of currentSale.items; track item.productId + (item.variantId || '') + $index) {
                <div class="flex items-start justify-between gap-2 text-xs">
                  <div class="flex items-start gap-2 min-w-0">
                    <span class="font-bold text-primary tabular-nums shrink-0">{{ item.quantity }}×</span>
                    <div class="min-w-0">
                      <p class="font-medium text-main leading-snug truncate">{{ item.productName }}</p>
                      <p class="text-[10px] text-muted truncate">
                        S/ {{ item.unitPrice | number: '1.2-2' }} c/u
                        @if (item.size) {
                          <span> · Talla {{ item.size }}</span>
                        }
                        @if (item.color) {
                          <span> · {{ item.color }}</span>
                        }
                      </p>
                    </div>
                  </div>
                  <span class="font-semibold text-main tabular-nums shrink-0">
                    S/ {{ (item.subtotal || item.unitPrice * item.quantity) | number: '1.2-2' }}
                  </span>
                </div>
              }
            </div>

            @if (meta.cancellationReason) {
              <div class="rounded-m3-md bg-error-box/45 text-on-error-box px-3 py-2 text-[11px]">
                <span class="font-bold">Motivo anulación:</span> {{ meta.cancellationReason }}
              </div>
            }

            @if (meta.cleanNote) {
              <div class="rounded-m3-md bg-surface-low px-3 py-2 text-[11px] text-muted">
                <span class="font-semibold text-main">Nota:</span> {{ meta.cleanNote }}
              </div>
            }

            <!-- Fiscal Breakdown -->
            <div class="pt-2.5 border-t border-dashed border-outline-sub/60 space-y-1 text-[11px]">
              @if (currentSale.discount > 0) {
                <div class="flex justify-between text-success font-semibold">
                  <span>Descuento aplicado</span>
                  <span class="tabular-nums">-S/ {{ currentSale.discount | number: '1.2-2' }}</span>
                </div>
              }
              <div class="flex justify-between text-muted">
                <span>Op. Gravada</span>
                <span class="tabular-nums">S/ {{ currentSale.subtotal | number: '1.2-2' }}</span>
              </div>
              <div class="flex justify-between text-muted">
                <span>IGV ({{ taxPercent() }}%)</span>
                <span class="tabular-nums">S/ {{ currentSale.tax | number: '1.2-2' }}</span>
              </div>
              <div class="flex justify-between text-main font-bold text-xs pt-1.5 border-t border-outline-sub/35">
                <span>Total {{ cancelled() ? '(Anulado)' : 'pagado' }}</span>
                <span
                  class="tabular-nums"
                  [class.line-through]="cancelled()"
                  [class.text-error]="cancelled()"
                >
                  S/ {{ currentSale.total | number: '1.2-2' }}
                </span>
              </div>
              @if (meta.amountPaid !== undefined) {
                <div class="flex justify-between text-muted pt-1">
                  <span>Recibido ({{ paymentLabel(currentSale.paymentMethod) }})</span>
                  <span class="tabular-nums">S/ {{ meta.amountPaid | number: '1.2-2' }}</span>
                </div>
              }
              @if (meta.changeDue && meta.changeDue > 0) {
                <div class="flex justify-between text-success font-semibold">
                  <span>Vuelto entregado</span>
                  <span class="tabular-nums">S/ {{ meta.changeDue | number: '1.2-2' }}</span>
                </div>
              }
            </div>

            <!-- QR Verification Footer -->
            @if (qrCode()) {
              <div class="flex items-start justify-between gap-3 pt-2.5 border-t border-outline-sub/35">
                <div class="min-w-0 flex-1 space-y-0.5">
                  <p class="text-[10px] font-bold uppercase tracking-wider text-muted">
                    Registro verificado
                  </p>
                  <p class="text-[10px] text-muted leading-snug">
                    {{ settingsService.config()?.address || 'Jr. La Moda 123, Huancayo' }}
                  </p>
                  @if (settingsService.config()?.ticketFooterMessage) {
                    <p class="text-[10px] text-muted/90 leading-snug break-words pt-0.5">
                      {{ settingsService.config()?.ticketFooterMessage }}
                    </p>
                  }
                </div>
                <img
                  [src]="qrCode()"
                  alt="Código QR del comprobante"
                  class="h-12 w-12 rounded-m3-sm bg-white p-1 shrink-0"
                />
              </div>
            }
          </div>

          @if (showQuickWhatsAppInput()) {
            <div class="rounded-m3-lg bg-surface-low border border-outline-sub/55 p-2.5 flex items-center gap-2 sale-soft-fade">
              <span class="material-symbols-rounded text-[18px] text-primary shrink-0" aria-hidden="true">chat</span>
              <input
                type="tel"
                inputmode="tel"
                placeholder="Celular del cliente (opcional)"
                [ngModel]="quickWhatsAppPhone()"
                (ngModelChange)="quickWhatsAppPhone.set($event)"
                (keydown.enter)="sendWhatsApp(currentSale, quickWhatsAppPhone())"
                aria-label="Número de WhatsApp del cliente"
                class="flex-1 min-w-0 bg-transparent text-xs font-medium text-main placeholder:text-muted focus:outline-none tabular-nums"
              />
              <button
                type="button"
                (click)="sendWhatsApp(currentSale, quickWhatsAppPhone())"
                class="px-3 py-1 rounded-m3-full bg-primary text-on-primary text-[11px] font-bold cursor-pointer hover:opacity-95 m3-transition-fast shrink-0"
              >
                Enviar
              </button>
            </div>
          }
        </div>
      }

      <div dialog-actions class="flex items-center justify-between gap-1.5 sm:gap-2 w-full">
        @if (sale(); as currentSale) {
          <div class="shrink-0">
            @if (canCancel() && currentSale.status === 'completed') {
              <div class="sm:hidden">
                <m3-button
                  variant="text"
                  size="sm"
                  [iconOnly]="true"
                  icon="block"
                  customClass="!text-error"
                  ariaLabel="Anular venta"
                  (action)="cancelRequested.emit(currentSale)"
                />
              </div>
              <div class="hidden sm:block">
                <m3-button
                  variant="text"
                  size="sm"
                  icon="block"
                  customClass="!text-error"
                  (action)="cancelRequested.emit(currentSale)"
                >
                  Anular
                </m3-button>
              </div>
            }
          </div>

          <div class="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <m3-button variant="tonal" size="sm" icon="print" (action)="printThermal(currentSale)">
              Imprimir
            </m3-button>
            <div class="sm:hidden">
              <m3-button
                variant="tonal"
                size="sm"
                [iconOnly]="true"
                icon="chat"
                ariaLabel="Enviar por WhatsApp"
                (action)="onWhatsAppAction(currentSale)"
              />
            </div>
            <div class="hidden sm:block">
              <m3-button variant="tonal" size="sm" icon="chat" (action)="onWhatsAppAction(currentSale)">
                WhatsApp
              </m3-button>
            </div>
            <m3-button variant="filled" size="sm" (action)="closed.emit()">
              Listo
            </m3-button>
          </div>
        }
      </div>
    </m3-dialog>
  `,
})
export class SaleDetailModalComponent {
  readonly settingsService = inject(SettingsService);

  readonly sale = input<Sale | null>(null);
  readonly vendorName = input<string>('Sistema');
  readonly canCancel = input<boolean>(true);
  readonly viewTransitionName = input<string | null>(null);

  readonly closed = output<void>();
  readonly printRequested = output<Sale>();
  readonly cancelRequested = output<Sale>();

  readonly qrCode = signal<string>('');
  readonly showQuickWhatsAppInput = signal<boolean>(false);
  readonly quickWhatsAppPhone = signal<string>('');
  readonly copied = signal(false);
  readonly taxPercent = computed(() => this.settingsService.config()?.taxPercent ?? 18);
  readonly cancelled = computed(() => isSaleCancelled(this.sale()?.status));
  readonly statusBadge = computed(() => resolveSaleStatusBadge(this.sale()?.status || 'completed'));
  readonly metadata = computed(() =>
    this.sale()
      ? parseSaleNotesMetadata(this.sale()!)
      : { channelKey: 'tienda' as const, channelLabel: 'Tienda', cleanNote: '' }
  );

  constructor() {
    effect(() => {
      const current = this.sale();
      this.copied.set(false);
      this.showQuickWhatsAppInput.set(false);
      this.quickWhatsAppPhone.set('');
      if (current) {
        this.generateQr(current);
      } else {
        this.qrCode.set('');
      }
    });
  }

  formatDate(date: Date | string): string {
    return formatSpanishDate(date);
  }

  formatTime(date: Date | string): string {
    return formatSpanishTime(date);
  }

  paymentLabel(method: string): string {
    return formatPaymentMethodLabel(method);
  }

  paymentIcon(method: string): string {
    return getPaymentMethodIcon(method);
  }

  copyAuditSummary(sale: Sale): void {
    const text = formatSaleAuditClipboard(sale, this.vendorName(), this.taxPercent());
    navigator?.clipboard?.writeText(text).catch(() => {});
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1800);
  }

  printThermal(sale: Sale): void {
    const config = this.settingsService.config();
    const meta = parseSaleNotesMetadata(sale);
    const isBoleta = meta.documentLabel?.toLowerCase().includes('boleta');
    printThermalReceipt(
      {
        businessName: config?.businessName || 'DENRAF',
        ruc: config?.ruc || '20123456789',
        address: config?.address || 'Jr. La Moda 123, Huancayo',
        businessPhone: config?.phone || undefined,
        logoUrl: config?.logoUrl || undefined,
        footerMessage: config?.ticketFooterMessage || undefined,
        documentTitle: isBoleta ? 'BOLETA DE VENTA ELECTRÓNICA' : 'NOTA DE VENTA COMERCIAL',
        saleNumber: sale.saleNumber,
        createdAt: new Date(sale.date),
        clientName: sale.customer?.name || 'Clientes Varios',
        clientPhone: sale.customer?.phone || undefined,
        channelLabel: meta.channelLabel,
        cashierName: this.vendorName(),
        items: sale.items.map((item) => ({
          name: item.productName,
          quantity: item.quantity,
          lineTotal: item.subtotal || item.unitPrice * item.quantity,
          variantLabel: [item.size, item.color].filter(Boolean).join(' · ') || undefined,
        })),
        discountAmount: sale.discount,
        subtotal: sale.subtotal,
        tax: sale.tax,
        taxPercent: this.taxPercent(),
        total: sale.total,
        paymentLabel: this.paymentLabel(sale.paymentMethod),
        amountPaid: meta.amountPaid,
        changeDue: meta.changeDue,
        qrDataUrl: this.qrCode() || undefined,
        statusBanner: isSaleCancelled(sale.status) ? 'ANULADA' : undefined,
      },
      () => this.printRequested.emit(sale)
    );
  }

  onWhatsAppAction(sale: Sale): void {
    if (sale.customer?.phone) {
      this.sendWhatsApp(sale, sale.customer.phone);
    } else {
      this.showQuickWhatsAppInput.update((open) => !open);
    }
  }

  sendWhatsApp(sale: Sale, overridePhone?: string): void {
    const businessName = this.settingsService.config()?.businessName || 'DENRAF';
    const address = this.settingsService.config()?.address || 'Jr. La Moda 123, Huancayo';
    const dateStr = `${this.formatDate(sale.date)} ${this.formatTime(sale.date)}`;

    let message = `Hola *${sale.customer?.name || 'Cliente'}*, te compartimos tu comprobante de *${businessName}*.\n\n`;
    message += `Comprobante: *${sale.saleNumber}*\n`;
    message += `Fecha: ${dateStr}\n\n*Detalle:*\n`;
    for (const item of sale.items) {
      const variant = [item.size, item.color].filter(Boolean).join(' - ');
      const lineTotal = (item.subtotal || item.unitPrice * item.quantity).toFixed(2);
      message += `• ${item.quantity}x ${item.productName}${variant ? ` (${variant})` : ''} — S/ ${lineTotal}\n`;
    }
    if (sale.discount > 0) {
      message += `\nDescuento: -S/ ${sale.discount.toFixed(2)}\n`;
    }
    message += `Op. Gravada: S/ ${sale.subtotal.toFixed(2)}\n`;
    message += `IGV (${this.taxPercent()}%): S/ ${sale.tax.toFixed(2)}\n`;
    message += `*TOTAL: S/ ${sale.total.toFixed(2)}*\n`;
    message += `Pago: ${this.paymentLabel(sale.paymentMethod)}\n\n_${address}_`;

    const cleanPhone = (overridePhone ?? sale.customer?.phone ?? '').replace(/\D/g, '');
    const waUrl = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`
      : `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(waUrl, '_blank');
    this.showQuickWhatsAppInput.set(false);
  }

  private async generateQr(sale: Sale): Promise<void> {
    try {
      const businessName = this.settingsService.config()?.businessName || 'DENRAF';
      const content = `${businessName} ${sale.saleNumber}\nTotal: S/${sale.total.toFixed(2)}\n${sale.items.length} items`;
      const url = await QRCode.toDataURL(content, {
        width: 136,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#000000', light: '#ffffff' },
      });
      this.qrCode.set(url);
    } catch {
      this.qrCode.set('');
    }
  }
}
