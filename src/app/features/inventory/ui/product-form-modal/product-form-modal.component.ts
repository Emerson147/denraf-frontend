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
import { M3DialogComponent } from '../../../../shared/components/dialog/dialog.component';
import { M3ButtonComponent } from '../../../../shared/components/button/button.component';
import { M3TabsComponent, M3TabItem } from '../../../../shared/components/tabs/tabs.component';
import { M3TextFieldComponent } from '../../../../shared/components/text-field/text-field.component';
import { M3ChipComponent } from '../../../../shared/components/chip/chip.component';
import { M3LinearProgressComponent } from '../../../../shared/components/progress/linear-progress.component';
import {
  AVAILABLE_COLORS,
  AVAILABLE_SIZES,
  PRODUCT_CATEGORIES,
  extractUniqueSizesAndColors,
  getCategoryIcon,
  isProductFormValid,
  resolveColorSwatch,
} from '../../domain/product.rules';

export interface ProductSavePayload {
  editingId: string | null;
  data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>;
}

export type ProductFormStep = 'INFO' | 'VARIANTS' | 'FINANCE';

/**
 * M3 Expressive 3-Step Garment Product Wizard (<m3-dialog variant="expressive" size="xl">).
 * Supports portrait 4:5 photo drag-and-drop with Cloudinary progress bar, canonical Size × Color
 * stock matrix with real swatches, configurable minStock alert threshold, and live margin card.
 */
