import { Injectable, computed, inject, signal } from '@angular/core';
import { Client, Product, ProductVariant, VentaRequest } from '../../../core/models';
import { SalesService } from '../../../core/services/sales.service';
import { ProductService } from '../../../core/services/product.service';
import { BackendAuthService } from '../../../core/services/backend-auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { LoggerService } from '../../../core/services/logger.service';
import { ClientService } from '../../../core/services/client.service';
import { SettingsService } from '../../../core/services/settings.service';
import { calculateTaxBreakdown } from '../../../core/domain/money.rules';
import {
  CartItem,
  CompletedSaleReceipt,
  ReceiptDocumentType,
  SaleType,
} from '../domain/pos-cart.models';
import {
  addCartItem,
  calculateCartTotals,
  detectSaleTypeByDay,
  filterPosProducts,
  findProductByBarcode,
  removeCartItem,
  resolvePaymentMethodType,
  updateCartItemQuantity,
} from '../domain/pos-cart.rules';

export type QuickPaymentMethod = 'cash' | 'yape' | 'plin' | 'card';
export type PosChannel = 'tienda' | 'feria' | 'envio';

const PAYMENT_LABELS: Record<QuickPaymentMethod, string> = {
  cash: 'Efectivo',
  yape: 'Yape',
  plin: 'Plin',
  card: 'Tarjeta',
};

const CHANNEL_LABELS: Record<PosChannel, string> = {
  tienda: 'Tienda',
  feria: 'Feria',
  envio: 'Envío',
};

function initialChannelFromDay(): PosChannel {
  return detectSaleTypeByDay() === 'tienda' ? 'tienda' : 'feria';
}

/**
 * Application Facade for the POS vertical slice.
 * Coordinates reactive signals, domain rules, and checkout side-effects cleanly outside the view component.
 */
@Injectable()
export class PosFacade {
  private salesService = inject(SalesService);
  private productService = inject(ProductService);
  private toastService = inject(ToastService);
  private authService = inject(BackendAuthService);
  private logger = inject(LoggerService);
  private clientService = inject(ClientService);
  private settingsService = inject(SettingsService);

  // Core POS state
  readonly cart = signal<CartItem[]>([]);
  readonly searchQuery = signal('');
  readonly selectedCategory = signal<string | null>(null);
  readonly selectedClient = signal<Client | null>(null);
  readonly clientSearchQuery = signal('');
  readonly saleType = signal<SaleType>(detectSaleTypeByDay());
  readonly channel = signal<PosChannel>(initialChannelFromDay());
  readonly receiptType = signal<ReceiptDocumentType>('nota');
  readonly discountPercent = signal<number>(0);
  readonly selectedPaymentMethod = signal<QuickPaymentMethod>('cash');
  readonly cashReceived = signal<number>(0);
  readonly isSubmitting = signal<boolean>(false);
  readonly lastCompletedSale = signal<CompletedSaleReceipt | null>(null);

  // Checkout state
  currentTicketNumber = 4031;
  clientName = 'Clientes Varios';
  clientPhone = '';
  paymentMethod = '';
  amountPaid = 0;
  discount = 0;

  // Catalog & loading signals
  readonly products = this.productService.products;
  readonly loading = computed(() => this.productService.isLoading());

  readonly categories = computed(() => {
    const cats = new Set(this.products().map((p) => p.category).filter(Boolean));
    return Array.from(cats);
  });

  readonly filteredProducts = computed(() =>
    filterPosProducts(this.products(), this.selectedCategory(), this.searchQuery())
  );

  readonly cartQuantitiesByProduct = computed(() => {
    const counts = new Map<string, number>();
    for (const item of this.cart()) {
      counts.set(item.product.id, (counts.get(item.product.id) ?? 0) + item.quantity);
    }
    return counts;
  });

  readonly cartQuantitiesByVariant = computed(() => {
    const counts = new Map<string, number>();
    for (const item of this.cart()) {
      if (item.variant?.id) {
        counts.set(item.variant.id, (counts.get(item.variant.id) ?? 0) + item.quantity);
      }
    }
    return counts;
  });

  readonly totalUnits = computed(() =>
    this.cart().reduce((sum, item) => sum + item.quantity, 0)
  );

  readonly channelLabel = computed(() => CHANNEL_LABELS[this.channel()]);

