import {
  Component,
  inject,
  signal,
  computed,
  ChangeDetectionStrategy,
  DestroyRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { Subject } from 'rxjs';
import { ProductService } from '../../../core/services/product.service';
import { ToastService } from '../../../core/services/toast.service';
import { Product } from '../../../core/models';
import { UiPageHeaderComponent } from '../../../shared/ui';
import { ImageFallbackDirective } from '../../../shared/directives/image-fallback.directive';
import { filterProducts, getCategoryIcon, paginateProducts } from '../domain/product.rules';
import {
  ProductFormModalComponent,
  ProductSavePayload,
} from '../ui/product-form-modal/product-form-modal.component';

/**
 * Container component for Inventory Products Catalog.
 * Owns list/grid view state, search debounce, filters, and pagination,
 * delegating pure filtering/pagination rules to domain and wizard form to ProductFormModalComponent.
 */
@Component({
  selector: 'app-productos-page',
  standalone: true,
  imports: [
    CommonModule,
    ScrollingModule,
    UiPageHeaderComponent,
    ImageFallbackDirective,
    ProductFormModalComponent,
  ],
  templateUrl: './productos-page.component.html',
  styleUrls: ['./productos-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductosPageComponent {
  private productService = inject(ProductService);
  private toast = inject(ToastService);
  private destroyRef = inject(DestroyRef);

  private searchSubject = new Subject<string>();
  private debouncedSearch = signal('');

  // Estado de vista, filtros y selección
  readonly products = this.productService.products;
  readonly viewMode = signal<'list' | 'grid'>('list');
  readonly selectedProducts = signal<string[]>([]);
  readonly showStats = signal<boolean>(true);
  readonly activeDropdownId = signal<string | null>(null);
  readonly searchQuery = signal('');
  readonly selectedCategory = signal<string | null>(null);
  readonly selectedGender = signal<string | null>(null);
  readonly expandedProductId = signal<string | null>(null);
  readonly expandedTableProductId = signal<string | null>(null);

  // Paginación
  readonly currentPage = signal(1);
  readonly pageSize = signal(10);

  // Estado del modal de creación/edición
  readonly isDialogOpen = signal(false);
  readonly editingProduct = signal<Product | null>(null);

  readonly categories = computed(() => {
    const cats = new Set(this.products().map((p) => p.category));
    return Array.from(cats).sort();
  });

  readonly statsCriticalStock = computed(() =>
    this.products().filter((p) => p.stock <= (p.minStock || 5)).length
  );

  readonly statsTotalValue = computed(() =>
    this.products().reduce((acc, p) => acc + p.stock * p.cost, 0)
  );

  readonly filteredProducts = computed(() =>
    filterProducts(
      this.products(),
      this.selectedCategory(),
      this.selectedGender(),
      this.debouncedSearch()
    )
  );

  private readonly pageData = computed(() =>
    paginateProducts(this.filteredProducts(), this.currentPage(), this.pageSize())
  );

  readonly paginatedProducts = computed(() => this.pageData().items);
  readonly totalPages = computed(() => this.pageData().totalPages);

  constructor() {
    const subscription = this.searchSubject
      .pipe(debounceTime(300), distinctUntilChanged())
      .subscribe((value) => {
        this.debouncedSearch.set(value);
      });

    this.destroyRef.onDestroy(() => subscription.unsubscribe());
  }

  onSearchChange(value: string): void {
    this.searchQuery.set(value);
    this.searchSubject.next(value);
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

  onPageSizeChange(event: Event): void {
    const size = parseInt((event.target as HTMLSelectElement).value, 10);
    this.pageSize.set(size);
    this.currentPage.set(1);
  }

  toggleViewMode(mode: 'list' | 'grid'): void {
    this.viewMode.set(mode);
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

  isAllSelected(): boolean {
    const currentPaginated = this.paginatedProducts();
    if (currentPaginated.length === 0) return false;
    return currentPaginated.every((p) => this.selectedProducts().includes(p.id));
  }

  clearSelection(): void {
    this.selectedProducts.set([]);
  }

  toggleDropdown(productId: string, event: Event): void {
    event.stopPropagation();
    this.activeDropdownId.set(this.activeDropdownId() === productId ? null : productId);
  }

  closeDropdowns(): void {
    this.activeDropdownId.set(null);
  }

  applyCategory(category: string): void {
    if (this.selectedCategory() === category) {
      this.clearFilters();
      return;
    }
    this.selectedCategory.set(category);
    this.currentPage.set(1);
  }

  viewAllProducts(): void {
    this.clearFilters();
  }

  clearFilters(): void {
    this.selectedCategory.set(null);
    this.selectedGender.set(null);
    this.searchQuery.set('');
    this.debouncedSearch.set('');
    this.currentPage.set(1);
  }

  openCreate(): void {
    this.editingProduct.set(null);
    this.isDialogOpen.set(true);
  }

  openEdit(productId: string): void {
    const product = this.products().find((p) => p.id === productId);
    if (!product) return;
    this.editingProduct.set(product);
    this.isDialogOpen.set(true);
  }

  closeDialog(): void {
    this.isDialogOpen.set(false);
    this.editingProduct.set(null);
  }

  onProductSaved(payload: ProductSavePayload): void {
    if (payload.editingId) {
      const success = this.productService.updateProduct(payload.editingId, payload.data);
      if (success) {
        this.closeDialog();
      }
    } else {
      this.productService.addProduct(payload.data);
      this.closeDialog();
    }
  }

  toggleProductVariants(productId: string): void {
    this.expandedProductId.set(this.expandedProductId() === productId ? null : productId);
  }

  toggleTableRow(productId: string): void {
    this.expandedTableProductId.set(this.expandedTableProductId() === productId ? null : productId);
  }

  async handleAction(action: string, id: string): Promise<void> {
    if (action === 'delete') {
      if (
        confirm(
          '¿Archivar este producto? No se eliminará si tiene ventas asociadas, solo se ocultará del inventario.'
        )
      ) {
        const success = await this.productService.deleteProduct(id);
        if (!success) {
          this.toast.error('Error al archivar el producto. Por favor, intente nuevamente.');
        }
      }
    }
  }

  countProductsByCategory(category: string): number {
    return this.products().filter((p) => p.category === category).length;
  }

  getCategoryIcon(category: string): string {
    return getCategoryIcon(category);
  }
}