@Component({
  selector: 'app-product-form-modal',
  standalone: true,
  imports: [
    CommonModule,
    M3DialogComponent,
    M3ButtonComponent,
    M3TabsComponent,
    M3TextFieldComponent,
    M3ChipComponent,
    M3LinearProgressComponent,
  ],
  templateUrl: './product-form-modal.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host ::ng-deep dialog.m3-dialog.product-wizard-dialog {
        width: min(820px, calc(100vw - 1.5rem));
        border: none;
      }

      .product-profit-aurora {
        background-color: var(--md-sys-color-surface-container-low);
        background-image: linear-gradient(
          135deg,
          color-mix(in oklch, var(--md-sys-color-primary-container) 78%, var(--md-sys-color-surface)) 0%,
          color-mix(in oklch, var(--md-sys-color-primary-container) 42%, var(--md-sys-color-surface-container-low)) 55%,
          color-mix(in oklch, var(--md-sys-color-primary-container) 68%, var(--md-sys-color-surface-container)) 100%
        );
        --m3-aurora-opacity-low: 0.56;
        --m3-aurora-opacity-high: 0.84;
      }

      .product-profit-aurora .m3-aurora-orb-1 {
        --m3-orb-color: oklch(68% 0.16 var(--seed-hue) / 0.36);
      }

      .product-profit-aurora .m3-aurora-orb-2 {
        --m3-orb-color: oklch(80% 0.12 var(--seed-hue) / 0.30);
      }

      .product-profit-aurora .m3-aurora-orb-3 {
        --m3-orb-color: oklch(54% 0.14 var(--seed-hue) / 0.24);
      }
    `,
  ],
})
export class ProductFormModalComponent {
  private readonly cloudinary = inject(CloudinaryService);
  private readonly toast = inject(ToastService);

  readonly isOpen = input.required<boolean>();
  readonly editingProduct = input<Product | null>(null);
  readonly viewTransitionName = input<string | null>(null);

  readonly closed = output<void>();
  readonly saved = output<ProductSavePayload>();

  readonly categories = PRODUCT_CATEGORIES;
  readonly availableSizes = AVAILABLE_SIZES;
  readonly availableColors = AVAILABLE_COLORS;

  readonly activeModalTab = signal<ProductFormStep>('INFO');
  readonly stepDirection = signal<'initial' | 'forward' | 'backward'>('initial');
  readonly isUploadingImage = signal(false);
  readonly uploadProgress = signal(0);
  readonly selectedFile = signal<File | null>(null);
  readonly isDragging = signal(false);

  // Form state signals
  readonly productName = signal('');
  readonly productCategory = signal('General');
  readonly productBrand = signal('');
  readonly productBarcode = signal('');
  readonly minStock = signal(5);
  readonly costPrice = signal(0);
  readonly salePrice = signal(0);
  readonly selectedImage = signal<string | null>(null);
  readonly variants = signal<ProductVariant[]>([]);
  readonly activeSizeTab = signal<string>('S');

  readonly modalTitle = computed(() =>
    this.editingProduct() ? 'Editar prenda' : 'Nueva prenda'
  );

  readonly modalSubtitle = computed(() => {
    switch (this.activeModalTab()) {
      case 'INFO':
        return 'Identidad visual, categoría y código de barras';
      case 'VARIANTS':
        return 'Matriz de tallas, colores y stock inicial';
      case 'FINANCE':
        return 'Costos, precio al público y rentabilidad';
    }
  });

  readonly stepTabs = computed<M3TabItem[]>(() => [
    { id: 'INFO', label: '1. Identidad', icon: 'checkroom' },
    {
      id: 'VARIANTS',
      label: '2. Tallas y Colores',
      icon: 'tune',
      badge: this.totalStock(),
    },
    { id: 'FINANCE', label: '3. Precios', icon: 'payments' },
  ]);

  readonly stepMotionClass = computed(() => {
    const dir = this.stepDirection();
    if (dir === 'forward') return 'm3-anim-forward-in';
    if (dir === 'backward') return 'm3-anim-backward-in';
    return '';
  });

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
      this.stepDirection.set('initial');
      this.selectedFile.set(null);

      if (product) {
        this.productName.set(product.name);
        this.productBrand.set(product.brand || '');
        this.productBarcode.set(product.barcode || '');
        this.productCategory.set(product.category);
        this.minStock.set(product.minStock ?? 5);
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
    this.minStock.set(5);
    this.costPrice.set(0);
    this.salePrice.set(0);
    this.activeSizeTab.set('S');
    this.selectedImage.set(null);
    this.selectedFile.set(null);
    this.variants.set([
      { id: crypto.randomUUID(), size: 'S', color: 'Negro', stock: 0, barcode: '' },
    ]);
  }

  onStepChange(nextId: string): void {
    const order: ProductFormStep[] = ['INFO', 'VARIANTS', 'FINANCE'];
    const currentIdx = order.indexOf(this.activeModalTab());
    const nextStep = nextId as ProductFormStep;
    const nextIdx = order.indexOf(nextStep);
    if (nextIdx === -1 || nextIdx === currentIdx) return;
    this.stepDirection.set(nextIdx > currentIdx ? 'forward' : 'backward');
    this.activeModalTab.set(nextStep);
  }

  generateBarcode(): void {
    this.productBarcode.set(`BAR-${Math.floor(100000 + Math.random() * 900000)}`);
  }

  updateMinStock(val: string): void {
    const parsed = Number.parseInt(val, 10);
    this.minStock.set(Number.isFinite(parsed) && parsed >= 0 ? parsed : 0);
  }

  updateCost(val: string): void {
    const parsed = Number.parseFloat(val);
    this.costPrice.set(Number.isFinite(parsed) && parsed >= 0 ? parsed : 0);
  }

  updateSale(val: string): void {
    const parsed = Number.parseFloat(val);
    this.salePrice.set(Number.isFinite(parsed) && parsed >= 0 ? parsed : 0);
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
    if (!current.some((v) => v.size === activeSize && v.color.toLowerCase() === color.toLowerCase())) {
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
    const safe = Number.isFinite(stock) ? Math.max(0, Math.floor(stock)) : 0;
    this.variants.update((list) =>
      list.map((v) => (v.id === variantId ? { ...v, stock: safe } : v))
    );
  }

  stepVariantStock(variantId: string, delta: number): void {
    this.variants.update((list) =>
      list.map((v) => (v.id === variantId ? { ...v, stock: Math.max(0, v.stock + delta) } : v))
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

  colorSwatch(color: string): string {
    return resolveColorSwatch(color);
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
      this.toast.warning('Completa el nombre y verifica que el precio de venta supere al costo.');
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
        brand: this.productBrand().trim() || 'DENRAF',
        price: this.salePrice(),
        cost: this.costPrice(),
        stock: this.totalStock(),
        minStock: this.minStock(),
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
