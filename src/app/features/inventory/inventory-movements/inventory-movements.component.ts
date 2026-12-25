import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { InventoryMovementService } from '../../../core/services/inventory-movement.service';
import { ProductService } from '../../../core/services/product.service';
import { BackendAuthService } from '../../../core/services/backend-auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { StageOverlayService } from '../../../core/dialog/stage-overlay.service';
import { InventoryMovement, Product } from '../../../core/models';
import { UiPageHeaderComponent } from '../../../shared/ui/ui-page-header/ui-page-header.component';
import { UiEmptyStateComponent } from '../../../shared/ui/ui-empty-state/ui-empty-state.component';
import { UiExportMenuComponent } from '../../../shared/ui/ui-export-menu/ui-export-menu.component';
import { ImageFallbackDirective } from '../../../shared/directives/image-fallback.directive';
import { M3CardComponent } from '../../../shared/components/card/card.component';
import { M3ButtonComponent } from '../../../shared/components/button/button.component';
import {
  M3ButtonGroupComponent,
  M3ButtonGroupOption,
} from '../../../shared/components/button/button-group.component';
import { M3ChipComponent } from '../../../shared/components/chip/chip.component';
import { M3DialogComponent } from '../../../shared/components/dialog/dialog.component';
import { M3TextFieldComponent } from '../../../shared/components/text-field/text-field.component';
import { M3TabsComponent, M3TabItem } from '../../../shared/components/tabs/tabs.component';
import { M3LoadingIndicatorComponent } from '../../../shared/components/progress/loading-indicator.component';
import { groupVariantsBySize, resolveColorSwatch } from '../domain/product.rules';
import {
  MOVEMENT_QUICK_REASONS,
  MovementFormType,
  MovementOperationLine,
  buildMovementsExportSections,
  computeMovementOperationPlan,
  computeMovementsSummary,
  filterMovements,
  formatMovementDate,
  resolveMovementDelta,
  resolveMovementTotalCost,
  resolveMovementUnitCost,
} from '../domain/inventory-movements.rules';

export type MovementTabFilter = 'all' | 'entrada' | 'ajuste';
export type MovementModalStep = 'ITEMS' | 'DETAILS';

const PAGE_SIZE_OPTIONS: M3ButtonGroupOption[] = [
  { id: '10', label: '10' },
  { id: '20', label: '20' },
  { id: '50', label: '50' },
];

const MOVEMENT_MODE_OPTIONS: M3ButtonGroupOption[] = [
  { id: 'entrada', label: 'Compra (Entrada)', icon: 'add_shopping_cart' },
  { id: 'ajuste', label: 'Ajuste Físico', icon: 'tune' },
];

