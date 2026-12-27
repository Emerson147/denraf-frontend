import {
  ApplicationRef,
  Component,
  inject,
  signal,
  computed,
  HostListener,
  ViewChild,
  ElementRef,
  ChangeDetectionStrategy,
  DestroyRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { UiSkeletonComponent } from '../../../shared/ui';
import { M3ButtonComponent } from '../../../shared/components/button/button.component';
import {
  M3ButtonGroupComponent,
  M3ButtonGroupOption,
} from '../../../shared/components/button/button-group.component';
import { M3CardComponent } from '../../../shared/components/card/card.component';
import { M3ChipComponent } from '../../../shared/components/chip/chip.component';
import { M3DialogComponent } from '../../../shared/components/dialog/dialog.component';
import { M3TabItem, M3TabsComponent } from '../../../shared/components/tabs/tabs.component';
import { M3LoadingIndicatorComponent } from '../../../shared/components/progress/loading-indicator.component';
import { ToastService } from '../../../core/services/toast.service';
import { LoggerService } from '../../../core/services/logger.service';
import { StageOverlayService } from '../../../core/dialog/stage-overlay.service';
import { Product, ProductVariant, Client } from '../../../core/models';
import { CartItem, ReceiptDocumentType } from '../domain/pos-cart.models';
import { PosChannel, PosFacade, QuickPaymentMethod } from '../application/pos.facade';
import {
  PosVariantModalComponent,
  VariantConfirmPayload,
  compareGarmentSizes,
} from '../ui/pos-variant-modal/pos-variant-modal.component';
import {
  PosClientModalComponent,
  QuickClientPayload,
} from '../ui/pos-client-modal/pos-client-modal.component';
import {
  PosQuickProductModalComponent,
  QuickProductPayload,
} from '../ui/pos-quick-product-modal/pos-quick-product-modal.component';
import {
  CheckoutDialogPhase,
  PosCheckoutDialogComponent,
} from '../ui/pos-checkout-dialog/pos-checkout-dialog.component';

export type { CartItem };
export type PosMobileTab = 'catalog' | 'nota';
export type PosVtName =
  | 'pos-variant-transform'
  | 'pos-checkout-transform'
  | 'pos-shortcuts-transform'
  | 'pos-clear-transform'
  | 'pos-quick-product-transform';

const CHANNEL_OPTIONS: readonly { id: PosChannel; label: string; icon: string }[] = [
  { id: 'tienda', label: 'Tienda', icon: 'storefront' },
  { id: 'feria', label: 'Feria', icon: 'festival' },
  { id: 'envio', label: 'Envío', icon: 'local_shipping' },
];

const RECEIPT_OPTIONS: readonly { id: ReceiptDocumentType; label: string }[] = [
  { id: 'nota', label: 'Nota' },
  { id: 'boleta', label: 'Boleta' },
];

const DISCOUNT_OPTIONS: M3ButtonGroupOption[] = [
  { id: '0', label: '0%' },
  { id: '5', label: '-5%' },
  { id: '10', label: '-10%' },
  { id: '15', label: '-15%' },
];

function extractBackendErrorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const httpErr = error as {
      error?: { message?: string; error?: string; detail?: string } | string;
      message?: string;
    };
    if (typeof httpErr.error === 'string' && httpErr.error.trim()) {
      return httpErr.error.trim();
    }
    if (httpErr.error && typeof httpErr.error === 'object') {
      const msg = httpErr.error.message || httpErr.error.detail || httpErr.error.error;
      if (typeof msg === 'string' && msg.trim()) return msg.trim();
    }
    if (typeof httpErr.message === 'string' && httpErr.message.trim() && !httpErr.message.startsWith('Http failure')) {
      return httpErr.message.trim();
    }
  }
  return 'No se pudo registrar la venta. Verifica el stock e intenta nuevamente.';
}

/**
 * Container component for Point of Sale (POS — M3 Expressive Fashion Retail).
 * Desktop: Split-pane (Portrait 4:5 Catalog + Nota Comercial).
 * Mobile/Tablet: M3 Tabs (Catálogo | Nota) with GPU glider, Shared-Axis X motion,
 * and sticky "Ver Nota" summary pill bar.
 */
