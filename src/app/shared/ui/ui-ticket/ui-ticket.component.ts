import {
  Component,
  Input,
  Output,
  EventEmitter,
  OnChanges,
  SimpleChanges,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import QRCode from 'qrcode';
import { SettingsService } from '../../../core/services/settings.service';
import { M3DialogComponent } from '../../components/dialog/dialog.component';
import { M3ButtonComponent } from '../../components/button/button.component';

export interface CartItem {
  product: {
    id: string;
    name: string;
    price: number;
    category?: string;
  };
  quantity: number;
  variant?: {
    id: string;
    size: string;
    color: string;
  };
}

export type TicketDialogMode = 'checkout' | 'reprint';

@Component({
  selector: 'app-ui-ticket',
  standalone: true,
  imports: [CommonModule, M3DialogComponent, M3ButtonComponent],
  template: `
    <m3-dialog
      variant="expressive"
      size="sm"
      tone="primary"
      icon="receipt_long"
      [headline]="mode === 'checkout' ? 'Confirmar nota de venta' : 'Recibo de venta'"
      [subtitle]="'#' + ticketNumber.toString().padStart(6, '0') + ' · ' + (date | date: 'dd/MM HH:mm')"
      [open]="isOpen"
      [managedClose]="true"
      [closeLabel]="mode === 'checkout' ? 'Cancelar venta' : 'Cerrar recibo'"
      (closeRequested)="onDismissRequested()"
    >
      <div class="ticket-printable space-y-4">
        <!-- Business Header -->
        <div class="text-center pb-3 border-b border-dashed border-outline-sub">
          @if (settingsService.config()?.logoUrl) {
            <img
              [src]="settingsService.config()?.logoUrl"
              alt="Logo"
              class="mx-auto h-11 w-11 rounded-m3-md object-contain bg-surface-low p-0.5 mb-2"
            />
          } @else {
            <div
              class="mx-auto h-10 w-10 rounded-m3-md bg-primary text-on-primary grid place-items-center text-lg font-display font-bold mb-2"
            >
              {{ businessInitial }}
            </div>
          }
          <h3 class="text-sm font-display font-bold text-main uppercase tracking-wider">
            {{ settingsService.config()?.businessName || 'DENRAF' }}
          </h3>
          <p class="text-[11px] text-muted mt-0.5">
            RUC: {{ settingsService.config()?.ruc || '20123456789' }}
          </p>
          <p class="text-[11px] text-muted">
            {{ settingsService.config()?.address || 'Jr. La Moda 123, Huancayo' }}
          </p>
          @if (settingsService.config()?.phone) {
            <p class="text-[11px] text-muted">Tel: {{ settingsService.config()?.phone }}</p>
          }
        </div>

        <!-- Client Block -->
        @if (clientName && clientName !== 'Cliente') {
          <div class="px-3.5 py-2.5 rounded-m3-lg bg-surface-high/60 flex items-center gap-2.5">
            <span class="material-symbols-rounded text-[18px] text-muted shrink-0" aria-hidden="true">
              person
            </span>
            <div class="min-w-0">
              <p class="text-xs font-semibold text-main truncate">{{ clientName }}</p>
              @if (clientPhone) {
                <p class="text-[11px] text-muted truncate">{{ clientPhone }}</p>
              }
            </div>
          </div>
        }

        <!-- Line Items (tracked by product + variant so distinct variants never collide) -->
        <div class="space-y-2.5 max-h-52 overflow-y-auto m3-scrollbar pr-1">
          @for (item of items; track item.product.id + '-' + (item.variant?.id || 'base')) {
            <div
              class="flex justify-between items-start gap-3 py-1.5 border-b border-dashed border-outline-sub/60 last:border-0"
            >
              <div class="flex items-start gap-2.5 min-w-0">
                <span
                  class="px-1.5 py-0.5 rounded-m3-xs bg-surface-high text-main text-[11px] font-bold tabular-nums shrink-0"
                >
                  {{ item.quantity }}×
                </span>
                <div class="min-w-0">
                  <p class="text-xs font-semibold text-main leading-snug">
                    {{ item.product.name }}
                  </p>
                  @if (item.variant) {
                    <p class="text-[10px] text-muted mt-0.5">
                      {{ item.variant.size }} · {{ item.variant.color }}
                    </p>
                  } @else if (item.product.category) {
                    <p class="text-[10px] text-muted mt-0.5">{{ item.product.category }}</p>
                  }
                </div>
              </div>

              <span class="text-xs font-bold text-main tabular-nums shrink-0">
                S/ {{ item.product.price * item.quantity | number: '1.2-2' }}
              </span>
            </div>
          }
        </div>

        <!-- Totals & Payment Breakdown -->
        <div class="pt-3 border-t border-dashed border-outline-sub space-y-1.5">
          <div class="flex justify-between text-xs text-muted">
            <span>Subtotal neto</span>
            <span class="tabular-nums">S/ {{ subtotal | number: '1.2-2' }}</span>
          </div>
          <div class="flex justify-between text-xs text-muted">
            <span>IGV ({{ settingsService.config()?.taxPercent ?? 18 }}%)</span>
            <span class="tabular-nums">S/ {{ tax | number: '1.2-2' }}</span>
          </div>
          <div class="flex justify-between items-center text-lg font-display font-bold text-main pt-1.5">
            <span>Total</span>
            <span class="tabular-nums">S/ {{ total | number: '1.2-2' }}</span>
          </div>

          @if (paymentMethod) {
            <div class="mt-2.5 p-3 rounded-m3-lg bg-surface-high/60 space-y-1.5">
              <div class="flex items-center justify-between text-xs">
                <span class="text-muted font-medium">Método de pago</span>
                <span
                  class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-m3-full bg-primary-box text-on-primary-box text-[11px] font-bold"
                >
                  <span class="material-symbols-rounded text-[14px]" aria-hidden="true">
                    {{ paymentIcon }}
                  </span>
                  {{ paymentMethod }}
                </span>
              </div>

              @if (amountPaid > 0 && paymentMethod === 'Efectivo') {
                <div class="flex justify-between text-xs text-muted">
                  <span>Recibido</span>
                  <span class="font-semibold text-main tabular-nums">
                    S/ {{ amountPaid | number: '1.2-2' }}
                  </span>
                </div>
              }

              @if (change > 0 && paymentMethod === 'Efectivo') {
                <div class="flex justify-between text-xs font-bold pt-1 border-t border-outline-sub/50">
                  <span class="text-main">Vuelto</span>
                  <span class="text-success tabular-nums">S/ {{ change | number: '1.2-2' }}</span>
                </div>
              }
            </div>
          }
        </div>

        <!-- QR Verification -->
        @if (qrCode()) {
          <div class="pt-1 text-center flex flex-col items-center">
            <div class="bg-white p-2 rounded-m3-md inline-block">
              <img [src]="qrCode()" alt="Código QR del comprobante" class="w-20 h-20" />
            </div>
            <p class="text-[10px] font-semibold text-muted tracking-wide mt-2">
              {{ settingsService.config()?.ticketFooterMessage || 'Gracias por su preferencia' }}
            </p>
          </div>
        }
      </div>

      <div dialog-actions-start class="flex items-center gap-1.5 no-print">
        <m3-button
          [iconOnly]="true"
          variant="tonal"
          size="sm"
          icon="print"
          ariaLabel="Imprimir recibo"
          [disabled]="submitting"
          (action)="printTicket()"
        />
        <m3-button
          [iconOnly]="true"
          variant="tonal"
          size="sm"
          icon="chat"
          ariaLabel="Enviar recibo por WhatsApp"
          [disabled]="!clientPhone || submitting"
          (action)="sendToWhatsApp()"
        />
      </div>

      <div dialog-actions class="flex items-center gap-2 no-print">
        @if (mode === 'checkout') {
          <m3-button
            variant="text"
            size="sm"
            [disabled]="submitting"
            (action)="cancel()"
          >
            Cancelar
          </m3-button>
          <m3-button
            variant="filled"
            size="sm"
            icon="done_all"
            [loading]="submitting"
            [disabled]="submitting"
            (action)="confirm()"
          >
            Confirmar venta
          </m3-button>
        } @else {
          <m3-button variant="filled" size="sm" (action)="confirm()">
            Cerrar
          </m3-button>
        }
      </div>
    </m3-dialog>
  `,
  styles: [
    `
      @media print {
        body * {
          visibility: hidden;
        }

        .ticket-printable,
        .ticket-printable * {
          visibility: visible;
        }

        .ticket-printable {
          position: fixed;
          left: 0;
          top: 0;
          width: 80mm;
          padding: 4mm;
          background: #fff !important;
          color: #000 !important;
        }

        .no-print,
        .no-print * {
          display: none !important;
        }

        @page {
          margin: 0;
          size: 80mm auto;
        }
      }
    `,
  ],
})
export class UiTicketComponent implements OnChanges {
  @Input() isOpen = false;
  @Input() mode: TicketDialogMode = 'reprint';
  @Input() submitting = false;
  @Input() items: CartItem[] = [];
  @Input() total = 0;
  @Input() clientName = 'Cliente';
  @Input() clientPhone = '';
  @Input() ticketNumber = 1;
  @Input() paymentMethod = '';
  @Input() amountPaid = 0;

  @Output() closeTicket = new EventEmitter<void>();
  @Output() cancelTicket = new EventEmitter<void>();
  @Output() ticketPrinted = new EventEmitter<void>();
  @Output() ticketSent = new EventEmitter<void>();

  readonly settingsService = inject(SettingsService);
  readonly qrCode = signal<string>('');

  date = new Date();

  get businessInitial(): string {
    const name = this.settingsService.config()?.businessName?.trim() || 'D';
    return name.charAt(0).toUpperCase();
  }

  get paymentIcon(): string {
    if (this.paymentMethod === 'Efectivo') return 'payments';
    if (this.paymentMethod === 'Tarjeta') return 'credit_card';
    return 'qr_code_scanner';
  }

  get taxRate(): number {
    return (this.settingsService.config()?.taxPercent ?? 18) / 100;
  }

  get subtotal(): number {
    return this.total / (1 + this.taxRate);
  }

  get tax(): number {
    return this.total - this.subtotal;
  }

  get change(): number {
    return Math.max(0, this.amountPaid - this.total);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['isOpen'] && this.isOpen) {
      this.date = new Date();
      void this.generateQRCode();
    }
  }

  onDismissRequested(): void {
    if (this.submitting) return;
    if (this.mode === 'checkout') {
      this.cancel();
    } else {
      this.confirm();
    }
  }

  confirm(): void {
    if (this.submitting) return;
    this.closeTicket.emit();
  }

  cancel(): void {
    if (this.submitting) return;
    this.cancelTicket.emit();
  }

  printTicket(): void {
    setTimeout(() => {
      window.print();
      this.ticketPrinted.emit();
    }, 100);
  }

  sendToWhatsApp(): void {
    if (!this.clientPhone) return;

    const businessName = this.settingsService.config()?.businessName || 'DENRAF';
    const address = this.settingsService.config()?.address || 'Jr. La Moda 123, Huancayo';
    const taxPercent = this.settingsService.config()?.taxPercent ?? 18;

    let message = `Hola *${this.clientName}*, gracias por tu compra en *${businessName}*.\n\n`;
    message += `Ticket #${this.ticketNumber.toString().padStart(6, '0')}\n`;
    message += `Fecha: ${this.date.toLocaleDateString('es-PE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })}\n\n`;

    message += `*Detalle de compra:*\n`;
    this.items.forEach((item) => {
      const itemTotal = (item.product.price * item.quantity).toFixed(2);
      const variantText = item.variant ? ` (${item.variant.size} - ${item.variant.color})` : '';
      message += `• ${item.quantity}x ${item.product.name}${variantText} — S/ ${itemTotal}\n`;
    });

    message += `\nSubtotal: S/ ${this.subtotal.toFixed(2)}\n`;
    message += `IGV (${taxPercent}%): S/ ${this.tax.toFixed(2)}\n`;
    message += `*TOTAL: S/ ${this.total.toFixed(2)}*\n`;

    if (this.paymentMethod) {
      message += `Pago: ${this.paymentMethod}\n`;
      if (this.paymentMethod === 'Efectivo' && this.amountPaid > 0) {
        message += `Recibido: S/ ${this.amountPaid.toFixed(2)}\n`;
        if (this.change > 0) {
          message += `Vuelto: S/ ${this.change.toFixed(2)}\n`;
        }
      }
    }

    message += `\n_${address}_`;

    const cleanPhone = this.clientPhone.replace(/\D/g, '');
    const url = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
    window.open(url, '_blank');
    this.ticketSent.emit();
  }

  private async generateQRCode(): Promise<void> {
    try {
      const ticketId = this.ticketNumber.toString().padStart(6, '0');
      const businessName = this.settingsService.config()?.businessName || 'DENRAF';
      const qrContent = `${businessName} #${ticketId}\nTotal: S/${this.total.toFixed(2)}\n${this.items.length} items`;

      const dataUrl = await QRCode.toDataURL(qrContent, {
        width: 150,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#000000',
          light: '#ffffff',
        },
      });
      this.qrCode.set(dataUrl);
    } catch (error) {
      console.error('Error generando QR:', error);
    }
  }
}