  readonly suggestedClients = computed(() => {
    const q = this.clientSearchQuery().toLowerCase().trim();
    if (!q) return [];
    return this.clientService
      .clients()
      .filter((c) => c.name.toLowerCase().includes(q) || c.phone.includes(q))
      .slice(0, 5);
  });

  // Financial totals (IGV-inclusive from SettingsService, after discount)
  readonly rawTotals = computed(() =>
    calculateCartTotals(this.cart(), this.settingsService.taxRate)
  );
  readonly grossTotal = computed(() => this.rawTotals().total);
  readonly discountAmount = computed(() => {
    const pct = this.discountPercent();
    if (pct <= 0) return 0;
    return Math.round(this.grossTotal() * (pct / 100) * 100) / 100;
  });
  readonly netTotals = computed(() => {
    const net = Math.max(0, Math.round((this.grossTotal() - this.discountAmount()) * 100) / 100);
    return calculateTaxBreakdown(net, this.settingsService.taxRate);
  });
  readonly totals = this.netTotals;
  readonly total = computed(() => this.netTotals().total);
  readonly subtotal = computed(() => this.netTotals().subtotal);
  readonly tax = computed(() => this.netTotals().tax);
  readonly changeDue = computed(() => {
    if (this.selectedPaymentMethod() !== 'cash') return 0;
    const received = this.cashReceived();
    return received > this.total() ? Math.round((received - this.total()) * 100) / 100 : 0;
  });

  /**
   * Generates up to 3 practical cash amounts strictly greater than the current total
   * (e.g. for S/ 220 -> [230, 250, 300]; for S/ 35 -> [40, 50, 100]).
   */
  readonly smartCashBills = computed<number[]>(() => {
    const t = this.total();
    if (t <= 0) return [20, 50, 100];

    const candidates = new Set<number>();
    const standardDenoms = [10, 20, 50, 100, 200];
    for (const denom of standardDenoms) {
      if (denom > t) candidates.add(denom);
    }

    const nextTen = Math.ceil((t + 0.01) / 10) * 10;
    const nextFifty = Math.ceil((t + 0.01) / 50) * 50;
    const nextHundred = Math.ceil((t + 0.01) / 100) * 100;
    candidates.add(nextTen);
    candidates.add(nextFifty);
    candidates.add(nextHundred);

    return Array.from(candidates)
      .filter((amount) => amount > t)
      .sort((a, b) => a - b)
      .slice(0, 3);
  });

  // Daily stats read from full loaded sales dataset (allSales)
  readonly todaySales = computed(() => {
    const today = new Date().toDateString();
    return this.salesService
      .allSales()
      .filter((s) => new Date(s.date).toDateString() === today && s.status !== 'cancelled');
  });

  readonly dailyRevenue = computed(() =>
    this.todaySales().reduce((sum, s) => sum + s.total, 0)
  );

  getRemainingProductStock(product: Product): number {
    if (product.variants && product.variants.length > 0) {
      return product.variants.reduce((sum, v) => sum + this.getRemainingVariantStock(v), 0);
    }
    const inCart = this.cartQuantitiesByProduct().get(product.id) ?? 0;
    return Math.max(0, product.stock - inCart);
  }

  getRemainingVariantStock(variant: ProductVariant): number {
    const inCart = this.cartQuantitiesByVariant().get(variant.id) ?? 0;
    return Math.max(0, variant.stock - inCart);
  }

  setChannel(next: PosChannel): void {
    this.channel.set(next);
    if (next === 'tienda') {
      this.saleType.set('tienda');
    } else if (next === 'feria') {
      const detected = detectSaleTypeByDay();
      this.saleType.set(detected === 'tienda' ? 'feria-acobamba' : detected);
    } else {
      this.saleType.set('tienda');
    }
  }

  setReceiptType(next: ReceiptDocumentType): void {
    this.receiptType.set(next);
  }

  setDiscountPercent(percent: number): void {
    const clamped = Math.min(50, Math.max(0, percent));
    this.discountPercent.set(clamped);
    this.discount = this.discountAmount();
  }

