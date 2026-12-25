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
import { M3ChipComponent } from '../../../shared/components/chip/chip.component';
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

export type ProductVtName = 'product-form-transform' | 'product-archive-transform';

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
  readonly icon: string;
}[] = [
  { id: 'all', label: 'Todos', icon: 'inventory_2' },
  { id: 'healthy', label: 'Saludable', icon: 'check_circle' },
  { id: 'low', label: 'Stock Bajo', icon: 'warning' },
  { id: 'out', label: 'Agotado', icon: 'block' },
];

/**
 * M3 Expressive Inventory Products Catalog.
 * Owns real-time KPIs, dynamic category & stock-health filters, sortable table with
 * inline variant quick-stock adjustments, fashion-retail 4:5 portrait grid, functional
 * batch export/archive actions, and Container Transform dialogs.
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
    M3ChipComponent,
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
  private readonly toast = inject(ToastService);
  private readonly exportService = inject(ExportService);
  private readonly stageOverlay = inject(StageOverlayService);
  private readonly appRef = inject(ApplicationRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly viewModeOptions = VIEW_MODE_OPTIONS;
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;
  readonly stockStatusOptions = STOCK_STATUS_OPTIONS;

  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;

  private readonly searchSubject = new Subject<string>();
  private readonly debouncedSearch = signal('');

  // Catalog, filters, sorting, and view state
  readonly products = this.productService.products;
  readonly viewMode = signal<'list' | 'grid'>('list');
  readonly selectedProducts = signal<string[]>([]);
  readonly searchQuery = signal('');
  readonly selectedCategory = signal<string | null>(null);
  readonly selectedStockStatus = signal<ProductStockStatus>('all');
  readonly sortField = signal<ProductSortField>('name');
  readonly sortDirection = signal<ProductSortDirection>('asc');
  readonly expandedTableProductId = signal<string | null>(null);
  readonly updatingVariantKey = signal<string | null>(null);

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

  // Real-time domain computations
  readonly summary = computed(() => computeInventorySummary(this.products()));

  readonly headerSubtitle = computed(() => {
    const s = this.summary();
    return `${s.totalSkus} prendas · ${s.totalUnits} unidades · ${s.totalVariants} variantes`;
  });

  readonly alertTotalCount = computed(() => this.summary().lowCount + this.summary().outCount);

  readonly categories = computed(() => {
    const cats = new Set(
      this.products()
        .map((p) => p.category)
        .filter((c): c is string => Boolean(c && c.trim()))
    );
    return Array.from(cats).sort((a, b) => a.localeCompare(b, 'es'));
  });

  private readonly categoryAndSearchFiltered = computed(() =>
    filterProducts(
      this.products(),
      this.selectedCategory(),
      null,
      this.debouncedSearch(),
      'all'
    )
  );

  readonly stockCounts = computed(() =>
    computeStockStatusCounts(this.categoryAndSearchFiltered())
  );

  readonly filteredProducts = computed(() => {
    const filtered = filterProducts(
      this.products(),
      this.selectedCategory(),
      null,
      this.debouncedSearch(),
      this.selectedStockStatus()
    );
    return sortProducts(filtered, this.sortField(), this.sortDirection());
  });

  readonly hasActiveFilters = computed(
    () =>
      this.selectedCategory() !== null ||
      this.selectedStockStatus() !== 'all' ||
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
    if (this.isDialogOpen() || this.archiveDialogOpen()) return;
    if (this.searchQuery().trim().length > 0) {
      event.preventDefault();
      this.onSearchChange('');
    }
  }

  private runContainerTransform(
    vtName: ProductVtName,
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

  toggleAlertsFilter(): void {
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
    this.searchQuery.set('');
    this.debouncedSearch.set('');
    this.currentPage.set(1);
  }

  toggleSelection(productId: string): void {
    const current = this.selectedProducts();
    if (current.includes(productId)) {
      this.selectedProducts.set(current.filter((id) => id !== productId));
    } else {
      this.selectedProducts.set([...current, productId]);
    }
  }

  toggleAllSelection(): void {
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
    if (this.isDialogOpen()) return;
    this.editingProduct.set(null);
    this.isDuplicateMode.set(false);
    this.formInitialStep.set('INFO');
    this.formTriggerId.set('create');
    this.runContainerTransform('product-form-transform', () => {
      this.isDialogOpen.set(true);
    });
  }

  openEdit(productId: string, triggerKey?: string, initialStep: ProductFormStep = 'INFO'): void {
    if (this.isDialogOpen()) return;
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
    if (this.isDialogOpen()) return;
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

  onProductSaved(payload: ProductSavePayload): void {
    if (payload.editingId) {
      const success = this.productService.updateProduct(payload.editingId, payload.data);
      if (success) {
        this.toast.success('Prenda actualizada');
        this.closeDialog();
      }
    } else {
      const created = this.productService.addProduct(payload.data);
      if (created) {
        this.toast.success('Nueva prenda registrada');
        this.closeDialog();
      }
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
      } else {
        this.openEdit(product.id);
      }
    }
  }

  async adjustVariantStock(
    product: Product,
    variant: ProductVariant,
    delta: number
  ): Promise<void> {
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

  requestArchiveSingle(product: Product, triggerKey?: string): void {
    if (this.archiveDialogOpen()) return;
    this.archiveTargets.set([product]);
    this.archiveTriggerId.set(triggerKey ?? `table:${product.id}`);
    this.runContainerTransform('product-archive-transform', () => {
      this.archiveDialogOpen.set(true);
    });
  }

  requestArchiveBulk(): void {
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
    return this.products().filter((p) => p.category === category).length;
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
