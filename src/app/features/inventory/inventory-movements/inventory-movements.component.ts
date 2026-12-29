import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  InventoryMovementService,
  MovementBatchLineInput,
} from '../../../core/services/inventory-movement.service';
import { ProductService } from '../../../core/services/product.service';
import { BackendAuthService } from '../../../core/services/backend-auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { StageOverlayService } from '../../../core/dialog/stage-overlay.service';
import { toLocalDateString } from '../../../core/utils/date.utils';
import { InventoryMovement, Product } from '../../../core/models';
import { UiPageHeaderComponent } from '../../../shared/ui/ui-page-header/ui-page-header.component';
import { UiEmptyStateComponent } from '../../../shared/ui/ui-empty-state/ui-empty-state.component';
import { UiExportMenuComponent } from '../../../shared/ui/ui-export-menu/ui-export-menu.component';
import {
  DateRangeSelection,
  M3DateRangeDialogComponent,
} from '../../../shared/ui/m3-date-range-dialog/m3-date-range-dialog.component';
import { ImageFallbackDirective } from '../../../shared/directives/image-fallback.directive';
import { M3CardComponent } from '../../../shared/components/card/card.component';
import { M3ButtonComponent } from '../../../shared/components/button/button.component';
import {
  M3ButtonGroupComponent,
  M3ButtonGroupOption,
} from '../../../shared/components/button/button-group.component';
import { M3DialogComponent } from '../../../shared/components/dialog/dialog.component';
import { M3TextFieldComponent } from '../../../shared/components/text-field/text-field.component';
import { M3LoadingIndicatorComponent } from '../../../shared/components/progress/loading-indicator.component';
import { groupVariantsBySize, hasValidProductImage, resolveColorSwatch } from '../domain/product.rules';
import {
  MOVEMENT_QUICK_REASONS,
  MovementFormType,
  MovementOperationLine,
  buildMovementsExportSections,
  buildUniformVariantQuantities,
  calculatePackUnitCost,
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
type MovementVtName =
  | 'movement-form-transform'
  | 'movement-adjust-transform'
  | 'movements-range-transform';

const PAGE_SIZE_OPTIONS: M3ButtonGroupOption[] = [
  { id: '10', label: '10' },
  { id: '20', label: '20' },
  { id: '50', label: '50' },
];

const MOVEMENT_MODE_OPTIONS: M3ButtonGroupOption[] = [
  { id: 'entrada', label: 'Compra', icon: 'add_shopping_cart' },
  { id: 'ajuste', label: 'Ajuste', icon: 'tune' },
];

@Component({
  selector: 'app-inventory-movements',
  standalone: true,
  imports: [
    CommonModule,
    UiPageHeaderComponent,
    UiEmptyStateComponent,
    UiExportMenuComponent,
    M3DateRangeDialogComponent,
    ImageFallbackDirective,
    M3CardComponent,
    M3ButtonComponent,
    M3ButtonGroupComponent,
    M3DialogComponent,
    M3TextFieldComponent,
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
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('searchInput') searchInputRef?: ElementRef<HTMLInputElement>;

  private searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private lastTriggerVt: 'movement-form-transform' | 'movement-adjust-transform' =
    'movement-form-transform';

  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;
  readonly movementModeOptions = MOVEMENT_MODE_OPTIONS;

  // --- List, Date Range & Filter State ---
  readonly searchQuery = signal('');
  readonly showNewMovementDialog = signal(false);
  readonly showDateRangeDialog = signal(false);
  readonly activeVt = signal<MovementVtName | null>(null);
  readonly dialogVtName = signal<'movement-form-transform' | 'movement-adjust-transform'>(
    'movement-form-transform'
  );
  readonly isSubmitting = signal(false);
  readonly isSyncing = signal(false);
  readonly isSwitchingStep = signal(false);

  // --- Movement Wizard State ---
  readonly activeModalStep = signal<MovementModalStep>('ITEMS');
  readonly stepDirection = signal<'forward' | 'backward'>('forward');
  readonly movementType = signal<MovementFormType>('entrada');
  readonly productSearchQuery = signal('');
  readonly selectedProductId = signal('');
  readonly variantQuantities = signal<Record<string, number | null>>({});
  readonly bulkFillInput = signal('6');
  readonly singleQuantityInput = signal('1');
  readonly reason = signal('');
  readonly supplier = signal('');
  readonly invoice = signal('');
  readonly costInput = signal('');
  readonly notes = signal('');

  // --- Wholesale Pack / Dozen Cost Calculator ---
  readonly packCostMode = signal(false);
  readonly packTotalCostText = signal('');
  readonly packUnitsText = signal('12');

  readonly stepMotionClass = computed(() =>
    this.stepDirection() === 'forward' ? 'm3-anim-forward-in' : 'm3-anim-backward-in'
  );

  readonly modalSubtitle = computed(() =>
    this.movementType() === 'entrada'
      ? 'Ingreso por curva y costo actualizado al instante'
      : 'Conteo físico real por talla y color'
  );

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.searchDebounceTimer) {
        clearTimeout(this.searchDebounceTimer);
        this.searchDebounceTimer = null;
      }
    });
  }

  // --- Reactive Data ---
  readonly products = this.productService.products;
  readonly loading = computed(() => this.movementService.isLoading());

  readonly activeProducts = computed(() =>
    this.products().filter((p) => p.status !== 'archived')
  );

  readonly productImageMap = computed(() => {
    const map = new Map<string, string | null>();
    for (const p of this.products()) {
      map.set(p.id, hasValidProductImage(p.image) ? p.image! : null);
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
    if (!query) return list.slice(0, 48);
    return list
      .filter(
        (p) =>
          p.name.toLowerCase().includes(query) ||
          (p.category || '').toLowerCase().includes(query) ||
          (p.barcode || '').toLowerCase().includes(query)
      )
      .slice(0, 48);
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

  readonly calculatedPackUnitCost = computed<number>(() => {
    const packTotal = Number(this.packTotalCostText().trim().replace(',', '.'));
    const packUnits = Number(this.packUnitsText().trim());
    return calculatePackUnitCost(packTotal, packUnits);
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
    return `Listo · ${count} ${count === 1 ? 'variante' : 'variantes'} (${plan.netDelta > 0 ? '+' : ''}${plan.netDelta} uds.)`;
  });

  // --- Filtered Movements, Dates & KPIs ---
  readonly filteredMovements = computed(() => {
    const list = this.enrichedMovements();
    const pendingLocal = this.searchQuery().trim();
    const syncedServer = this.movementService.currentSearchFilter?.() ?? '';
    // Only apply instant local filtering while debounce is still in-flight
    if (pendingLocal && pendingLocal !== syncedServer) {
      return filterMovements(list, pendingLocal);
    }
    return list;
  });

  readonly summary = computed(() => computeMovementsSummary(this.filteredMovements()));

  readonly entradasSharePercent = computed(() => {
    const s = this.summary();
    const total = s.entradasCount + s.ajustesCount;
    if (total <= 0) return 100;
    return Math.round((s.entradasCount / total) * 100);
  });

  readonly distinctSuppliersCount = computed(() => {
    const set = new Set<string>();
    for (const m of this.filteredMovements()) {
      const sup = m.supplier?.trim();
      if (sup) set.add(sup.toLowerCase());
    }
    return set.size;
  });

  readonly activeDateRange = computed(
    () => this.movementService.currentDateRange?.() ?? null
  );

  readonly dateRangeStartInput = computed(
    () => this.activeDateRange()?.start ?? toLocalDateString(new Date())
  );

  readonly dateRangeEndInput = computed(
    () => this.activeDateRange()?.end ?? toLocalDateString(new Date())
  );

  readonly dateRangeButtonLabel = computed(() => {
    const range = this.activeDateRange();
    if (!range) return 'Fechas';
    const fmt = (iso: string) => {
      const [, m, d] = iso.split('-');
      return `${d}/${m}`;
    };
    return range.start === range.end
      ? fmt(range.start)
      : `${fmt(range.start)} – ${fmt(range.end)}`;
  });

  readonly hasActiveFilters = computed(
    () =>
      Boolean(this.searchQuery().trim()) ||
      Boolean(this.activeDateRange()) ||
      this.activeTab() !== 'all'
  );

  readonly activeTab = computed<MovementTabFilter>(() => {
    const current = this.movementService.currentTypeFilter();
    if (current === 'entrada' || current === 'ajuste') return current;
    return 'all';
  });

  readonly activeTabIndex = computed(() => {
    const current = this.activeTab();
    if (current === 'entrada') return 1;
    if (current === 'ajuste') return 2;
    return 0;
  });

  readonly pageSizeSelection = computed(() => [String(this.movementService.pageSize())]);

  readonly exportData = computed(() =>
    buildMovementsExportSections(this.filteredMovements())
  );

  readonly pageRangeLabel = computed(() => {
    const total = this.movementService.totalElements();
    const count = this.filteredMovements().length;
    if (total === 0 || count === 0) return '0 registros';
    const page = this.movementService.currentPage();
    const size = this.movementService.pageSize();
    const start = page * size + 1;
    const end = Math.min(total, start + count - 1);
    return `${start}–${end} de ${total}`;
  });

  ngOnInit(): void {
    const syncedSearch = this.movementService.currentSearchFilter?.() ?? '';
    if (syncedSearch) {
      this.searchQuery.set(syncedSearch);
    }
    this.movementService.fetchPaginatedMovements(0, this.movementService.pageSize());
  }

  // --- Keyboard Accessibility ---
  @HostListener('window:keydown', ['$event'])
  onGlobalKeydown(event: KeyboardEvent): void {
    if (this.showNewMovementDialog() || this.showDateRangeDialog()) return;
    if (event.key === 'F2') {
      event.preventDefault();
      this.searchInputRef?.nativeElement.focus();
      this.searchInputRef?.nativeElement.select();
    }
  }

  onSearchKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.searchQuery()) {
      event.preventDefault();
      this.clearSearch();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.flushServerSearch(this.searchQuery());
    }
  }

  onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchQuery.set(value);
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
    }
    this.searchDebounceTimer = setTimeout(() => {
      this.flushServerSearch(value);
    }, 260);
  }

  clearSearch(): void {
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
      this.searchDebounceTimer = null;
    }
    this.searchQuery.set('');
    this.flushServerSearch('');
  }

  private flushServerSearch(raw: string): void {
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
      this.searchDebounceTimer = null;
    }
    this.movementService.fetchPaginatedMovements(
      0,
      this.movementService.pageSize(),
      this.movementService.currentTypeFilter() || undefined,
      { search: raw.trim() }
    );
  }

  clearAllFilters(): void {
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
      this.searchDebounceTimer = null;
    }
    this.searchQuery.set('');
    this.movementService.fetchPaginatedMovements(0, this.movementService.pageSize(), undefined, {
      search: '',
      startDate: null,
      endDate: null,
    });
  }

  // --- Date Range Picker (Container Transform) ---
  openDateRangeDialog(): void {
    if (this.showDateRangeDialog()) return;
    this.activeVt.set('movements-range-transform');
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.showDateRangeDialog.set(true),
      () => this.activeVt.set(null),
      { isExiting: false }
    );
  }

  closeDateRangeDialog(): void {
    if (!this.showDateRangeDialog()) return;
    this.activeVt.set('movements-range-transform');
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.showDateRangeDialog.set(false),
      () => this.activeVt.set(null),
      { isExiting: true }
    );
  }

  onDateRangeApplied(range: DateRangeSelection): void {
    this.closeDateRangeDialog();
    this.movementService.fetchPaginatedMovements(
      0,
      this.movementService.pageSize(),
      this.movementService.currentTypeFilter() || undefined,
      { startDate: range.start, endDate: range.end }
    );
  }

  clearDateRange(event?: Event): void {
    event?.stopPropagation();
    this.movementService.fetchPaginatedMovements(
      0,
      this.movementService.pageSize(),
      this.movementService.currentTypeFilter() || undefined,
      { startDate: null, endDate: null }
    );
  }

  // --- Tabs & Complete Pagination ---
  setTab(tab: MovementTabFilter): void {
    const typeParam = tab === 'all' ? undefined : tab;
    this.movementService.fetchPaginatedMovements(0, this.movementService.pageSize(), typeParam);
  }

  firstPage(): void {
    if (this.movementService.currentPage() > 0) {
      this.movementService.fetchPaginatedMovements(
        0,
        this.movementService.pageSize(),
        this.movementService.currentTypeFilter() || undefined
      );
    }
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

  lastPage(): void {
    const last = Math.max(0, this.movementService.totalPages() - 1);
    if (this.movementService.currentPage() < last) {
      this.movementService.fetchPaginatedMovements(
        last,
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
  openNewMovementDialog(
    initialType: MovementFormType = 'entrada',
    triggerVt: 'movement-form-transform' | 'movement-adjust-transform' = 'movement-form-transform'
  ): void {
    if (this.showNewMovementDialog()) return;
    this.resetForm(initialType);
    this.lastTriggerVt = triggerVt;
    this.dialogVtName.set(triggerVt);
    this.activeVt.set(triggerVt);
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.showNewMovementDialog.set(true),
      () => this.activeVt.set(null),
      { isExiting: false }
    );
  }

  closeDialog(): void {
    if (!this.showNewMovementDialog() || this.isSubmitting()) return;
    const vt = this.lastTriggerVt;
    this.dialogVtName.set(vt);
    this.activeVt.set(vt);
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

  // --- Wizard Step Directional View Transitions ---
  onStepChange(tabId: string): void {
    const nextStep: MovementModalStep = tabId === 'DETAILS' ? 'DETAILS' : 'ITEMS';
    if (nextStep === this.activeModalStep()) return;
    if (nextStep === 'DETAILS' && !this.canProceedToDetails()) {
      this.toastService.error(
        this.operationPlan().error || 'Selecciona una prenda y cantidades válidas.'
      );
      return;
    }
    this.transitionToStep(nextStep);
  }

  goToDetailsStep(): void {
    if (!this.canProceedToDetails()) {
      this.toastService.error(
        this.operationPlan().error || 'Selecciona una prenda y cantidades válidas.'
      );
      return;
    }
    this.transitionToStep('DETAILS');
  }

  goToItemsStep(): void {
    this.transitionToStep('ITEMS');
  }

  private transitionToStep(nextStep: MovementModalStep): void {
    if (nextStep === this.activeModalStep()) return;
    const isBackward = nextStep === 'ITEMS';
    this.stepDirection.set(isBackward ? 'backward' : 'forward');

    this.isSwitchingStep.set(true);
    this.appRef.tick();
    this.stageOverlay.runViewTransition(
      () => this.activeModalStep.set(nextStep),
      () => this.isSwitchingStep.set(false),
      { isExiting: isBackward, rootClass: 'vt-wizard-step' }
    );
  }

  onMovementModeChange(values: string[]): void {
    const nextType = values[0];
    if (nextType !== 'entrada' && nextType !== 'ajuste') return;
    if (nextType === this.movementType()) return;

    this.movementType.set(nextType);
    this.variantQuantities.set({});
    this.packCostMode.set(false);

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
    this.costInput.set(product.cost > 0 ? String(product.cost) : '');
    this.packCostMode.set(false);
    this.packTotalCostText.set('');
    this.singleQuantityInput.set(
      this.movementType() === 'ajuste' ? String(product.stock) : '1'
    );
  }

  clearSelectedProduct(): void {
    this.selectedProductId.set('');
    this.variantQuantities.set({});
    this.costInput.set('');
    this.packCostMode.set(false);
    this.packTotalCostText.set('');
    this.singleQuantityInput.set('1');
  }

  onBulkFillInput(event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const cleaned = inputEl.value.replace(/[^0-9]/g, '');
    if (cleaned !== inputEl.value) {
      inputEl.value = cleaned;
    }
    this.bulkFillInput.set(cleaned);
  }

  applyBulkFillToVariants(): void {
    const product = this.selectedProduct();
    if (!product?.variants?.length) return;
    const parsed = Number.parseInt(this.bulkFillInput().trim(), 10);
    if (!Number.isFinite(parsed) || (this.movementType() === 'entrada' && parsed <= 0)) {
      this.toastService.warning('Ingresa una cantidad mayor a 0 para llenar la curva.');
      return;
    }
    this.variantQuantities.set(buildUniformVariantQuantities(product.variants, parsed));
  }

  clearVariantQuantities(): void {
    this.variantQuantities.set({});
  }

  onVariantInput(variantId: string, event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const cleaned = inputEl.value.replace(/[^0-9]/g, '');
    if (cleaned !== inputEl.value) {
      inputEl.value = cleaned;
    }

    const parsed = cleaned === '' ? null : Number.parseInt(cleaned, 10);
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

  // --- Wholesale Pack / Dozen Calculator ---
  togglePackCostMode(): void {
    const next = !this.packCostMode();
    this.packCostMode.set(next);
    if (next && !this.packTotalCostText() && this.parsedUnitCost() > 0) {
      const units = Number.parseInt(this.packUnitsText(), 10) || 12;
      const estimated = Math.round(this.parsedUnitCost() * units * 100) / 100;
      this.packTotalCostText.set(String(estimated));
    }
  }

  updatePackTotalCost(val: string): void {
    this.packTotalCostText.set(val);
    this.syncUnitCostFromPack();
  }

  updatePackUnits(val: string): void {
    this.packUnitsText.set(val.replace(/[^0-9]/g, ''));
    this.syncUnitCostFromPack();
  }

  private syncUnitCostFromPack(): void {
    const unit = this.calculatedPackUnitCost();
    if (unit > 0) {
      this.costInput.set(Number.isInteger(unit) ? String(unit) : unit.toFixed(2));
    }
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

  // --- Submit (Atomic Batch Endpoint + Zero Stale-Product Cost Overwrite) ---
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
      const batchLines: MovementBatchLineInput[] = plan.lines.map((line) => ({
        type,
        data: {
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
        },
      }));

      let succeededCount = 0;

      if (typeof this.movementService.registerBatch === 'function') {
        const createdBatch = await this.movementService.registerBatch(batchLines);
        succeededCount = createdBatch?.length ?? 0;
      } else {
        // Fallback for legacy single-line mocks
        for (const item of batchLines) {
          const created =
            item.type === 'entrada'
              ? await this.movementService.registerEntrada(item.data, true)
              : await this.movementService.registerAjuste(item.data, true);
          if (created) succeededCount++;
        }
        if (succeededCount > 0) {
          await Promise.all([
            this.productService.forceSync(),
            this.movementService.fetchPaginatedMovements(
              0,
              this.movementService.pageSize(),
              this.movementService.currentTypeFilter() || undefined
            ),
          ]);
          this.movementService.notifyInventoryChanged();
        }
      }

      if (succeededCount === 0) {
        this.toastService.error(
          'No se pudo registrar el movimiento en el servidor. Intenta nuevamente.'
        );
        return;
      }

      const label =
        type === 'entrada'
          ? `Compra registrada (+${plan.absoluteUnits} uds.)`
          : `Ajuste aplicado (${plan.netDelta >= 0 ? '+' : ''}${plan.netDelta} uds.)`;
      this.toastService.success(label);
      this.isSubmitting.set(false);
      this.closeDialog();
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
    this.bulkFillInput.set('6');
    this.singleQuantityInput.set('1');
    this.reason.set('');
    this.supplier.set('');
    this.invoice.set('');
    this.costInput.set('');
    this.notes.set('');
    this.packCostMode.set(false);
    this.packTotalCostText.set('');
    this.packUnitsText.set('12');
  }

  // --- Display Helpers ---
  async copyMovementCode(code?: string): Promise<void> {
    if (!code || typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(code);
      this.toastService.info(`Folio ${code} copiado`);
    } catch {
      // Ignore clipboard permission errors silently
    }
  }

  productImage(productId: string): string | null {
    return this.productImageMap().get(productId) ?? null;
  }

  validImageUrl(raw?: string | null): string | null {
    return hasValidProductImage(raw) ? raw! : null;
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