  addItem(product: Product, variant?: ProductVariant, note?: string): boolean {
    const result = addCartItem(this.cart(), product, variant);

    if (!result.ok) {
      if (result.reason === 'out_of_stock') {
        this.toastService.error(variant ? 'Variante sin stock' : 'Producto sin stock');
      } else if (result.reason === 'max_stock_reached') {
        this.toastService.warning('Stock máximo alcanzado');
      }
      return false;
    }

    const trimmedNote = note?.trim();
    const nextCart = trimmedNote
      ? result.cart.map((line) =>
          line.product.id === product.id && (line.variant?.id ?? null) === (variant?.id ?? null)
            ? { ...line, note: trimmedNote }
            : line
        )
      : result.cart;

    this.cart.set(nextCart);
    if (result.addedNew) {
      const variantLabel = variant ? ` (${variant.size} · ${variant.color})` : '';
      this.toastService.success(`Añadido${variantLabel}`);
    }
    return true;
  }

  updateQuantity(productId: string, variantId: string | undefined, delta: number): void {
    const result = updateCartItemQuantity(this.cart(), productId, variantId, delta);
    if (!result.ok && result.reason === 'max_stock_reached') {
      this.toastService.warning('Stock insuficiente');
      return;
    }
    this.cart.set(result.cart);
  }

  removeItem(productId: string, variantId?: string): void {
    this.cart.set(removeCartItem(this.cart(), productId, variantId));
    this.toastService.info('Producto eliminado');
  }

  clearCart(): void {
    this.cart.set([]);
    this.discountPercent.set(0);
    this.discount = 0;
    this.cashReceived.set(0);
    this.amountPaid = 0;
    this.toastService.info('Carrito vaciado exitosamente');
  }

  clearFilters(): void {
    this.searchQuery.set('');
    this.selectedCategory.set(null);
  }

  handleBarcodeScan(code: string): boolean {
    const match = findProductByBarcode(this.products(), code);
    if (!match) {
      this.toastService.warning(`No existe el código: ${code}`);
      return false;
    }
    return this.addItem(match.product, match.variant);
  }

  tryAutoAddBarcodeFromSearch(): boolean {
    const query = this.searchQuery();
    if (!/^\d{8,}$/.test(query)) return false;

    const match = findProductByBarcode(this.products(), query);
    if (!match) return false;

    const added = this.addItem(match.product, match.variant);
    if (added) {
      this.searchQuery.set('');
    }
    return added;
  }

  selectClient(client: Client): void {
    this.selectedClient.set(client);
    this.clientSearchQuery.set('');
    this.clientName = client.name;
    this.clientPhone = client.phone;
  }

  clearClient(): void {
    this.selectedClient.set(null);
    this.clientName = 'Clientes Varios';
    this.clientPhone = '';
  }

  async registerQuickClient(name: string, phone: string): Promise<Client> {
    const realClient = await this.clientService.createClientAsync({ name, phone });
    this.selectClient(realClient);
    return realClient;
  }

  setQuickPayment(method: QuickPaymentMethod): void {
    this.selectedPaymentMethod.set(method);
    this.paymentMethod = PAYMENT_LABELS[method];
    if (method === 'cash') {
      this.amountPaid = this.cashReceived() > 0 ? this.cashReceived() : this.total();
    } else {
      this.cashReceived.set(0);
      this.amountPaid = this.total();
    }
  }

  setCashReceived(amount: number): void {
    const normalized = Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : 0;
    this.cashReceived.set(normalized);
    if (this.selectedPaymentMethod() === 'cash') {
      this.amountPaid = normalized > 0 ? normalized : this.total();
    }
  }

  addCashDelta(delta: number): void {
    const base = this.cashReceived() > 0 ? this.cashReceived() : this.total();
    this.setCashReceived(base + delta);
  }

  resetCompletedSale(): void {
    this.lastCompletedSale.set(null);
  }

