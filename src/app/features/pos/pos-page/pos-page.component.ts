import {
  Component,
  inject,
  signal,
  HostListener,
  ViewChild,
  ElementRef,
  ChangeDetectionStrategy,
  DestroyRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { UiTicketComponent } from '../../../shared/ui/ui-ticket/ui-ticket.component';
import { UiSkeletonComponent } from '../../../shared/ui';
import { UiAnimatedDialogComponent } from '../../../shared/ui/ui-animated-dialog/ui-animated-dialog.component';
import { ToastService } from '../../../core/services/toast.service';
import { LoggerService } from '../../../core/services/logger.service';
import { Product, ProductVariant, Client } from '../../../core/models';
import { CartItem } from '../domain/pos-cart.models';
import { PosFacade } from '../application/pos.facade';
import { PosVariantModalComponent } from '../ui/pos-variant-modal/pos-variant-modal.component';
import {
  PosClientModalComponent,
  QuickClientPayload,
} from '../ui/pos-client-modal/pos-client-modal.component';

export type { CartItem };

/**
 * Container component for Point of Sale (POS).
 * Owns keyboard/barcode hardware listeners, modal visibility, and touch gestures,
 * while delegating business rules and checkout orchestration to PosFacade.
 */
@Component({
  selector: 'app-pos',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ScrollingModule,
    UiTicketComponent,
    UiSkeletonComponent,
    UiAnimatedDialogComponent,
    PosVariantModalComponent,
    PosClientModalComponent,
  ],
  providers: [PosFacade],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pos-page.component.html',
  styleUrl: './pos-page.component.css',
})
export class PosPageComponent {
  readonly facade = inject(PosFacade);
  private toastService = inject(ToastService);
  private logger = inject(LoggerService);
  private destroyRef = inject(DestroyRef);

  @ViewChild('searchInput') searchInput!: ElementRef<HTMLInputElement>;

  // Signals expuestos desde PosFacade para binding directo en template
  readonly cart = this.facade.cart;
  readonly searchQuery = this.facade.searchQuery;
  readonly selectedCategory = this.facade.selectedCategory;
  readonly selectedClient = this.facade.selectedClient;
  readonly clientSearchQuery = this.facade.clientSearchQuery;
  readonly saleType = this.facade.saleType;
  readonly products = this.facade.products;
  readonly loading = this.facade.loading;
  readonly categories = this.facade.categories;
  readonly filteredProducts = this.facade.filteredProducts;
  readonly suggestedClients = this.facade.suggestedClients;
  readonly total = this.facade.total;
  readonly subtotal = this.facade.subtotal;
  readonly tax = this.facade.tax;
  readonly todaySales = this.facade.todaySales;
  readonly dailyRevenue = this.facade.dailyRevenue;
  readonly dailyProductsSold = this.facade.dailyProductsSold;
  readonly averageTicket = this.facade.averageTicket;
  readonly topProducts = this.facade.topProducts;
  readonly isOnline = this.facade.isOnline;
  readonly pendingSalesCount = this.facade.pendingSalesCount;

  // Estado local de UI (modales y gestos)
  readonly showTicket = signal(false);
  readonly showClientForm = signal(false);
  readonly showMobileCart = signal(false);
  readonly showClearConfirm = signal(false);
  readonly variantSelectorOpen = signal(false);
  readonly selectedProductForVariant = signal<Product | null>(null);
  readonly selectedVariant = signal<ProductVariant | null>(null);
  readonly showNewClientModal = signal(false);
  readonly newClientError = signal('');
  readonly sheetTransform = signal('translateY(0)');

  private touchStartY = 0;
  private touchCurrentY = 0;
  private barcodeBuffer = '';
  private barcodeTimeout: ReturnType<typeof setTimeout> | null = null;

  get currentTicketNumber(): number {
    return this.facade.currentTicketNumber;
  }
  get clientName(): string {
    return this.facade.clientName;
  }
  get clientPhone(): string {
    return this.facade.clientPhone;
  }
  get paymentMethod(): string {
    return this.facade.paymentMethod;
  }
  get amountPaid(): number {
    return this.facade.amountPaid;
  }

  constructor() {
    const focusTimer = setTimeout(() => {
      this.searchInput?.nativeElement?.focus();
    }, 200);

    this.destroyRef.onDestroy(() => {
      clearTimeout(focusTimer);
      if (this.barcodeTimeout) clearTimeout(this.barcodeTimeout);
    });
  }

  // Atajos de teclado
  @HostListener('window:keydown.f2', ['$event'])
  onF2Key(event: Event): void {
    event.preventDefault();
    this.searchInput?.nativeElement?.focus();
    this.searchInput?.nativeElement?.select();
  }

  @HostListener('window:keydown.f3', ['$event'])
  onF3Key(event: Event): void {
    event.preventDefault();
    if (this.cart().length > 0) this.clearCart();
  }

  @HostListener('window:keydown.f4', ['$event'])
  onF4Key(event: Event): void {
    event.preventDefault();
    if (this.cart().length > 0) this.showClientForm.update((v) => !v);
  }

