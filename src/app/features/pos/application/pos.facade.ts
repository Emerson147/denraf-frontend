import { Injectable, computed, inject, signal } from '@angular/core';
import { Client, Product, ProductVariant, VentaRequest } from '../../../core/models';
import { SalesService } from '../../../core/services/sales.service';
import { ProductService } from '../../../core/services/product.service';
import { BackendAuthService } from '../../../core/services/backend-auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { LoggerService } from '../../../core/services/logger.service';
import { ClientService } from '../../../core/services/client.service';
import { SettingsService } from '../../../core/services/settings.service';
import { CartItem, SaleType } from '../domain/pos-cart.models';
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

  // Checkout state
  currentTicketNumber = 4031;
  clientName = 'Cliente';
  clientPhone = '';
  paymentMethod = '';
  amountPaid = 0;
  discount = 0;

  // Catalog & loading signals
  readonly products = this.productService.products;
  readonly loading = computed(() => this.productService.isLoading());
  readonly isOnline = computed(() => true);
  readonly pendingSalesCount = computed(() => 0);

  readonly categories = computed(() => {
    const cats = new Set(this.products().map((p) => p.category));
    return Array.from(cats);
  });

  readonly filteredProducts = computed(() =>
    filterPosProducts(this.products(), this.selectedCategory(), this.searchQuery())
  );

  readonly suggestedClients = computed(() => {
    const q = this.clientSearchQuery().toLowerCase().trim();
    if (!q) return [];
    return this.clientService
      .clients()
      .filter((c) => c.name.toLowerCase().includes(q) || c.phone.includes(q))
      .slice(0, 5);
  });

  // Financial totals (IGV-inclusive from SettingsService)
  readonly totals = computed(() =>
    calculateCartTotals(this.cart(), this.settingsService.taxRate)
  );
  readonly total = computed(() => this.totals().total);
  readonly subtotal = computed(() => this.totals().subtotal);
  readonly tax = computed(() => this.totals().tax);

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

  readonly dailyProductsSold = computed(() =>
    this.todaySales().reduce(
      (sum, s) => sum + s.items.reduce((itemSum, item) => itemSum + item.quantity, 0),
      0
    )
  );

  readonly averageTicket = computed(() => {
    const count = this.todaySales().length;
    return count > 0 ? this.dailyRevenue() / count : 0;
  });

  readonly topProducts = computed(() => {
    const productSales = new Map<string, number>();

    this.salesService.allSales().forEach((sale) => {
      sale.items.forEach((item) => {
        productSales.set(item.productId, (productSales.get(item.productId) || 0) + item.quantity);
      });
    });

    return this.products()
      .map((product) => ({ product, sold: productSales.get(product.id) || 0 }))
      .filter((entry) => entry.sold > 0 && entry.product.stock > 0)
      .sort((a, b) => b.sold - a.sold)
      .slice(0, 6)
      .map((entry) => entry.product);
  });

  addItem(product: Product, variant?: ProductVariant): boolean {
    const result = addCartItem(this.cart(), product, variant);

    if (!result.ok) {
      if (result.reason === 'out_of_stock') {
        this.toastService.error(variant ? 'Variante sin stock' : 'Producto sin stock');
      } else if (result.reason === 'max_stock_reached') {
        this.toastService.warning('Stock máximo alcanzado');
      }
      return false;
    }

    this.cart.set(result.cart);
    if (result.addedNew) {
      const variantLabel = variant ? ` (${variant.size} - ${variant.color})` : '';
      this.toastService.success(`Producto agregado${variantLabel}`);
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
    this.clientName = '';
    this.clientPhone = '';
  }

  async registerQuickClient(name: string, phone: string): Promise<Client> {
    const realClient = await this.clientService.createClientAsync({ name, phone });
    this.selectClient(realClient);
    return realClient;
  }

  setQuickPayment(method: 'cash' | 'yape' | 'card'): void {
    this.paymentMethod =
      method === 'cash' ? 'Efectivo' : method === 'yape' ? 'Yape' : 'Tarjeta';
  }

  /**
   * Persists the sale in Spring Boot, updates client LTV before clearing local state,
   * and resets checkout fields only on confirmed success.
   */
  async finalizeCheckout(): Promise<void> {
    if (this.cart().length === 0) return;

    if (!this.paymentMethod) {
      this.toastService.warning('Selecciona un método de pago');
      throw new Error('Método de pago no seleccionado');
    }

    const loggedUser = this.authService.currentUser();
    if (!loggedUser?.id) {
      this.toastService.error('Sesión inválida. Inicia sesión nuevamente para registrar la venta.');
      throw new Error('Usuario no autenticado al intentar completar la venta');
    }

    // Capturar valores ANTES de limpiar el estado del carrito/cliente
    const saleTotal = this.total();
    const saleTax = this.tax();
    const customerId = this.selectedClient()?.id;

    const ventaRequest: VentaRequest = {
      vendedorId: loggedUser.id,
      customerId,
      paymentMethod: resolvePaymentMethodType(this.paymentMethod),
      discount: this.discount,
      tax: saleTax,
      notes:
        this.amountPaid > 0
          ? `Pagó: S/ ${this.amountPaid}, Cambio: S/ ${this.amountPaid - saleTotal}`
          : undefined,
      items: this.cart().map((item) => ({
        productId: item.product.id,
        varianteId: item.variant?.id,
        quantity: item.quantity,
      })),
    };

    const ventaResponse = await this.salesService.createVenta(ventaRequest);
    this.logger.log('Venta HTTP registrada en Backend:', ventaResponse);

    // Actualizar LTV con los valores capturados antes de limpiar el estado
    if (customerId) {
      this.clientService.updateClientLtvLocally(customerId, saleTotal);
    }

    this.cart.set([]);
    this.clientName = 'Cliente';
    this.clientPhone = '';
    this.paymentMethod = '';
    this.amountPaid = 0;
    this.discount = 0;
    this.selectedClient.set(null);
    this.clientSearchQuery.set('');
    this.currentTicketNumber++;
    this.saleType.set(detectSaleTypeByDay());

    this.clientService.forceSync();
    this.toastService.success('Venta registrada correctamente');
  }
}
