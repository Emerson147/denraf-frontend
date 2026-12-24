import {
  Component,
  ChangeDetectionStrategy,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Product, ProductVariant } from '../../../../core/models';
import { CloudinaryService } from '../../../../core/services/cloudinary.service';
import { ToastService } from '../../../../core/services/toast.service';
import { calculateMarginPercent, calculateProfit } from '../../../../core/domain/money.rules';
import {
  UiAnimatedDialogComponent,
  UiInputComponent,
  UiLabelComponent,
} from '../../../../shared/ui';
import {
  AVAILABLE_COLORS,
  AVAILABLE_SIZES,
  PRODUCT_CATEGORIES,
  extractUniqueSizesAndColors,
  getCategoryIcon,
  isProductFormValid,
} from '../../domain/product.rules';

export interface ProductSavePayload {
  editingId: string | null;
  data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>;
}

@Component({
  selector: 'app-product-form-modal',
  standalone: true,
  imports: [CommonModule, UiAnimatedDialogComponent, UiInputComponent, UiLabelComponent],
  templateUrl: './product-form-modal.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductFormModalComponent {
  private cloudinary = inject(CloudinaryService);
  private toast = inject(ToastService);

  isOpen = input.required<boolean>();
  editingProduct = input<Product | null>(null);

  closed = output<void>();
  saved = output<ProductSavePayload>();

  readonly categories = PRODUCT_CATEGORIES;
  readonly availableSizes = AVAILABLE_SIZES;
  readonly availableColors = AVAILABLE_COLORS;

  readonly activeModalTab = signal<'INFO' | 'VARIANTS' | 'FINANCE'>('INFO');
  readonly isUploadingImage = signal(false);
  readonly uploadProgress = signal(0);
  readonly selectedFile = signal<File | null>(null);
  readonly isDragging = signal(false);

  // Form state signals
  readonly productName = signal('');
  readonly productCategory = signal('General');
  readonly productBrand = signal('');
  readonly productBarcode = signal('');
  readonly costPrice = signal(0);
  readonly salePrice = signal(0);
  readonly selectedImage = signal<string | null>(null);
  readonly variants = signal<ProductVariant[]>([]);
  readonly activeSizeTab = signal<string>('S');

  readonly modalTitle = computed(() =>
    this.editingProduct() ? 'Editar Producto' : 'Nuevo Producto'
  );

  readonly activeSizes = computed(() => Array.from(new Set(this.variants().map((v) => v.size))));

  readonly activeColors = computed(() => {
    const activeSize = this.activeSizeTab();
    return this.variants()
      .filter((v) => v.size === activeSize)
      .map((v) => v.color);
  });

  readonly profit = computed(() => calculateProfit(this.salePrice(), this.costPrice()));

  readonly margin = computed(() =>
    calculateMarginPercent(this.salePrice(), this.costPrice()).toFixed(1)
  );

  readonly totalStock = computed(() => this.variants().reduce((sum, v) => sum + v.stock, 0));

  readonly isFormValid = computed(() =>
    isProductFormValid({
      name: this.productName(),
      costPrice: this.costPrice(),
      salePrice: this.salePrice(),
      variants: this.variants(),
    })
  );

  constructor() {
    effect(() => {
      if (!this.isOpen()) return;
      const product = this.editingProduct();
      this.activeModalTab.set('INFO');
      this.selectedFile.set(null);

      if (product) {
        this.productName.set(product.name);
        this.productBrand.set(product.brand || '');
        this.productBarcode.set(product.barcode || '');
        this.productCategory.set(product.category);
        this.costPrice.set(product.cost);
        this.salePrice.set(product.price);
        this.selectedImage.set(product.image || null);

        if (product.variants && product.variants.length > 0) {
          this.variants.set(product.variants.map((v) => ({ ...v })));
          this.activeSizeTab.set(product.variants[0].size);
        } else {
          this.variants.set([
            {
              id: crypto.randomUUID(),
              size: 'S',
              color: 'Negro',
              stock: product.stock || 0,
              barcode: '',
            },
          ]);
          this.activeSizeTab.set('S');
        }
      } else {
        this.resetForm();
      }
    });
  }

  private resetForm(): void {
    this.productName.set('');
    this.productBrand.set('');
    this.productBarcode.set('');
    this.productCategory.set('General');
    this.costPrice.set(0);
    this.salePrice.set(0);
    this.activeSizeTab.set('S');
    this.selectedImage.set(null);
    this.selectedFile.set(null);
    this.variants.set([
      { id: crypto.randomUUID(), size: 'S', color: 'Negro', stock: 0, barcode: '' },
    ]);
  }

  generateBarcode(): void {
    this.productBarcode.set(`BAR-${Math.floor(Math.random() * 1000000)}`);
  }

  updateCost(val: string): void {
    this.costPrice.set(parseFloat(val) || 0);
  }

  updateSale(val: string): void {
    this.salePrice.set(parseFloat(val) || 0);
  }

  addSize(size: string): void {
    const current = this.variants();
    if (!current.some((v) => v.size === size)) {
      this.variants.set([
        ...current,
        { id: crypto.randomUUID(), size, color: 'Negro', stock: 0, barcode: '' },
      ]);
    }
    this.activeSizeTab.set(size);
  }

  removeSize(size: string): void {
    const filtered = this.variants().filter((v) => v.size !== size);
    if (filtered.length === 0) {
      this.variants.set([
        { id: crypto.randomUUID(), size: 'S', color: 'Negro', stock: 0, barcode: '' },
      ]);
      this.activeSizeTab.set('S');
      return;
    }
    this.variants.set(filtered);
    if (this.activeSizeTab() === size) {
      this.activeSizeTab.set(filtered[0].size);
    }
  }

  addColorToActiveSize(rawColor: string): void {
    const color = rawColor.trim();
    if (!color) return;
    const activeSize = this.activeSizeTab();
    const current = this.variants();
    if (!current.some((v) => v.size === activeSize && v.color === color)) {
      this.variants.set([
        ...current,
        { id: crypto.randomUUID(), size: activeSize, color, stock: 0, barcode: '' },
      ]);
    }
  }

  toggleColorForActiveSize(color: string): void {
    const activeSize = this.activeSizeTab();
    if (this.activeColors().includes(color)) {
      const filtered = this.variants().filter(
        (v) => !(v.size === activeSize && v.color === color)
      );
      if (filtered.some((v) => v.size === activeSize)) {
        this.variants.set(filtered);
      }
    } else {
      this.addColorToActiveSize(color);
    }
  }

  updateVariantStock(variantId: string, stock: number): void {
    this.variants.update((list) =>
      list.map((v) => (v.id === variantId ? { ...v, stock: Math.max(0, stock) } : v))
    );
  }

  getVariantsBySize(size: string): ProductVariant[] {
    return this.variants().filter((v) => v.size === size);
  }

  countVariantsBySize(size: string): number {
    return this.variants().filter((v) => v.size === size).length;
  }

  getCategoryIcon(category: string): string {
    return getCategoryIcon(category);
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.isDragging.set(true);
  }

  onDragLeave(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.isDragging.set(false);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.isDragging.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file && file.type.startsWith('image/')) {
      this.handleFile(file);
    }
  }

  onFileSelected(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (file) {
      this.handleFile(file);
    }
  }

  private handleFile(file: File): void {
    this.selectedFile.set(file);
    const reader = new FileReader();
    reader.onload = () => {
      this.selectedImage.set(reader.result as string);
    };
    reader.readAsDataURL(file);
  }

  async saveProduct(): Promise<void> {
    if (!this.isFormValid()) {
      this.toast.warning('Completa todos los campos y verifica que el precio supere al costo.');
      return;
    }

    const editingId = this.editingProduct()?.id ?? null;
    const allVariants = this.variants();
    const { sizes, colors } = extractUniqueSizesAndColors(allVariants);

    let imageUrl = this.selectedImage();
    const file = this.selectedFile();

    if (file && this.cloudinary.isConfigured()) {
      try {
        this.isUploadingImage.set(true);
        const publicId = editingId || `producto-${Date.now()}`;
        const result = await this.cloudinary.uploadImage(file, publicId, (progress) =>
          this.uploadProgress.set(progress.percentage)
        );
        imageUrl = result.url;
      } catch (error) {
        console.error('Error subiendo imagen:', error);
        this.toast.warning('Error al subir la imagen. Se guardará con imagen por defecto.');
        imageUrl = '/images/placeholder-product.svg';
      } finally {
        this.isUploadingImage.set(false);
        this.uploadProgress.set(0);
      }
    }

    this.saved.emit({
      editingId,
      data: {
        name: this.productName().trim(),
        category: this.productCategory(),
        brand: this.productBrand().trim() || 'DENFAR',
        price: this.salePrice(),
        cost: this.costPrice(),
        stock: this.totalStock(),
        minStock: this.editingProduct()?.minStock ?? 5,
        sizes,
        colors,
        variants: allVariants,
        barcode: this.productBarcode().trim() || `BAR-${Date.now()}`,
        image: imageUrl || '/images/placeholder-product.svg',
        status: 'active',
      },
    });
  }
}