  @HostListener('window:keydown.enter', ['$event'])
  onEnterKey(event: Event): void {
    const target = event.target as HTMLElement;
    if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
      if (this.cart().length > 0 && !this.showTicket()) {
        event.preventDefault();
        this.checkout();
      }
    }
  }

  @HostListener('window:keydown.escape', ['$event'])
  onEscapeKey(event: Event): void {
    event.preventDefault();
    if (this.variantSelectorOpen()) {
      this.variantSelectorOpen.set(false);
    } else if (this.showTicket()) {
      this.showTicket.set(false);
    } else {
      this.clearFilters();
    }
  }

  // Interceptor de escáner láser de códigos de barras (<50ms entre pulsaciones)
  @HostListener('window:keypress', ['$event'])
  handleBarcodeScanner(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;

    if (event.key === 'Enter') {
      if (this.barcodeBuffer.length > 3) {
        this.facade.handleBarcodeScan(this.barcodeBuffer);
      }
      this.barcodeBuffer = '';
      return;
    }

    if (event.key.length === 1) {
      this.barcodeBuffer += event.key;
      if (this.barcodeTimeout) clearTimeout(this.barcodeTimeout);
      this.barcodeTimeout = setTimeout(() => {
        this.barcodeBuffer = '';
      }, 50);
    }
  }

  onSearchChange(_event: Event): void {
    this.facade.tryAutoAddBarcodeFromSearch();
  }

  addToCart(product: Product): void {
    if (product.stock === 0) {
      this.toastService.error('Producto sin stock');
      return;
    }

    if (product.variants && product.variants.length > 0) {
      this.selectedProductForVariant.set(product);
      this.selectedVariant.set(product.variants[0]);
      this.variantSelectorOpen.set(true);
      return;
    }

    this.facade.addItem(product, undefined);
  }

  selectVariant(variant: ProductVariant): void {
    this.selectedVariant.set(variant);
  }

  confirmVariantSelection(): void {
    const product = this.selectedProductForVariant();
    const variant = this.selectedVariant();
    if (product && variant) {
      this.facade.addItem(product, variant);
      this.variantSelectorOpen.set(false);
    }
  }

  updateQuantity(productId: string, variantId: string | undefined, change: number): void {
    this.facade.updateQuantity(productId, variantId, change);
  }

  removeFromCart(productId: string, variantId?: string): void {
    this.facade.removeItem(productId, variantId);
  }

  clearCart(): void {
    this.showClearConfirm.set(true);
  }

  confirmClearCart(): void {
    this.facade.clearCart();
    this.showClearConfirm.set(false);
  }

  cancelClearCart(): void {
    this.showClearConfirm.set(false);
  }

  clearFilters(): void {
    this.facade.clearFilters();
  }

  quickPayment(method: 'cash' | 'yape' | 'card'): void {
    if (this.cart().length === 0) return;
    this.facade.setQuickPayment(method);
    this.checkout();
  }

  checkout(): void {
    if (this.cart().length === 0) return;
    this.showTicket.set(true);
  }

  async onTicketClosed(): Promise<void> {
    try {
      await this.facade.finalizeCheckout();
      this.showTicket.set(false);
      this.showClientForm.set(false);
    } catch {
      this.toastService.error('Error registrando la venta. Revisa la consola o intenta de nuevo.');
      this.showTicket.set(false);
    }
  }

  onTicketCancelled(): void {
    this.showTicket.set(false);
    this.facade.paymentMethod = '';
    this.toastService.warning('Venta abortada, sigue en el carrito.');
  }

  onTicketPrinted(): void {
    this.logger.log('Ticket impreso');
    this.toastService.info('Imprimiendo ticket...');
  }

  onTicketSent(): void {
    if (!this.clientPhone && !this.selectedClient()?.phone) {
      this.toastService.warning('Ingresa el teléfono del cliente');
      return;
    }
    this.logger.log('Ticket enviado por WhatsApp');
    this.toastService.success('Ticket enviado por WhatsApp');
  }

  selectClient(client: Client): void {
    this.facade.selectClient(client);
  }

  removeSelectedClient(): void {
    this.facade.clearClient();
  }

  openNewClientModal(): void {
    this.newClientError.set('');
    this.showNewClientModal.set(true);
  }

  async saveNewClient(payload: QuickClientPayload): Promise<void> {
    if (!payload.name || !payload.phone) {
      this.newClientError.set('Nombre y teléfono son obligatorios');
      return;
    }
    try {
      await this.facade.registerQuickClient(payload.name, payload.phone);
      this.showNewClientModal.set(false);
    } catch {
      this.newClientError.set('Ocurrió un error guardando el cliente.');
    }
  }

  trackByProductId(_index: number, product: Product): string {
    return product.id;
  }

  trackByCartItemId(_index: number, item: CartItem): string {
    return item.product.id + (item.variant?.size || '') + (item.variant?.color || '');
  }

  trackByCategory(_index: number, category: string): string {
    return category;
  }

  onTouchStart(e: TouchEvent): void {
    this.touchStartY = e.touches[0].clientY;
  }

  onTouchMove(e: TouchEvent): void {
    this.touchCurrentY = e.touches[0].clientY;
    const delta = this.touchCurrentY - this.touchStartY;
    if (delta > 0) {
      this.sheetTransform.set(`translateY(${delta}px)`);
    }
  }

  onTouchEnd(): void {
    const delta = this.touchCurrentY - this.touchStartY;
    if (delta > 100) {
      this.showMobileCart.set(false);
    }
    this.sheetTransform.set('translateY(0)');
    this.touchStartY = 0;
    this.touchCurrentY = 0;
  }
}
