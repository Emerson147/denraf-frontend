import {
  ApplicationRef,
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  ElementRef,
  HostListener,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { Subject } from 'rxjs';
import { ProductService } from '../../../core/services/product.service';
import { BackendAuthService } from '../../../core/services/backend-auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { ExportService } from '../../../core/services/export.service';
import { StageOverlayService } from '../../../core/dialog/stage-overlay.service';
import { toLocalDateString } from '../../../core/utils/date.utils';
import { Product, ProductVariant } from '../../../core/models';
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
import { M3CheckboxComponent } from '../../../shared/components/checkbox/checkbox.component';
import { M3DialogComponent } from '../../../shared/components/dialog/dialog.component';
import { M3LoadingIndicatorComponent } from '../../../shared/components/progress/loading-indicator.component';
import {
  ProductSortDirection,
  ProductSortField,
  ProductStockStatus,
  SizeVariantGroup,
  buildInventoryExportSections,
  computeInventorySummary,
  computeStockStatusCounts,
  filterProducts,
  getCategoryIcon,
  getProductMarginPercent,
  groupVariantsBySize,
  hasValidProductImage,
  paginateProducts,
  resolveColorSwatch,
  resolveProductStockStatus,
  sortProducts,
} from '../domain/product.rules';
import {
  ProductFormModalComponent,
  ProductFormStep,
  ProductSavePayload,
} from '../ui/product-form-modal/product-form-modal.component';

export type ProductVtName =
  | 'product-form-transform'
  | 'product-archive-transform'
  | 'products-filters-transform';

export type CatalogStatusFilter = 'active' | 'archived';

const VIEW_MODE_OPTIONS: M3ButtonGroupOption[] = [
  { id: 'list', label: 'Lista', icon: 'table_rows', iconOnly: true },
  { id: 'grid', label: 'Grilla', icon: 'grid_view', iconOnly: true },
];

const PAGE_SIZE_OPTIONS: M3ButtonGroupOption[] = [
  { id: '10', label: '10' },
  { id: '20', label: '20' },
  { id: '50', label: '50' },
];

const STOCK_STATUS_OPTIONS: readonly {
  readonly id: ProductStockStatus;
  readonly label: string;
  readonly shortLabel: string;
  readonly icon: string;
}[] = [
  { id: 'all', label: 'Todos', shortLabel: 'Todos', icon: 'inventory_2' },
  { id: 'healthy', label: 'Saludable', shortLabel: 'OK', icon: 'check_circle' },
  { id: 'low', label: 'Stock Bajo', shortLabel: 'Bajo', icon: 'warning' },
  { id: 'out', label: 'Agotado', shortLabel: 'Agot.', icon: 'block' },
];

/**
 * M3 Expressive Inventory Products Catalog.
 * Features a viewport-locked desktop console, compact 4-column balance strip,
 * single primary Stock Health glider + M3 Container Transform Filters popover
 * (Category, Active/Archived catalog scope, Missing-cost audit), live variant
 * stock steppers, RBAC read-only mode for VENDOR, and backend-confirmed mutations.
 */
@Component({
  selector: 'app-productos-page',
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
    M3CheckboxComponent,
    M3DialogComponent,
    M3LoadingIndicatorComponent,
    ProductFormModalComponent,
  ],
  templateUrl: './productos-page.component.html',
  styleUrls: ['./productos-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductosPageComponent {
  readonly productService = inject(ProductService);
  private readonly authService = inject(BackendAuthService, { optional: true });
  private readonly toast = inject(ToastService);
  private readonly exportService = inject(ExportService);
  private readonly stageOverlay = inject(StageOverlayService);
  private readonly appRef = inject(ApplicationRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly viewModeOptions = VIEW_MODE_OPTIONS;
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;
  readonly stockStatusOptions = STOCK_STATUS_OPTIONS;

  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;
  @ViewChild('filtersAnchor') filtersAnchor?: ElementRef<HTMLElement>;

  private readonly searchSubject = new Subject<string>();
  private readonly debouncedSearch = signal('');

  // RBAC: POST/PUT/PATCH/DELETE /api/productos/** are ADMIN-only in Spring SecurityConfig
  readonly canManageProducts = computed(() => {
    const user = this.authService?.currentUser?.();
    return !user || user.rol === 'ADMIN';
  });

  // Catalog, filters, sorting, and view state
  readonly products = this.productService.products;
  readonly viewMode = signal<'list' | 'grid'>('list');
  readonly selectedProducts = signal<string[]>([]);
  readonly searchQuery = signal('');
  readonly selectedCategory = signal<string | null>(null);
  readonly selectedStockStatus = signal<ProductStockStatus>('all');
  readonly catalogStatusFilter = signal<CatalogStatusFilter>('active');
  readonly onlyMissingCost = signal(false);
  readonly sortField = signal<ProductSortField>('name');
  readonly sortDirection = signal<ProductSortDirection>('asc');
  readonly expandedTableProductId = signal<string | null>(null);
  readonly updatingVariantKey = signal<string | null>(null);
  readonly reactivatingId = signal<string | null>(null);
  readonly isSavingProduct = signal(false);

  // Filters Popover + Container Transform
  readonly filtersPopoverOpen = signal(false);
  readonly filtersTriggerSource = signal<'desktop' | 'mobile'>('desktop');

  // Pagination
  readonly currentPage = signal(1);
  readonly pageSize = signal(10);

  // Dialog & Container Transform state
  readonly activeVt = signal<ProductVtName | null>(null);
  readonly isSwitchingViewMode = signal(false);
  readonly formTriggerId = signal<string | null>(null);
  readonly formInitialStep = signal<ProductFormStep>('INFO');
  readonly isDialogOpen = signal(false);
  readonly editingProduct = signal<Product | null>(null);
  readonly isDuplicateMode = signal(false);

  readonly archiveDialogOpen = signal(false);
  readonly archiveTargets = signal<Product[]>([]);
  readonly archiveTriggerId = signal<string | null>(null);
  readonly isArchiving = signal(false);

  // Active vs Archived catalog slices
  readonly activeCatalogProducts = computed(() =>
    this.products().filter((p) => p.status !== 'archived')
  );

  readonly archivedCatalogProducts = computed(() =>
    this.products().filter((p) => p.status === 'archived')
  );

  readonly scopedProducts = computed(() =>
    this.catalogStatusFilter() === 'archived'
      ? this.archivedCatalogProducts()
      : this.activeCatalogProducts()
  );

  readonly missingCostCount = computed(
    () => this.activeCatalogProducts().filter((p) => (p.cost || 0) <= 0).length
  );

  // Real-time operational KPIs strictly over active catalog
  readonly summary = computed(() => computeInventorySummary(this.activeCatalogProducts()));

  readonly activeCategoriesCount = computed(() => {
    const cats = new Set(
      this.activeCatalogProducts()
        .map((p) => p.category)
        .filter((c): c is string => Boolean(c && c.trim()))
    );
    return cats.size;
  });

  readonly headerSubtitle = computed(() => {
    const s = this.summary();
    const archivedCount = this.archivedCatalogProducts().length;
    const archivedPart = archivedCount > 0 ? ` · ${archivedCount} archivadas` : '';
    return `${s.totalSkus} prendas · ${s.totalUnits} unidades · ${s.totalVariants} variantes${archivedPart}`;
  });

  readonly alertTotalCount = computed(() => this.summary().lowCount + this.summary().outCount);

  readonly costSharePercent = computed(() => {
    const retail = this.summary().retailValue;
    if (retail <= 0) return 0;
    return Math.min(100, Math.max(0, Math.round((this.summary().costValue / retail) * 100)));
  });

  readonly healthDistribution = computed(() => {
    const s = this.summary();
    const total = s.totalSkus;
    if (total <= 0) {
      return { healthy: 0, low: 0, out: 0 };
    }
    return {
      healthy: Math.round((s.healthyCount / total) * 100),
      low: Math.round((s.lowCount / total) * 100),
      out: Math.round((s.outCount / total) * 100),
    };
  });

  readonly categories = computed(() => {
    const cats = new Set(
      this.scopedProducts()
        .map((p) => p.category)
        .filter((c): c is string => Boolean(c && c.trim()))
    );
    return Array.from(cats).sort((a, b) => a.localeCompare(b, 'es'));
  });

  readonly stockStatusIndex = computed(() => {
    const idx = STOCK_STATUS_OPTIONS.findIndex((o) => o.id === this.selectedStockStatus());
    return idx >= 0 ? idx : 0;
  });

  private readonly preStockFiltered = computed(() => {
    let result = filterProducts(
      this.scopedProducts(),
      this.selectedCategory(),
      null,
      this.debouncedSearch(),
      'all'
    );
    if (this.onlyMissingCost()) {
      result = result.filter((p) => (p.cost || 0) <= 0);
    }
    return result;
  });

  readonly stockCounts = computed(() => computeStockStatusCounts(this.preStockFiltered()));

  readonly filteredProducts = computed(() => {
    let filtered = filterProducts(
      this.scopedProducts(),
      this.selectedCategory(),
      null,
      this.debouncedSearch(),
      this.selectedStockStatus()
    );
    if (this.onlyMissingCost()) {
      filtered = filtered.filter((p) => (p.cost || 0) <= 0);
    }
    return sortProducts(filtered, this.sortField(), this.sortDirection());
  });

  readonly secondaryFilterCount = computed(() => {
    let count = 0;
    if (this.selectedCategory() !== null) count++;
    if (this.catalogStatusFilter() === 'archived') count++;
    if (this.onlyMissingCost()) count++;
    return count;
  });

  readonly hasActiveFilters = computed(
    () =>
      this.selectedCategory() !== null ||
      this.selectedStockStatus() !== 'all' ||
      this.catalogStatusFilter() === 'archived' ||
      this.onlyMissingCost() ||
      this.searchQuery().trim().length > 0
  );

  private readonly pageData = computed(() =>
    paginateProducts(this.filteredProducts(), this.currentPage(), this.pageSize())
  );

  readonly paginatedProducts = computed(() => this.pageData().items);
  readonly totalPages = computed(() => this.pageData().totalPages);

  readonly pageRangeLabel = computed(() => {
    const total = this.filteredProducts().length;
    if (total === 0) return '0 de 0';
    const safePage = Math.min(this.currentPage(), this.totalPages());
    const start = (safePage - 1) * this.pageSize() + 1;
    const end = Math.min(total, safePage * this.pageSize());
    return `${start}–${end} de ${total}`;
  });

  readonly isAllVisibleSelected = computed(() => {
    const visible = this.paginatedProducts();
    if (visible.length === 0) return false;
    const selected = this.selectedProducts();
    return visible.every((p) => selected.includes(p.id));
  });

  readonly isSomeVisibleSelected = computed(() => {
    const visible = this.paginatedProducts();
    if (visible.length === 0) return false;
    const selected = this.selectedProducts();
    const count = visible.filter((p) => selected.includes(p.id)).length;
    return count > 0 && count < visible.length;
  });

  readonly selectedProductObjects = computed(() => {
    const selectedIds = new Set(this.selectedProducts());
    return this.products().filter((p) => selectedIds.has(p.id));
  });

  readonly exportData = computed(() => buildInventoryExportSections(this.filteredProducts()));

  readonly archiveHeadline = computed(() => {
    const count = this.archiveTargets().length;
    return count > 1 ? `Archivar ${count} prendas` : 'Archivar prenda';
  });

  readonly archiveSubtitle = computed(() => {
    const targets = this.archiveTargets();
    if (targets.length === 1) return targets[0].name;
    return `${targets.length} productos seleccionados del catálogo`;
  });

  constructor() {
    const subscription = this.searchSubject
      .pipe(debounceTime(200), distinctUntilChanged())
      .subscribe((value) => {
        this.debouncedSearch.set(value);
      });

    this.destroyRef.onDestroy(() => subscription.unsubscribe());
  }

  @HostListener('window:keydown.f2', ['$event'])
  onF2Key(event: Event): void {
    event.preventDefault();
    this.searchInput?.nativeElement?.focus();
    this.searchInput?.nativeElement?.select();
  }

  @HostListener('window:keydown.escape', ['$event'])
  onEscapeKey(event: Event): void {
    if (this.filtersPopoverOpen()) {
      event.preventDefault();
      this.closeFiltersPopover();
      return;
    }
    if (this.isDialogOpen() || this.archiveDialogOpen()) return;
    if (this.searchQuery().trim().length > 0) {
      event.preventDefault();
      this.onSearchChange('');
    }
  }

  @HostListener('document:pointerdown', ['$event'])
  onDocumentPointerDown(event: PointerEvent): void {
    if (!this.filtersPopoverOpen()) return;
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (this.filtersAnchor?.nativeElement.contains(target)) return;
    if (target.closest('[data-products-filters-trigger]')) return;
    this.closeFiltersPopover();
  }

  private runContainerTransform(
    vtName: ProductVtName,
    mutate: () => void,
    onDone?: () => void,
    isExiting = false,
    rootClass?: string
  ): void {
    this.activeVt.set(vtName);
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      mutate,
      () => {
        this.activeVt.set(null);
        onDone?.();
      },
      { isExiting, rootClass }
    );
  }

  toggleFiltersPopover(source: 'desktop' | 'mobile' = 'desktop'): void {
    if (this.filtersPopoverOpen()) {
      this.closeFiltersPopover();
      return;
    }
    this.filtersTriggerSource.set(source);
    this.runContainerTransform(
      'products-filters-transform',
      () => this.filtersPopoverOpen.set(true),
      undefined,
      false,
      'vt-notif-popover'
    );
  }

  closeFiltersPopover(): void {
    if (!this.filtersPopoverOpen()) return;
    this.runContainerTransform(
      'products-filters-transform',
      () => this.filtersPopoverOpen.set(false),
      undefined,
      true,
      'vt-notif-popover'
    );
  }

  syncCatalog(): void {
    this.productService.forceSync().then(() => {
      this.toast.info('Catálogo sincronizado');
    });
  }

  onSearchChange(value: string): void {
    this.searchQuery.set(value);
    this.searchSubject.next(value);
    if (!value.trim()) {
      this.debouncedSearch.set('');
    }
    this.currentPage.set(1);
  }

  onViewModeSelection(selection: string[]): void {
    const next = selection[0];
    if ((next !== 'list' && next !== 'grid') || next === this.viewMode()) return;

    this.isSwitchingViewMode.set(true);
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.viewMode.set(next),
      () => this.isSwitchingViewMode.set(false),
      { rootClass: 'vt-view-switch' }
    );
  }

  productThumbVtName(productId: string, surface: 'list' | 'grid'): string | null {
    if (!this.isSwitchingViewMode() || this.viewMode() !== surface) return null;
    const safeId = productId.replace(/[^a-zA-Z0-9_-]/g, '');
    return `prod-img-${safeId}`;
  }

  onPageSizeSelection(selection: string[]): void {
    const size = Number.parseInt(selection[0] ?? '10', 10);
    if (Number.isFinite(size) && size !== this.pageSize()) {
      this.pageSize.set(size);
      this.currentPage.set(1);
    }
  }

  firstPage(): void {
    this.currentPage.set(1);
  }

  nextPage(): void {
    if (this.currentPage() < this.totalPages()) {
      this.currentPage.update((p) => p + 1);
    }
  }

  prevPage(): void {
    if (this.currentPage() > 1) {
      this.currentPage.update((p) => p - 1);
    }
  }

  lastPage(): void {
    this.currentPage.set(this.totalPages());
  }

  applyCategory(category: string | null): void {
    if (category === null || this.selectedCategory() === category) {
      this.selectedCategory.set(null);
    } else {
      this.selectedCategory.set(category);
    }
    this.currentPage.set(1);
  }

  applyStockStatus(status: ProductStockStatus): void {
    this.selectedStockStatus.set(status);
    this.currentPage.set(1);
  }

  setCatalogStatusFilter(status: CatalogStatusFilter): void {
    if (this.catalogStatusFilter() === status) return;
    this.catalogStatusFilter.set(status);
    this.selectedCategory.set(null);
    this.selectedProducts.set([]);
    this.expandedTableProductId.set(null);
    this.currentPage.set(1);
  }

  toggleMissingCostFilter(onlyMissing?: boolean): void {
    const next = onlyMissing !== undefined ? onlyMissing : !this.onlyMissingCost();
    this.onlyMissingCost.set(next);
    if (next && this.catalogStatusFilter() === 'archived') {
      this.catalogStatusFilter.set('active');
    }
    this.currentPage.set(1);
  }

  resetSecondaryFilters(): void {
    this.selectedCategory.set(null);
    this.catalogStatusFilter.set('active');
    this.onlyMissingCost.set(false);
    this.currentPage.set(1);
  }

  toggleAlertsFilter(): void {
    if (this.catalogStatusFilter() === 'archived') {
      this.catalogStatusFilter.set('active');
    }
    const current = this.selectedStockStatus();
    if (current === 'low' || current === 'out') {
      this.applyStockStatus('all');
    } else if (this.summary().outCount > 0) {
      this.applyStockStatus('out');
    } else if (this.summary().lowCount > 0) {
      this.applyStockStatus('low');
    }
  }

  toggleSort(field: ProductSortField): void {
    if (this.sortField() === field) {
      this.sortDirection.update((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      this.sortField.set(field);
      this.sortDirection.set(field === 'name' ? 'asc' : 'desc');
    }
    this.currentPage.set(1);
  }

  sortIcon(field: ProductSortField): string {
    if (this.sortField() !== field) return 'unfold_more';
    return this.sortDirection() === 'asc' ? 'arrow_upward' : 'arrow_downward';
  }

  ariaSort(field: ProductSortField): 'ascending' | 'descending' | 'none' {
    if (this.sortField() !== field) return 'none';
    return this.sortDirection() === 'asc' ? 'ascending' : 'descending';
  }

  clearFilters(): void {
    this.selectedCategory.set(null);
    this.selectedStockStatus.set('all');
    this.catalogStatusFilter.set('active');
    this.onlyMissingCost.set(false);
    this.searchQuery.set('');
    this.debouncedSearch.set('');
    this.currentPage.set(1);
  }

  toggleSelection(productId: string): void {
    if (!this.canManageProducts()) return;
    const current = this.selectedProducts();
    if (current.includes(productId)) {
      this.selectedProducts.set(current.filter((id) => id !== productId));
    } else {
      this.selectedProducts.set([...current, productId]);
    }
  }

  toggleAllSelection(): void {
    if (!this.canManageProducts()) return;
    const currentPaginated = this.paginatedProducts().map((p) => p.id);
    const selected = this.selectedProducts();
    const allVisibleSelected = currentPaginated.every((id) => selected.includes(id));

    if (allVisibleSelected) {
      this.selectedProducts.set(selected.filter((id) => !currentPaginated.includes(id)));
    } else {
      this.selectedProducts.set(Array.from(new Set([...selected, ...currentPaginated])));
    }
  }

  clearSelection(): void {
    this.selectedProducts.set([]);
  }

  openCreate(): void {
    if (!this.canManageProducts() || this.isDialogOpen()) return;
    this.editingProduct.set(null);
    this.isDuplicateMode.set(false);
    this.formInitialStep.set('INFO');
    this.formTriggerId.set('create');
    this.runContainerTransform('product-form-transform', () => {
      this.isDialogOpen.set(true);
    });
  }

  openEdit(productId: string, triggerKey?: string, initialStep: ProductFormStep = 'INFO'): void {
    if (!this.canManageProducts() || this.isDialogOpen()) return;
    const product = this.products().find((p) => p.id === productId);
    if (!product) return;
    this.editingProduct.set(product);
    this.isDuplicateMode.set(false);
    this.formInitialStep.set(initialStep);
    this.formTriggerId.set(triggerKey ?? `table:${product.id}`);
    this.runContainerTransform('product-form-transform', () => {
      this.isDialogOpen.set(true);
    });
  }

  openDuplicate(productId: string, triggerKey?: string): void {
    if (!this.canManageProducts() || this.isDialogOpen()) return;
    const product = this.products().find((p) => p.id === productId);
    if (!product) return;
    this.editingProduct.set(product);
    this.isDuplicateMode.set(true);
    this.formInitialStep.set('INFO');
    this.formTriggerId.set(triggerKey ?? `dup-table:${product.id}`);
    this.runContainerTransform('product-form-transform', () => {
      this.isDialogOpen.set(true);
    });
  }

  closeDialog(): void {
    if (!this.isDialogOpen()) return;
    this.runContainerTransform(
      'product-form-transform',
      () => this.isDialogOpen.set(false),
      () => {
        this.editingProduct.set(null);
        this.isDuplicateMode.set(false);
        this.formInitialStep.set('INFO');
        this.formTriggerId.set(null);
      },
      true
    );
  }

  async onProductSaved(payload: ProductSavePayload): Promise<void> {
    if (!this.canManageProducts() || this.isSavingProduct()) return;
    this.isSavingProduct.set(true);
    try {
      if (payload.editingId) {
        if (this.productService.updateProductAsync) {
          await this.productService.updateProductAsync(payload.editingId, payload.data);
        } else {
          this.productService.updateProduct(payload.editingId, payload.data);
        }
        this.toast.success('Prenda actualizada');
        this.closeDialog();
      } else {
        if (this.productService.createProductAsync) {
          await this.productService.createProductAsync(payload.data);
        } else {
          this.productService.addProduct(payload.data);
        }
        this.toast.success('Nueva prenda registrada');
        this.closeDialog();
      }
    } catch (error) {
      const msg =
        error instanceof Error && error.message
          ? error.message
          : 'No se pudo guardar la prenda en el servidor.';
      this.toast.error(msg);
    } finally {
      this.isSavingProduct.set(false);
    }
  }

  toggleTableRow(productId: string): void {
    this.expandedTableProductId.set(
      this.expandedTableProductId() === productId ? null : productId
    );
  }

  onRowKeydown(event: KeyboardEvent, product: Product): void {
    const target = event.target as HTMLElement | null;
    if (target && target.closest('button, input, a, m3-checkbox')) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (product.variants && product.variants.length > 0) {
        this.toggleTableRow(product.id);
      } else if (this.canManageProducts()) {
        this.openEdit(product.id);
      }
    }
  }

  async adjustVariantStock(
    product: Product,
    variant: ProductVariant,
    delta: number
  ): Promise<void> {
    if (!this.canManageProducts()) return;
    if (delta < 0 && variant.stock <= 0) return;
    const key = `${product.id}:${variant.id}`;
    if (this.updatingVariantKey() === key) return;

    this.updatingVariantKey.set(key);
    try {
      const ok = await this.productService.updateStockAsync(product.id, delta, variant.id, {
        size: variant.size,
        color: variant.color,
      });
      if (!ok) {
        this.toast.error('No se pudo actualizar el stock de la variante.');
      }
    } catch {
      this.toast.error('Error al sincronizar el ajuste de stock.');
    } finally {
      this.updatingVariantKey.set(null);
    }
  }

  async reactivateProduct(product: Product): Promise<void> {
    if (!this.canManageProducts() || this.reactivatingId()) return;
    this.reactivatingId.set(product.id);
    try {
      const restored = await this.productService.reactivateProduct(product.id);
      if (restored) {
        this.toast.success(`"${product.name}" reactivada en el catálogo activo`);
      }
    } finally {
      this.reactivatingId.set(null);
    }
  }

  requestArchiveSingle(product: Product, triggerKey?: string): void {
    if (!this.canManageProducts() || this.archiveDialogOpen()) return;
    this.archiveTargets.set([product]);
    this.archiveTriggerId.set(triggerKey ?? `table:${product.id}`);
    this.runContainerTransform('product-archive-transform', () => {
      this.archiveDialogOpen.set(true);
    });
  }

  requestArchiveBulk(): void {
    if (!this.canManageProducts()) return;
    const targets = this.selectedProductObjects();
    if (targets.length === 0 || this.archiveDialogOpen()) return;
    this.archiveTargets.set(targets);
    this.archiveTriggerId.set('bulk-archive');
    this.runContainerTransform('product-archive-transform', () => {
      this.archiveDialogOpen.set(true);
    });
  }

  closeArchiveDialog(): void {
    if (!this.archiveDialogOpen() || this.isArchiving()) return;
    this.runContainerTransform(
      'product-archive-transform',
      () => this.archiveDialogOpen.set(false),
      () => {
        this.archiveTargets.set([]);
        this.archiveTriggerId.set(null);
      },
      true
    );
  }

  async confirmArchive(): Promise<void> {
    const targets = this.archiveTargets();
    if (targets.length === 0 || this.isArchiving()) return;

    this.isArchiving.set(true);
    let archivedCount = 0;
    let failedCount = 0;

    try {
      for (const product of targets) {
        const ok = await this.productService.deleteProduct(product.id);
        if (ok) archivedCount++;
        else failedCount++;
      }

      if (archivedCount > 0) {
        const archivedIds = new Set(targets.map((t) => t.id));
        this.selectedProducts.update((ids) => ids.filter((id) => !archivedIds.has(id)));
        this.toast.success(
          archivedCount === 1
            ? 'Prenda archivada del inventario activo'
            : `${archivedCount} prendas archivadas del inventario activo`
        );
      }

      if (failedCount > 0) {
        this.toast.error(`No se pudieron archivar ${failedCount} prendas.`);
      }
    } finally {
      this.isArchiving.set(false);
      this.closeArchiveDialog();
    }
  }

  async exportSelectedToExcel(): Promise<void> {
    const selected = this.selectedProductObjects();
    if (selected.length === 0) return;
    const sections = buildInventoryExportSections(selected);
    const filename = `inventario-seleccion-${toLocalDateString(new Date())}`;
    await this.exportService.exportToExcel(sections['Catálogo Productos'], filename, 'Selección');
    this.toast.success(`Exportadas ${selected.length} prendas seleccionadas`);
  }

  countProductsByCategory(category: string): number {
    return this.scopedProducts().filter((p) => p.category === category).length;
  }

  stockStatusCount(status: ProductStockStatus): number {
    return this.stockCounts()[status];
  }

  productStockStatus(product: Product): Exclude<ProductStockStatus, 'all'> {
    return resolveProductStockStatus(product);
  }

  productMargin(product: Product): number {
    return getProductMarginPercent(product);
  }

  hasValidImage(product: Product): boolean {
    return hasValidProductImage(product.image);
  }

  isMissingCost(product: Product): boolean {
    return (product.cost || 0) <= 0;
  }

  getCategoryIcon(category: string): string {
    return getCategoryIcon(category);
  }

  colorSwatch(color: string): string {
    return resolveColorSwatch(color);
  }

  groupedVariants(product: Product): SizeVariantGroup[] {
    return groupVariantsBySize(product.variants);
  }

  uniqueSizesCount(product: Product): number {
    if (!product.variants || product.variants.length === 0) return product.sizes?.length || 0;
    return new Set(product.variants.map((v) => v.size)).size;
  }

  uniqueColorsCount(product: Product): number {
    if (!product.variants || product.variants.length === 0) return product.colors?.length || 0;
    return new Set(product.variants.map((v) => v.color)).size;
  }
}