  /**
   * Persists the sale in Spring Boot, updates client LTV before clearing local state,
   * stores the emitted receipt snapshot (using the real backend saleNumber),
   * guards against double-submit, and resets checkout fields only on confirmed success.
   */
  async finalizeCheckout(): Promise<void> {
    if (this.cart().length === 0 || this.isSubmitting()) return;

    if (!this.paymentMethod) {
      this.toastService.warning('Selecciona un método de pago');
      throw new Error('Método de pago no seleccionado');
    }

    const loggedUser = this.authService.currentUser();
    if (!loggedUser?.id) {
      this.toastService.error('Sesión inválida. Inicia sesión nuevamente para registrar la venta.');
      throw new Error('Usuario no autenticado al intentar completar la venta');
    }

    this.isSubmitting.set(true);
    try {
      // Capturar valores ANTES de limpiar el estado del carrito/cliente
      const cartSnapshot = this.cart().map((item) => ({ ...item }));
      const grossTotal = this.grossTotal();
      const discountPercent = this.discountPercent();
      const discountAmount = this.discountAmount();
      const saleSubtotal = this.subtotal();
      const saleTotal = this.total();
      const saleTax = this.tax();
      const customerId = this.selectedClient()?.id;
      const clientNameSnap = this.selectedClient()?.name || 'Clientes Varios';
      const clientPhoneSnap = this.selectedClient()?.phone || '';
      const channelLabelSnap = this.channelLabel();
      const docTypeSnap = this.receiptType();
      const paymentLabelSnap = this.paymentMethod;
      const tendered =
        this.selectedPaymentMethod() === 'cash' && this.cashReceived() > 0
          ? this.cashReceived()
          : saleTotal;
      const changeSnap =
        this.selectedPaymentMethod() === 'cash'
          ? Math.max(0, Math.round((tendered - saleTotal) * 100) / 100)
          : 0;

      const noteParts: string[] = [];
      noteParts.push(`Canal: ${channelLabelSnap}`);
      if (docTypeSnap === 'boleta') noteParts.push('Comprobante: Boleta de Venta');
      if (discountPercent > 0) noteParts.push(`Descuento: ${discountPercent}%`);
      if (this.selectedPaymentMethod() === 'cash' && this.cashReceived() > 0) {
        noteParts.push(`Pagó: S/ ${tendered.toFixed(2)}, Cambio: S/ ${changeSnap.toFixed(2)}`);
      }
      const itemNotes = cartSnapshot
        .filter((i) => i.note)
        .map((i) => `${i.product.name}: ${i.note}`);
      if (itemNotes.length > 0) noteParts.push(`Notas: ${itemNotes.join(' | ')}`);

      const ventaRequest: VentaRequest = {
        vendedorId: loggedUser.id,
        customerId,
        paymentMethod: resolvePaymentMethodType(this.paymentMethod),
        discount: discountAmount,
        tax: saleTax,
        notes: noteParts.join(' · '),
        items: cartSnapshot.map((item) => ({
          productId: item.product.id,
          varianteId: item.variant?.id,
          quantity: item.quantity,
        })),
      };

      const ventaResponse = await this.salesService.createVenta(ventaRequest);
      this.logger.log('Venta HTTP registrada en Backend:', ventaResponse);

      // Snapshot del comprobante emitido con número REAL del backend
      this.lastCompletedSale.set({
        saleNumber:
          ventaResponse.saleNumber ||
          `NV-${this.currentTicketNumber.toString().padStart(6, '0')}`,
        createdAt: ventaResponse.createdAt ? new Date(ventaResponse.createdAt) : new Date(),
        documentType: docTypeSnap,
        channelLabel: channelLabelSnap,
        clientName: clientNameSnap,
        clientPhone: clientPhoneSnap,
        items: cartSnapshot,
        grossTotal,
        discountPercent,
        discountAmount,
        subtotal: saleSubtotal,
        tax: saleTax,
        total: saleTotal,
        paymentLabel: paymentLabelSnap,
        amountPaid: tendered,
        changeDue: changeSnap,
      });

      // Actualizar LTV con los valores capturados antes de limpiar el estado
      if (customerId) {
        this.clientService.updateClientLtvLocally(customerId, saleTotal);
      }

      this.cart.set([]);
      this.clientName = 'Clientes Varios';
      this.clientPhone = '';
      this.paymentMethod = '';
      this.amountPaid = 0;
      this.cashReceived.set(0);
      this.discountPercent.set(0);
      this.discount = 0;
      this.selectedClient.set(null);
      this.clientSearchQuery.set('');
      this.currentTicketNumber++;
      this.saleType.set(detectSaleTypeByDay());

      this.clientService.forceSync();
      this.toastService.success('Venta registrada correctamente');
    } finally {
      this.isSubmitting.set(false);
    }
  }
}