@Component({
  selector: 'app-inventory-movements',
  standalone: true,
  imports: [
    CommonModule,
    UiPageHeaderComponent,
    UiEmptyStateComponent,
    UiExportMenuComponent,
    ImageFallbackDirective,
    M3CardComponent,
    M3ButtonComponent,
    M3ButtonGroupComponent,
    M3ChipComponent,
    M3DialogComponent,
    M3TextFieldComponent,
    M3TabsComponent,
    M3LoadingIndicatorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './inventory-movements.component.html',
  styleUrls: ['./inventory-movements.component.css'],
})
export class InventoryMovementsComponent implements OnInit {
  public readonly movementService = inject(InventoryMovementService);
  private readonly productService = inject(ProductService);
  private readonly authService = inject(BackendAuthService);
  private readonly toastService = inject(ToastService);
  private readonly stageOverlay = inject(StageOverlayService);
  private readonly appRef = inject(ApplicationRef);

  @ViewChild('searchInput') searchInputRef?: ElementRef<HTMLInputElement>;

  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;
  readonly movementModeOptions = MOVEMENT_MODE_OPTIONS;

  // --- List & Filter State ---
  readonly searchQuery = signal('');
  readonly showNewMovementDialog = signal(false);
  readonly activeVt = signal<'movement-form-transform' | null>(null);
  readonly isSubmitting = signal(false);
  readonly isSyncing = signal(false);

  // --- Movement Form State ---
  readonly activeModalStep = signal<MovementModalStep>('ITEMS');
  readonly stepDirection = signal<'forward' | 'backward'>('forward');
  readonly movementType = signal<MovementFormType>('entrada');
  readonly productSearchQuery = signal('');
  readonly selectedProductId = signal('');
  readonly variantQuantities = signal<Record<string, number | null>>({});
  readonly singleQuantityInput = signal('1');
  readonly reason = signal('');
  readonly supplier = signal('');
  readonly invoice = signal('');
  readonly costInput = signal('');
  readonly notes = signal('');

  readonly stepMotionClass = computed(() =>
    this.stepDirection() === 'forward' ? 'm3-anim-forward-in' : 'm3-anim-backward-in'
  );

  readonly modalSubtitle = computed(() =>
    this.movementType() === 'entrada'
      ? 'Ingreso de mercadería al catálogo y registro de costo unitario'
      : 'Conciliación de existencias físicas reales por variante'
  );

  readonly modalTabs = computed<M3TabItem[]>(() => {
    const linesCount = this.operationPlan().lines.length;
    return [
      {
        id: 'ITEMS',
        label: '1. Prenda y Cantidades',
        icon: 'inventory_2',
        badge: linesCount > 0 ? linesCount : undefined,
      },
      {
        id: 'DETAILS',
        label:
          this.movementType() === 'entrada'
            ? '2. Comprobante y Motivo'
            : '2. Motivo y Confirmación',
        icon: this.movementType() === 'entrada' ? 'receipt_long' : 'fact_check',
      },
    ];
  });

  // --- Reactive Data ---
  readonly products = this.productService.products;
  readonly loading = computed(() => this.movementService.isLoading());

  readonly activeProducts = computed(() =>
    this.products().filter((p) => p.status !== 'archived')
  );

  readonly productImageMap = computed(() => {
    const map = new Map<string, string>();
    for (const p of this.products()) {
      if (p.image) map.set(p.id, p.image);
    }
    return map;
  });

  readonly variantLookupMap = computed(() => {
    const map = new Map<string, { size: string; color: string }>();
    for (const p of this.products()) {
      for (const v of p.variants ?? []) {
        map.set(v.id, { size: v.size, color: v.color });
      }
    }
    return map;
  });

  readonly enrichedMovements = computed(() => {
    const lookup = this.variantLookupMap();
    return this.movementService.movements().map((m) => {
      const vId = m.varianteId || m.variantId;
      if ((!m.size || !m.color) && vId && lookup.has(vId)) {
        const found = lookup.get(vId)!;
        return {
          ...m,
          size: m.size || found.size,
          color: m.color || found.color,
        };
      }
      return m;
    });
  });

  readonly filteredPickerProducts = computed(() => {
    const query = this.productSearchQuery().trim().toLowerCase();
    const list = this.activeProducts();
    if (!query) return list.slice(0, 40);
    return list
      .filter(
        (p) =>
          p.name.toLowerCase().includes(query) ||
          (p.category || '').toLowerCase().includes(query) ||
          (p.barcode || '').toLowerCase().includes(query)
      )
      .slice(0, 40);
  });

  readonly selectedProduct = computed<Product | undefined>(() =>
    this.products().find((p) => p.id === this.selectedProductId())
  );

  readonly groupedVariants = computed(() => {
    const product = this.selectedProduct();
    if (!product?.variants?.length) return [];
    return groupVariantsBySize(product.variants);
  });

  readonly quickReasons = computed(() => MOVEMENT_QUICK_REASONS[this.movementType()]);

  readonly parsedSingleQuantity = computed<number | null>(() => {
    const raw = this.singleQuantityInput().trim();
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  });

  readonly parsedUnitCost = computed<number>(() => {
    const normalized = this.costInput().trim().replace(',', '.');
    if (!normalized) return this.selectedProduct()?.cost || 0;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });

  readonly operationPlan = computed(() => {
    const product = this.selectedProduct();
    if (!product) {
      return {
        lines: [] as readonly MovementOperationLine[],
        netDelta: 0,
        absoluteUnits: 0,
        updatedTotalStock: 0,
        error: 'Selecciona una prenda del catálogo.',
      };
    }
    return computeMovementOperationPlan(
      product,
      this.movementType(),
      this.variantQuantities(),
      this.parsedSingleQuantity()
    );
  });

  readonly estimatedInvestment = computed(() => {
    if (this.movementType() !== 'entrada') return 0;
    const units = this.operationPlan().absoluteUnits;
    const unitCost = this.parsedUnitCost();
    return Math.round((units * unitCost + Number.EPSILON) * 100) / 100;
  });

  readonly canProceedToDetails = computed(() => {
    const plan = this.operationPlan();
    return !!this.selectedProduct() && !plan.error && plan.lines.length > 0;
  });

  readonly canSubmit = computed(() => {
    if (this.isSubmitting()) return false;
    const plan = this.operationPlan();
    return !plan.error && plan.lines.length > 0 && this.reason().trim().length > 0;
  });

  readonly footerStatusHint = computed(() => {
    if (!this.selectedProduct()) {
      return 'Selecciona una prenda del catálogo para comenzar.';
    }
    const plan = this.operationPlan();
    if (plan.error) {
      return plan.error;
    }
    if (this.activeModalStep() === 'DETAILS' && !this.reason().trim()) {
      return 'Elige o escribe un motivo para habilitar la confirmación.';
    }
    const count = plan.lines.length;
    return `Listo · ${count} ${count === 1 ? 'línea' : 'líneas'} (${plan.netDelta > 0 ? '+' : ''}${plan.netDelta} uds.)`;
  });

  // --- Filtered Movements & KPIs ---
  readonly filteredMovements = computed(() =>
    filterMovements(this.enrichedMovements(), this.searchQuery())
  );

  readonly summary = computed(() =>
    computeMovementsSummary(this.enrichedMovements())
  );

  readonly activeTab = computed<MovementTabFilter>(() => {
    const current = this.movementService.currentTypeFilter();
    if (current === 'entrada' || current === 'ajuste') return current;
    return 'all';
  });

  readonly pageSizeSelection = computed(() => [String(this.movementService.pageSize())]);

  readonly exportData = computed(() =>
    buildMovementsExportSections(this.filteredMovements())
  );

  readonly pageRangeLabel = computed(() => {
    const total = this.movementService.totalElements();
    if (total === 0) return '0 registros';
    const page = this.movementService.currentPage();
    const size = this.movementService.pageSize();
    const count = this.filteredMovements().length;
    const start = page * size + 1;
    const end = Math.min(total, start + Math.max(0, count - 1));
    return `${start}–${end} de ${total}`;
  });

  ngOnInit(): void {
    this.movementService.fetchPaginatedMovements(0, this.movementService.pageSize());
  }

  // --- Keyboard Accessibility ---
  @HostListener('window:keydown', ['$event'])
  onGlobalKeydown(event: KeyboardEvent): void {
    if (this.showNewMovementDialog()) return;
    if (event.key === 'F2') {
      event.preventDefault();
      this.searchInputRef?.nativeElement.focus();
      this.searchInputRef?.nativeElement.select();
    }
  }

  onSearchKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.searchQuery()) {
      event.preventDefault();
      this.searchQuery.set('');
    }
  }

  onSearchInput(event: Event): void {
    this.searchQuery.set((event.target as HTMLInputElement).value);
  }

  // --- Tabs & Pagination ---
  setTab(tab: MovementTabFilter): void {
    const typeParam = tab === 'all' ? undefined : tab;
    this.movementService.fetchPaginatedMovements(0, this.movementService.pageSize(), typeParam);
  }

  prevPage(): void {
    const current = this.movementService.currentPage();
    if (current > 0) {
      this.movementService.fetchPaginatedMovements(
        current - 1,
        this.movementService.pageSize(),
        this.movementService.currentTypeFilter() || undefined
      );
    }
  }

  nextPage(): void {
    const current = this.movementService.currentPage();
    if (current < Math.max(0, this.movementService.totalPages() - 1)) {
      this.movementService.fetchPaginatedMovements(
        current + 1,
        this.movementService.pageSize(),
        this.movementService.currentTypeFilter() || undefined
      );
    }
  }

  onPageSizeSelection(values: string[]): void {
    const nextSize = Number(values[0]);
    if (Number.isFinite(nextSize) && nextSize > 0 && nextSize !== this.movementService.pageSize()) {
      this.movementService.changePageSize(nextSize);
    }
  }

  async refreshData(): Promise<void> {
    if (this.isSyncing()) return;
    this.isSyncing.set(true);
    try {
      await this.movementService.forceSync();
    } finally {
      this.isSyncing.set(false);
    }
  }

  // --- Container Transform Dialog Lifecycle ---
  openNewMovementDialog(initialType: MovementFormType = 'entrada'): void {
    if (this.showNewMovementDialog()) return;
    this.resetForm(initialType);
    this.activeVt.set('movement-form-transform');
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.showNewMovementDialog.set(true),
      () => this.activeVt.set(null),
      { isExiting: false }
    );
  }

  closeDialog(): void {
    if (!this.showNewMovementDialog() || this.isSubmitting()) return;
    this.activeVt.set('movement-form-transform');
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.showNewMovementDialog.set(false),
      () => {
        this.activeVt.set(null);
        this.resetForm();
      },
      { isExiting: true }
    );
  }

  // --- Form Interactions ---
  onStepChange(tabId: string): void {
    const nextStep: MovementModalStep = tabId === 'DETAILS' ? 'DETAILS' : 'ITEMS';
    if (nextStep === this.activeModalStep()) return;
    this.stepDirection.set(nextStep === 'DETAILS' ? 'forward' : 'backward');
    this.activeModalStep.set(nextStep);
  }

  goToDetailsStep(): void {
    if (!this.canProceedToDetails()) {
      this.toastService.error(this.operationPlan().error || 'Selecciona una prenda y cantidades válidas.');
      return;
    }
    this.stepDirection.set('forward');
    this.activeModalStep.set('DETAILS');
  }

  goToItemsStep(): void {
    this.stepDirection.set('backward');
    this.activeModalStep.set('ITEMS');
  }

  onMovementModeChange(values: string[]): void {
    const nextType = values[0];
    if (nextType !== 'entrada' && nextType !== 'ajuste') return;
    if (nextType === this.movementType()) return;

    this.movementType.set(nextType);
    this.variantQuantities.set({});

    const product = this.selectedProduct();
    if (product && !product.variants?.length) {
      this.singleQuantityInput.set(nextType === 'ajuste' ? String(product.stock) : '1');
    } else {
      this.singleQuantityInput.set('1');
    }
  }

  onProductSearchInput(event: Event): void {
    this.productSearchQuery.set((event.target as HTMLInputElement).value);
  }

  selectProduct(product: Product): void {
    this.selectedProductId.set(product.id);
    this.variantQuantities.set({});
    this.costInput.set(product.cost ? String(product.cost) : '');
    this.singleQuantityInput.set(
      this.movementType() === 'ajuste' ? String(product.stock) : '1'
    );
  }

  clearSelectedProduct(): void {
    this.selectedProductId.set('');
    this.variantQuantities.set({});
    this.costInput.set('');
    this.singleQuantityInput.set('1');
  }

  onVariantInput(variantId: string, event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const cleaned = inputEl.value.replace(/[^0-9]/g, '');
    if (cleaned !== inputEl.value) {
      inputEl.value = cleaned;
    }

    const parsed = cleaned === '' ? null : parseInt(cleaned, 10);
    this.variantQuantities.update((prev) => ({
      ...prev,
      [variantId]: parsed,
    }));
  }

  onSingleQuantityInput(event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const cleaned = inputEl.value.replace(/[^0-9]/g, '');
    if (cleaned !== inputEl.value) {
      inputEl.value = cleaned;
    }
    this.singleQuantityInput.set(cleaned);
  }

  applyQuickReason(preset: string): void {
    this.reason.set(preset);
  }

  getVariantInputValue(variantId: string): string {
    const val = this.variantQuantities()[variantId];
    return val === null || val === undefined ? '' : String(val);
  }

  getVariantPreview(variantId: string, currentStock: number): {
    readonly hasChange: boolean;
    readonly nextStock: number;
    readonly delta: number;
  } {
    const val = this.variantQuantities()[variantId];
    if (val === null || val === undefined || !Number.isFinite(val)) {
      return { hasChange: false, nextStock: currentStock, delta: 0 };
    }
    if (this.movementType() === 'entrada') {
      const delta = Math.max(0, Math.floor(val));
      return { hasChange: delta > 0, nextStock: currentStock + delta, delta };
    }
    const nextStock = Math.max(0, Math.floor(val));
    const delta = nextStock - currentStock;
    return { hasChange: delta !== 0, nextStock, delta };
  }

  // --- Submit (Hardened: Anti-Double-Submit + Verified Backend Persistence) ---
  async submitMovement(): Promise<void> {
    if (this.isSubmitting()) return;

    const product = this.selectedProduct();
    if (!product) {
      this.toastService.error('Selecciona una prenda del catálogo.');
      return;
    }

    const plan = this.operationPlan();
    if (plan.error || plan.lines.length === 0) {
      this.toastService.error(plan.error || 'Ingresa cantidades válidas para operar.');
      return;
    }

    const trimmedReason = this.reason().trim();
    if (!trimmedReason) {
      this.toastService.error('Ingresa o selecciona el motivo del movimiento.');
      return;
    }

    const type = this.movementType();
    const effectiveUnitCost = type === 'entrada' ? this.parsedUnitCost() : 0;
    const createdBy = this.authService.currentUser()?.nombre || 'Usuario';
    const supplier = type === 'entrada' ? this.supplier().trim() || undefined : undefined;
    const invoice = type === 'entrada' ? this.invoice().trim() || undefined : undefined;
    const notes = this.notes().trim() || undefined;

    this.isSubmitting.set(true);

    try {
      const succeededLines: MovementOperationLine[] = [];
      let failedCount = 0;

      for (const line of plan.lines) {
        // Spring Boot contract (RegistrarMovimientoUseCase):
        // - entrada: quantity = positive units received (> 0)
        // - ajuste:  quantity = target physical stock (>= 0)
        // - varianteId (Spanish field name in MovimientoRequest DTO)
        const payload: Omit<InventoryMovement, 'id' | 'movementNumber' | 'date' | 'type'> = {
          productId: line.productId,
          productName: line.productName,
          variantId: line.variantId,
          varianteId: line.variantId,
          size: line.size,
          color: line.color,
          quantity: type === 'entrada' ? line.delta : line.nextStock,
          reason: trimmedReason,
          createdBy,
          notes,
          ...(type === 'entrada'
            ? {
                supplier,
                invoice,
                cost: effectiveUnitCost,
                unitCost: effectiveUnitCost,
                totalCost:
                  Math.round((effectiveUnitCost * Math.abs(line.delta) + Number.EPSILON) * 100) /
                  100,
              }
            : {}),
        };

        const created =
          type === 'entrada'
            ? await this.movementService.registerEntrada(payload, true)
            : await this.movementService.registerAjuste(payload, true);

        if (created) {
          succeededLines.push(line);
        } else {
          failedCount++;
        }
      }

      if (succeededLines.length === 0) {
        this.toastService.error(
          'No se pudo registrar el movimiento en el servidor. Intenta nuevamente.'
        );
        return;
      }

      // Stock of product & variants is already updated transactionally by Spring Boot.
      // Only persist unit cost change if it changed during a purchase.
      if (type === 'entrada' && effectiveUnitCost > 0 && effectiveUnitCost !== product.cost) {
        this.productService.updateProduct(product.id, { cost: effectiveUnitCost });
      }

      await Promise.all([
        this.productService.forceSync(),
        this.movementService.fetchPaginatedMovements(
          0,
          this.movementService.pageSize(),
          this.movementService.currentTypeFilter() || undefined
        ),
      ]);
      this.movementService.notifyInventoryChanged();

      if (failedCount > 0) {
        this.toastService.warning(
          `Se registraron ${succeededLines.length} de ${plan.lines.length} líneas. Revisa las restantes.`
        );
      } else {
        const label =
          type === 'entrada'
            ? `Compra registrada (+${plan.absoluteUnits} uds.)`
            : `Ajuste aplicado (${plan.netDelta >= 0 ? '+' : ''}${plan.netDelta} uds.)`;
        this.toastService.success(label);
        this.isSubmitting.set(false);
        this.closeDialog();
      }
    } finally {
      this.isSubmitting.set(false);
    }
  }

  private resetForm(initialType: MovementFormType = 'entrada'): void {
    this.activeModalStep.set('ITEMS');
    this.stepDirection.set('forward');
    this.movementType.set(initialType);
    this.productSearchQuery.set('');
    this.selectedProductId.set('');
    this.variantQuantities.set({});
    this.singleQuantityInput.set('1');
    this.reason.set('');
    this.supplier.set('');
    this.invoice.set('');
    this.costInput.set('');
    this.notes.set('');
  }

  // --- Display Helpers ---
  productImage(productId: string): string {
    return this.productImageMap().get(productId) || '/images/placeholder-product.svg';
  }

  colorSwatch(color?: string): string {
    return resolveColorSwatch(color || '');
  }

  formatDate(dateInput: unknown): string {
    return formatMovementDate(dateInput);
  }

  movementDelta(m: InventoryMovement): number {
    return resolveMovementDelta(m);
  }

  movementUnitCost(m: InventoryMovement): number {
    return resolveMovementUnitCost(m);
  }

  movementTotalCost(m: InventoryMovement): number {
    return resolveMovementTotalCost(m);
  }

  movementTypeLabel(type: string): string {
    switch (type) {
      case 'entrada':
        return 'Entrada';
      case 'ajuste':
        return 'Ajuste';
      case 'salida':
        return 'Salida';
      case 'devolucion':
        return 'Devolución';
      default:
        return type;
    }
  }

  movementTypeIcon(type: string): string {
    switch (type) {
      case 'entrada':
        return 'add_shopping_cart';
      case 'ajuste':
        return 'tune';
      case 'salida':
        return 'shopping_bag';
      case 'devolucion':
        return 'undo';
      default:
        return 'swap_horiz';
    }
  }

  movementBadgeClass(type: string): string {
    switch (type) {
      case 'entrada':
        return 'badge-entrada';
      case 'ajuste':
        return 'badge-ajuste';
      case 'salida':
        return 'badge-salida';
      default:
        return 'badge-neutral';
    }
  }
}