@Component({
  selector: 'app-pos',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    UiSkeletonComponent,
    M3ButtonComponent,
    M3ButtonGroupComponent,
    M3CardComponent,
    M3ChipComponent,
    M3DialogComponent,
    M3TabsComponent,
    M3LoadingIndicatorComponent,
    PosVariantModalComponent,
    PosClientModalComponent,
    PosQuickProductModalComponent,
    PosCheckoutDialogComponent,
  ],
  providers: [PosFacade],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pos-page.component.html',
  styleUrl: './pos-page.component.css',
})
export class PosPageComponent {
  readonly facade = inject(PosFacade);
  private readonly toastService = inject(ToastService);
  private readonly logger = inject(LoggerService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly stageOverlay = inject(StageOverlayService);
  private readonly appRef = inject(ApplicationRef);

  @ViewChild('searchInput') searchInput!: ElementRef<HTMLInputElement>;

  readonly channelOptions = CHANNEL_OPTIONS;
  readonly receiptOptions = RECEIPT_OPTIONS;
  readonly discountOptions = DISCOUNT_OPTIONS;

  // Signals exposed from PosFacade
  readonly cart = this.facade.cart;
  readonly searchQuery = this.facade.searchQuery;
  readonly selectedCategory = this.facade.selectedCategory;
  readonly selectedClient = this.facade.selectedClient;
  readonly clientSearchQuery = this.facade.clientSearchQuery;
  readonly channel = this.facade.channel;
  readonly channelLabel = this.facade.channelLabel;
  readonly receiptType = this.facade.receiptType;
  readonly channelIndex = computed(() => {
    const idx = this.channelOptions.findIndex((o) => o.id === this.channel());
    return idx >= 0 ? idx : 0;
  });
  readonly receiptIndex = computed(() => {
    const idx = this.receiptOptions.findIndex((o) => o.id === this.receiptType());
    return idx >= 0 ? idx : 0;
  });
  readonly discountPercent = this.facade.discountPercent;
  readonly discountAmount = this.facade.discountAmount;
  readonly selectedPaymentMethod = this.facade.selectedPaymentMethod;
  readonly cashReceived = this.facade.cashReceived;
  readonly changeDue = this.facade.changeDue;
  readonly smartCashBills = this.facade.smartCashBills;
  readonly isSubmitting = this.facade.isSubmitting;
  readonly lastCompletedSale = this.facade.lastCompletedSale;
  readonly products = this.facade.products;
  readonly sellableProducts = this.facade.sellableProducts;
  readonly loading = this.facade.loading;
  readonly taxPercent = this.facade.taxPercent;
  readonly lowStockThreshold = this.facade.lowStockThreshold;
  readonly cashierName = this.facade.cashierName;
  readonly canCreateQuickProduct = this.facade.canCreateQuickProduct;
  readonly categories = this.facade.categories;
  readonly filteredProducts = this.facade.filteredProducts;
  readonly cartQuantitiesByProduct = this.facade.cartQuantitiesByProduct;
  readonly cartQuantitiesByVariant = this.facade.cartQuantitiesByVariant;
  readonly totalUnits = this.facade.totalUnits;
  readonly suggestedClients = this.facade.suggestedClients;
  readonly total = this.facade.total;
  readonly subtotal = this.facade.subtotal;
  readonly tax = this.facade.tax;
  readonly todaySales = this.facade.todaySales;
  readonly dailyRevenue = this.facade.dailyRevenue;

  readonly categoryCounts = computed(() => {
    const map = new Map<string, number>();
    for (const p of this.sellableProducts()) {
      map.set(p.category, (map.get(p.category) ?? 0) + 1);
    }
    return map;
  });

  // Mobile M3 Tabs state (replaces legacy FAB + Bottom Sheet)
  readonly mobileTab = signal<PosMobileTab>('catalog');
  readonly mobileTabDirection = signal<'initial' | 'forward' | 'backward'>('initial');

  readonly mobileTabs = computed<M3TabItem[]>(() => [
    {
      id: 'catalog',
      label: 'Catálogo',
      icon: 'storefront',
      badge: this.filteredProducts().length,
    },
    {
      id: 'nota',
      label: 'Nota',
      icon: 'receipt_long',
      badge: this.totalUnits() > 0 ? this.totalUnits() : undefined,
    },
  ]);

  readonly mobileMotionClass = computed(() => {
    const dir = this.mobileTabDirection();
    if (dir === 'forward') return 'm3-anim-forward-in';
    if (dir === 'backward') return 'm3-anim-backward-in';
    return '';
  });

  // Local UI state (dialogs + Container Transform coordination)
  readonly activeVt = signal<PosVtName | null>(null);
  readonly showCheckoutDialog = signal(false);
  readonly checkoutPhase = signal<CheckoutDialogPhase>('payment');
  readonly showClientEditor = signal(false);
  readonly showShortcutsDialog = signal(false);
  readonly showClearConfirm = signal(false);
  readonly variantSelectorOpen = signal(false);
  readonly selectedProductForVariant = signal<Product | null>(null);
  readonly selectedVariant = signal<ProductVariant | null>(null);
  readonly showNewClientModal = signal(false);
  readonly newClientError = signal('');
  readonly showQuickProductModal = signal(false);
  readonly isSavingQuickProduct = signal(false);
  readonly quickProductError = signal('');

  private barcodeBuffer = '';
  private barcodeTimeout: ReturnType<typeof setTimeout> | null = null;

  get currentTicketNumber(): number {
    return this.facade.currentTicketNumber;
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

  // Keyboard shortcuts
  @HostListener('window:keydown.f2', ['$event'])
  onF2Key(event: Event): void {
    event.preventDefault();
    this.onMobileTabChange('catalog');
    this.searchInput?.nativeElement?.focus();
    this.searchInput?.nativeElement?.select();
  }

  @HostListener('window:keydown.f3', ['$event'])
  onF3Key(event: Event): void {
    event.preventDefault();
    if (this.cart().length > 0 && !this.showCheckoutDialog()) this.clearCart();
  }

  @HostListener('window:keydown.f4', ['$event'])
  onF4Key(event: Event): void {
    event.preventDefault();
    if (!this.showCheckoutDialog()) {
      this.showClientEditor.update((v) => !v);
    }
  }

  @HostListener('window:keydown.control.enter', ['$event'])
  onCtrlEnterKey(event: Event): void {
    if (this.cart().length > 0 && !this.showCheckoutDialog() && !this.variantSelectorOpen()) {
      event.preventDefault();
      this.openCheckout();
    }
  }

  @HostListener('window:keydown.escape', ['$event'])
  onEscapeKey(event: Event): void {
    if (
      this.showCheckoutDialog() ||
      this.variantSelectorOpen() ||
      this.showClearConfirm() ||
      this.showNewClientModal() ||
      this.showQuickProductModal() ||
      this.showShortcutsDialog()
    ) {
      return;
    }
    if (this.showClientEditor()) {
      event.preventDefault();
      this.showClientEditor.set(false);
    } else if (this.searchQuery() || this.selectedCategory()) {
      event.preventDefault();
      this.clearFilters();
    }
  }

  // Laser barcode scanner interceptor (<50ms between keystrokes)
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

  onMobileTabChange(nextId: string): void {
    const target = nextId as PosMobileTab;
    if (target === this.mobileTab()) return;
    this.mobileTabDirection.set(target === 'nota' ? 'forward' : 'backward');
    this.mobileTab.set(target);
  }

  openMobileNota(): void {
    this.onMobileTabChange('nota');
  }

  onSearchChange(): void {
    this.facade.tryAutoAddBarcodeFromSearch();
  }

  onSearchEnter(event: Event): void {
    event.preventDefault();
    const outcome = this.facade.resolveSearchEnter();
    if (outcome.action === 'pick-variant' && outcome.product) {
      this.openVariantPicker(outcome.product);
    }
  }

  remainingProductStock(product: Product): number {
    return this.facade.getRemainingProductStock(product);
  }

  garmentSummary(product: Product): string {
    if (product.variants && product.variants.length > 0) {
      const sizes = Array.from(new Set(product.variants.map((v) => v.size))).sort(
        compareGarmentSizes
      );
      const colors = Array.from(new Set(product.variants.map((v) => v.color)));
      return `${sizes.slice(0, 4).join(' · ')}${sizes.length > 4 ? '…' : ''} · ${colors.length} ${colors.length === 1 ? 'color' : 'colores'}`;
    }
    const parts: string[] = [];
    if (product.brand) parts.push(product.brand);
    if (product.sizes?.length) {
      const sorted = [...product.sizes].sort(compareGarmentSizes);
      parts.push(sorted.join(' · '));
    }
    return parts.length > 0 ? parts.join(' · ') : 'Talla única';
  }

  categoryIcon(category: string): string {
    const c = category.toLowerCase();
    if (c.includes('casaca') || c.includes('abrigo') || c.includes('chompa')) return 'dry_cleaning';
    if (c.includes('polo') || c.includes('camisa') || c.includes('blusa')) return 'apparel';
    if (c.includes('calzado') || c.includes('zapat')) return 'steps';
    if (c.includes('accesor') || c.includes('bolso')) return 'shopping_bag';
    return 'checkroom';
  }

  private runContainerTransform(
    vtName: PosVtName,
    mutate: () => void,
    onDone?: () => void,
    isExiting = false
  ): void {
    this.activeVt.set(vtName);
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      mutate,
      () => {
        this.activeVt.set(null);
        onDone?.();
      },
      { isExiting }
    );
  }

  openShortcuts(): void {
    if (this.showShortcutsDialog()) return;
    this.runContainerTransform('pos-shortcuts-transform', () => {
      this.showShortcutsDialog.set(true);
    });
  }

  closeShortcuts(): void {
    if (!this.showShortcutsDialog()) return;
    this.runContainerTransform(
      'pos-shortcuts-transform',
      () => this.showShortcutsDialog.set(false),
      undefined,
      true
    );
  }

  openVariantPicker(product: Product): void {
    if (product.stock === 0) {
      this.toastService.error('Producto sin stock');
      return;
    }
    if (this.remainingProductStock(product) === 0) {
      this.toastService.warning('Stock máximo ya en la nota');
      return;
    }
    const firstRemaining =
      product.variants?.find((v) => this.facade.getRemainingVariantStock(v) > 0) ?? null;
    this.selectedProductForVariant.set(product);
    this.selectedVariant.set(firstRemaining);
    this.runContainerTransform('pos-variant-transform', () => {
      this.variantSelectorOpen.set(true);
    });
  }

  closeVariantPicker(): void {
    if (!this.variantSelectorOpen()) return;
    this.runContainerTransform(
      'pos-variant-transform',
      () => this.variantSelectorOpen.set(false),
      undefined,
      true
    );
  }

  addToCart(product: Product): void {
    if (product.stock === 0) {
      this.toastService.error('Producto sin stock');
      return;
    }
    if (this.remainingProductStock(product) === 0) {
      this.toastService.warning('Stock máximo ya en la nota');
      return;
    }
    if (product.variants && product.variants.length > 0) {
      this.openVariantPicker(product);
      return;
    }
    this.facade.addItem(product, undefined);
  }

  selectVariant(variant: ProductVariant): void {
    if (this.facade.getRemainingVariantStock(variant) <= 0) return;
    this.selectedVariant.set(variant);
  }

  confirmVariantSelection(payload: VariantConfirmPayload): void {
    const product = this.selectedProductForVariant();
    if (product && this.facade.getRemainingVariantStock(payload.variant) > 0) {
      this.facade.addItem(product, payload.variant, payload.note);
      this.closeVariantPicker();
    }
  }

  selectChannel(next: PosChannel): void {
    this.facade.setChannel(next);
  }

  selectReceiptType(next: ReceiptDocumentType): void {
    this.facade.setReceiptType(next);
  }

  onChannelChange(selection: string[]): void {
    const next = selection[0] as PosChannel | undefined;
    if (next) this.facade.setChannel(next);
  }

  onReceiptTypeChange(selection: string[]): void {
    const next = selection[0] as ReceiptDocumentType | undefined;
    if (next) this.facade.setReceiptType(next);
  }

  onDiscountChange(selection: string[]): void {
    const raw = Number.parseInt(selection[0] ?? '0', 10);
    this.facade.setDiscountPercent(Number.isFinite(raw) ? raw : 0);
  }

  updateQuantity(productId: string, variantId: string | undefined, change: number): void {
    this.facade.updateQuantity(productId, variantId, change);
  }

  removeFromCart(productId: string, variantId?: string): void {
    this.facade.removeItem(productId, variantId);
  }

  clearCart(): void {
    if (this.showClearConfirm()) return;
    this.runContainerTransform('pos-clear-transform', () => {
      this.showClearConfirm.set(true);
    });
  }

  confirmClearCart(): void {
    this.runContainerTransform(
      'pos-clear-transform',
      () => {
        this.facade.clearCart();
        this.showClearConfirm.set(false);
      },
      undefined,
      true
    );
  }

  cancelClearCart(): void {
    if (!this.showClearConfirm()) return;
    this.runContainerTransform(
      'pos-clear-transform',
      () => this.showClearConfirm.set(false),
      undefined,
      true
    );
  }

  clearFilters(): void {
    this.facade.clearFilters();
  }

  openCheckout(): void {
    if (this.cart().length === 0 || this.showCheckoutDialog()) return;
    this.facade.resetCompletedSale();
    this.facade.setQuickPayment(this.selectedPaymentMethod());
    this.checkoutPhase.set('payment');
    this.runContainerTransform('pos-checkout-transform', () => {
      this.showCheckoutDialog.set(true);
    });
  }

  selectPaymentMethod(method: QuickPaymentMethod): void {
    this.facade.setQuickPayment(method);
  }

  onCashReceivedChanged(amount: number): void {
    this.facade.setCashReceived(amount);
  }

  setExactCash(): void {
    this.facade.setCashReceived(Number(this.total().toFixed(2)));
  }

  setBillCash(bill: number): void {
    this.facade.setCashReceived(bill);
  }

  onCashDelta(delta: number): void {
    this.facade.addCashDelta(delta);
  }

  async onCheckoutConfirmed(): Promise<void> {
    if (this.isSubmitting() || this.checkoutPhase() !== 'payment') return;
    this.checkoutPhase.set('processing');
    const minVisualSettle = new Promise<void>((resolve) => setTimeout(resolve, 550));

    try {
      await Promise.all([this.facade.finalizeCheckout(), minVisualSettle]);
      this.checkoutPhase.set('completed');
      this.showClientEditor.set(false);
    } catch (error) {
      this.checkoutPhase.set('payment');
      this.facade.syncCatalogAfterError();
      this.toastService.error(extractBackendErrorMessage(error));
    }
  }

  onCheckoutCancelled(): void {
    if (this.checkoutPhase() === 'processing' || !this.showCheckoutDialog()) return;
    this.runContainerTransform(
      'pos-checkout-transform',
      () => this.showCheckoutDialog.set(false),
      undefined,
      true
    );
  }

  onNewSale(): void {
    this.runContainerTransform(
      'pos-checkout-transform',
      () => {
        this.showCheckoutDialog.set(false);
        this.checkoutPhase.set('payment');
        this.facade.resetCompletedSale();
        this.onMobileTabChange('catalog');
      },
      undefined,
      true
    );
  }

  onTicketPrinted(): void {
    this.logger.log('Comprobante impreso');
    this.toastService.info('Imprimiendo comprobante...');
  }

  onTicketSent(): void {
    this.logger.log('Comprobante enviado por WhatsApp');
    this.toastService.success('Comprobante enviado por WhatsApp');
  }

  selectClient(client: Client): void {
    this.facade.selectClient(client);
    this.showClientEditor.set(false);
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
      this.showClientEditor.set(false);
    } catch {
      this.newClientError.set('Ocurrió un error guardando el cliente.');
    }
  }

  openQuickProductModal(): void {
    if (!this.canCreateQuickProduct() || this.showQuickProductModal()) return;
    this.quickProductError.set('');
    this.runContainerTransform('pos-quick-product-transform', () => {
      this.showQuickProductModal.set(true);
    });
  }

  closeQuickProductModal(): void {
    if (this.isSavingQuickProduct() || !this.showQuickProductModal()) return;
    this.runContainerTransform(
      'pos-quick-product-transform',
      () => this.showQuickProductModal.set(false),
      undefined,
      true
    );
  }

  async saveQuickProduct(payload: QuickProductPayload): Promise<void> {
    if (this.isSavingQuickProduct()) return;
    this.quickProductError.set('');
    this.isSavingQuickProduct.set(true);

    try {
      await this.facade.registerQuickProduct(payload);
      this.isSavingQuickProduct.set(false);
      this.runContainerTransform(
        'pos-quick-product-transform',
        () => this.showQuickProductModal.set(false),
        undefined,
        true
      );
    } catch (error) {
      this.isSavingQuickProduct.set(false);
      this.quickProductError.set(extractBackendErrorMessage(error));
    }
  }
}
