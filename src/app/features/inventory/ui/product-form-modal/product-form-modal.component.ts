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
import { ProductService } from '../../../../core/services/product.service';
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
  pruneEmptyMatrixVariants,
  resolveColorSwatch,
} from '../../domain/product.rules';

export interface ProductSavePayload {
  editingId: string | null;
  data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>;
}

export type ProductFormStep = 'INFO' | 'VARIANTS' | 'FINANCE';

export interface FormValidationIssue {
  readonly message: string;
  readonly targetStep: ProductFormStep;
}

const CANONICAL_SIZE_ORDER = new Map<string, number>(
  AVAILABLE_SIZES.map((size, idx) => [size, idx])
);

const QUICK_MARKUP_PERCENTS = [30, 50, 80, 100] as const;

function sanitizeDecimalInput(raw: string): number {
  const cleaned = raw.replace(',', '.').replace(/[^0-9.]/g, '');
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function sanitizeIntegerInput(raw: string): number {
  const cleaned = raw.replace(/[^0-9]/g, '');
  if (!cleaned) return 0;
  const parsed = Number.parseInt(cleaned, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function formatColorTitleCase(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : ''))
    .join(' ');
}

/**
 * M3 Expressive 3-Step Garment Product Wizard (<m3-dialog variant="expressive" size="xl">).
 * Features a fixed desktop step height (zero modal resizing across tabs), a real Color × Size
 * stock matrix with dynamic fashion shades + catalog color reuse, bulk stock fill, decimal
 * S/ pricing with quick markup chips, and actionable validation feedback.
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
        width: min(860px, calc(100vw - 1.5rem));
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
  private readonly productService = inject(ProductService, { optional: true });
  private readonly toast = inject(ToastService);

  readonly isOpen = input.required<boolean>();
  readonly editingProduct = input<Product | null>(null);
  readonly isDuplicate = input<boolean>(false);
  readonly initialStep = input<ProductFormStep>('INFO');
  readonly viewTransitionName = input<string | null>(null);

  readonly closed = output<void>();
  readonly saved = output<ProductSavePayload>();

  private persistedVariantIds = new Set<string>();

  readonly categories = PRODUCT_CATEGORIES;
  readonly availableSizes = AVAILABLE_SIZES;
  readonly quickMarkupPercents = QUICK_MARKUP_PERCENTS;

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
  readonly costInputText = signal('');
  readonly saleInputText = signal('');
  readonly selectedImage = signal<string | null>(null);
  readonly variants = signal<ProductVariant[]>([]);

  // Matrix helper controls
  readonly customColorDraft = signal('');
  readonly bulkStockDraft = signal('5');

  readonly modalTitle = computed(() => {
    if (this.isDuplicate()) return 'Duplicar prenda';
    return this.editingProduct() ? 'Editar prenda' : 'Nueva prenda';
  });

  readonly modalSubtitle = computed(() => {
    switch (this.activeModalTab()) {
      case 'INFO':
        return 'Identidad visual, categoría y código de barras';
      case 'VARIANTS':
        return 'Matriz rápida Color × Talla y stock inicial';
      case 'FINANCE':
        return 'Costos, precio al público y rentabilidad';
    }
  });

  readonly stepTabs = computed<M3TabItem[]>(() => [
    { id: 'INFO', label: 'Identidad', icon: 'checkroom' },
    {
      id: 'VARIANTS',
      label: 'Variantes',
      icon: 'tune',
      badge: this.totalStock(),
    },
    { id: 'FINANCE', label: 'Precios', icon: 'payments' },
  ]);

  readonly stepMotionClass = computed(() => {
    const dir = this.stepDirection();
    if (dir === 'forward') return 'm3-anim-forward-in';
    if (dir === 'backward') return 'm3-anim-backward-in';
    return '';
  });

  /** Active sizes ordered canonically (XS -> XXL, then custom sizes). */
  readonly activeSizes = computed(() => {
    const unique = Array.from(new Set(this.variants().map((v) => v.size)));
    return unique.sort((a, b) => {
      const rankA = CANONICAL_SIZE_ORDER.get(a) ?? 99;
      const rankB = CANONICAL_SIZE_ORDER.get(b) ?? 99;
      return rankA !== rankB ? rankA - rankB : a.localeCompare(b, 'es');
    });
  });

  /** Active colors across the variant matrix preserving insertion order. */
  readonly activeMatrixColors = computed(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const v of this.variants()) {
      const key = v.color.trim().toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        ordered.push(v.color);
      }
    }
    return ordered;
  });

  /**
   * Suggested fashion shades: prioritizes colors already used in the active catalog
   * followed by curated boutique tones (Madera, Sky, Camel, Denim, Oliva, etc.).
   */
  readonly suggestedColors = computed(() => {
    const catalogProducts = this.productService?.products() ?? [];
    const seen = new Set<string>();
    const merged: string[] = [];

    const pushColor = (raw: string) => {
      const formatted = formatColorTitleCase(raw);
      const key = formatted.toLowerCase();
      if (!formatted || seen.has(key)) return;
      seen.add(key);
      merged.push(formatted);
    };

    for (const p of catalogProducts) {
      for (const v of p.variants ?? []) {
        pushColor(v.color);
      }
    }
    for (const c of this.activeMatrixColors()) {
      pushColor(c);
    }
    for (const c of AVAILABLE_COLORS) {
      pushColor(c);
    }
    return merged;
  });

  readonly profit = computed(() => calculateProfit(this.salePrice(), this.costPrice()));

  readonly margin = computed(() =>
    calculateMarginPercent(this.salePrice(), this.costPrice()).toFixed(1)
  );

  readonly totalStock = computed(() => this.variants().reduce((sum, v) => sum + v.stock, 0));

  readonly effectiveVariantsToSave = computed(() =>
    pruneEmptyMatrixVariants(this.variants(), this.persistedVariantIds)
  );

  readonly activeVariantsCount = computed(
    () => this.variants().filter((v) => v.stock > 0).length
  );

  readonly totalCostInvestment = computed(() => this.totalStock() * this.costPrice());

  readonly totalRetailPotential = computed(() => this.totalStock() * this.salePrice());

  readonly validationIssue = computed<FormValidationIssue | null>(() => {
    if (this.productName().trim().length === 0) {
      return { message: 'Falta completar el nombre de la prenda', targetStep: 'INFO' };
    }
    if (this.variants().length === 0) {
      return { message: 'Agrega al menos una talla y un color', targetStep: 'VARIANTS' };
    }
    if (this.costPrice() <= 0) {
      return { message: 'Ingresa el costo de compra mayor a S/ 0', targetStep: 'FINANCE' };
    }
    if (this.salePrice() <= this.costPrice()) {
      return { message: 'El precio de venta debe superar al costo', targetStep: 'FINANCE' };
    }
    return null;
  });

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
      const duplicate = this.isDuplicate();
      this.activeModalTab.set(this.initialStep());
      this.stepDirection.set('initial');
      this.selectedFile.set(null);
      this.customColorDraft.set('');
      this.bulkStockDraft.set('5');

      if (product) {
        this.productName.set(duplicate ? `${product.name} (Copia)` : product.name);
        this.productBrand.set(product.brand || '');
        this.productBarcode.set(
          duplicate ? `BAR-${Math.floor(100000 + Math.random() * 900000)}` : product.barcode || ''
        );
        this.productCategory.set(product.category);
        this.minStock.set(product.minStock ?? 5);
        this.costPrice.set(product.cost);
        this.salePrice.set(product.price);
        this.costInputText.set(product.cost > 0 ? String(product.cost) : '');
        this.saleInputText.set(product.price > 0 ? String(product.price) : '');
        this.selectedImage.set(product.image || null);

        if (product.variants && product.variants.length > 0) {
          if (duplicate) {
            this.persistedVariantIds = new Set();
            // Preserve the garment's size/color curve with 0 stock so duplicate never creates phantom inventory
            this.variants.set(
              product.variants.map((v) => ({
                ...v,
                id: crypto.randomUUID(),
                stock: 0,
                barcode: '',
              }))
            );
          } else {
            this.persistedVariantIds = new Set(product.variants.map((v) => v.id));
            this.variants.set(product.variants.map((v) => ({ ...v })));
          }
        } else {
          this.persistedVariantIds = new Set();
          this.variants.set([
            {
              id: crypto.randomUUID(),
              size: 'S',
              color: 'Negro',
              stock: duplicate ? 0 : product.stock || 0,
              barcode: '',
            },
          ]);
        }
      } else {
        this.persistedVariantIds = new Set();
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
    this.costInputText.set('');
    this.saleInputText.set('');
    this.selectedImage.set(null);
    this.selectedFile.set(null);
    this.variants.set([
      { id: crypto.randomUUID(), size: 'S', color: 'Negro', stock: 0, barcode: '' },
      { id: crypto.randomUUID(), size: 'M', color: 'Negro', stock: 0, barcode: '' },
      { id: crypto.randomUUID(), size: 'L', color: 'Negro', stock: 0, barcode: '' },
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
    this.minStock.set(sanitizeIntegerInput(val));
  }

  updateCost(val: string): void {
    this.costInputText.set(val);
    this.costPrice.set(sanitizeDecimalInput(val));
  }

  updateSale(val: string): void {
    this.saleInputText.set(val);
    this.salePrice.set(sanitizeDecimalInput(val));
  }

  applyMarkupPercent(percent: number): void {
    const cost = this.costPrice();
    if (cost <= 0) {
      this.toast.info('Primero ingresa el costo de compra para calcular el precio.');
      return;
    }
    const suggested = Math.round(cost * (1 + percent / 100) * 100) / 100;
    this.salePrice.set(suggested);
    this.saleInputText.set(Number.isInteger(suggested) ? String(suggested) : suggested.toFixed(2));
  }

  /** Toggles a size column across every active matrix color. */
  toggleSize(size: string): void {
    const currentSizes = this.activeSizes();
    if (currentSizes.includes(size)) {
      if (currentSizes.length <= 1) return;
      this.variants.update((list) => list.filter((v) => v.size !== size));
      return;
    }

    const colors = this.activeMatrixColors();
    const targetColors = colors.length > 0 ? colors : ['Negro'];
    const additions: ProductVariant[] = targetColors.map((color) => ({
      id: crypto.randomUUID(),
      size,
      color,
      stock: 0,
      barcode: '',
    }));
    this.variants.update((list) => [...list, ...additions]);
  }

  isColorActive(color: string): boolean {
    const needle = color.trim().toLowerCase();
    return this.activeMatrixColors().some((c) => c.trim().toLowerCase() === needle);
  }

  /** Toggles a color row across every active size column. */
  toggleMatrixColor(rawColor: string): void {
    const formatted = formatColorTitleCase(rawColor);
    if (!formatted) return;

    if (this.isColorActive(formatted)) {
      if (this.activeMatrixColors().length <= 1) return;
      const needle = formatted.toLowerCase();
      this.variants.update((list) => list.filter((v) => v.color.trim().toLowerCase() !== needle));
      return;
    }

    this.addMatrixColor(formatted);
  }

  addMatrixColor(rawColor: string): void {
    const formatted = formatColorTitleCase(rawColor);
    if (!formatted) return;
    if (this.isColorActive(formatted)) {
      this.customColorDraft.set('');
      return;
    }

    const sizes = this.activeSizes();
    const targetSizes = sizes.length > 0 ? sizes : ['S'];
    const additions: ProductVariant[] = targetSizes.map((size) => ({
      id: crypto.randomUUID(),
      size,
      color: formatted,
      stock: 0,
      barcode: '',
    }));
    this.variants.update((list) => [...list, ...additions]);
    this.customColorDraft.set('');
  }

  removeMatrixColor(color: string): void {
    if (this.activeMatrixColors().length <= 1) return;
    const needle = color.trim().toLowerCase();
    this.variants.update((list) => list.filter((v) => v.color.trim().toLowerCase() !== needle));
  }

  getCellStock(color: string, size: string): number {
    const needle = color.trim().toLowerCase();
    const found = this.variants().find(
      (v) => v.size === size && v.color.trim().toLowerCase() === needle
    );
    return found?.stock ?? 0;
  }

  setCellStock(color: string, size: string, rawValue: string): void {
    const stock = sanitizeIntegerInput(rawValue);
    const needle = color.trim().toLowerCase();
    const existing = this.variants().find(
      (v) => v.size === size && v.color.trim().toLowerCase() === needle
    );

    if (existing) {
      this.variants.update((list) =>
        list.map((v) => (v.id === existing.id ? { ...v, stock } : v))
      );
    } else {
      this.variants.update((list) => [
        ...list,
        { id: crypto.randomUUID(), size, color, stock, barcode: '' },
      ]);
    }
  }

  fillAllVariantsStock(): void {
    const stock = sanitizeIntegerInput(this.bulkStockDraft());
    const colors = this.activeMatrixColors();
    const sizes = this.activeSizes();
    if (colors.length === 0 || sizes.length === 0) return;

    const existingMap = new Map<string, ProductVariant>();
    for (const v of this.variants()) {
      existingMap.set(`${v.color.trim().toLowerCase()}::${v.size}`, v);
    }

    const next: ProductVariant[] = [];
    for (const color of colors) {
      for (const size of sizes) {
        const key = `${color.trim().toLowerCase()}::${size}`;
        const prev = existingMap.get(key);
        next.push(
          prev
            ? { ...prev, stock }
            : { id: crypto.randomUUID(), size, color, stock, barcode: '' }
        );
      }
    }
    this.variants.set(next);
  }

  rowTotalStock(color: string): number {
    const needle = color.trim().toLowerCase();
    return this.variants()
      .filter((v) => v.color.trim().toLowerCase() === needle)
      .reduce((sum, v) => sum + v.stock, 0);
  }

  columnTotalStock(size: string): number {
    return this.variants()
      .filter((v) => v.size === size)
      .reduce((sum, v) => sum + v.stock, 0);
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
    const issue = this.validationIssue();
    if (issue || !this.isFormValid()) {
      this.toast.warning(issue?.message || 'Completa los campos requeridos antes de guardar.');
      if (issue && issue.targetStep !== this.activeModalTab()) {
        this.onStepChange(issue.targetStep);
      }
      return;
    }

    const editingId = this.isDuplicate() ? null : (this.editingProduct()?.id ?? null);
    const prunedVariants = pruneEmptyMatrixVariants(this.variants(), this.persistedVariantIds);
    const { sizes, colors } = extractUniqueSizesAndColors(prunedVariants);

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
        variants: prunedVariants,
        barcode: this.productBarcode().trim() || `BAR-${Date.now()}`,
        image: imageUrl || '/images/placeholder-product.svg',
        status: 'active',
      },
    });
  }
}
