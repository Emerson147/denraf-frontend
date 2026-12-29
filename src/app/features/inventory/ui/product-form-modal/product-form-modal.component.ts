import {
  ApplicationRef,
  Component,
  ChangeDetectionStrategy,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Product, ProductVariant } from '../../../../core/models';
import { CloudinaryService } from '../../../../core/services/cloudinary.service';
import { ProductService } from '../../../../core/services/product.service';
import { SettingsService } from '../../../../core/services/settings.service';
import { StageOverlayService } from '../../../../core/dialog/stage-overlay.service';
import { ToastService } from '../../../../core/services/toast.service';
import { calculateMarginPercent, calculateProfit } from '../../../../core/domain/money.rules';
import { M3DialogComponent } from '../../../../shared/components/dialog/dialog.component';
import { M3ButtonComponent } from '../../../../shared/components/button/button.component';
import {
  M3ButtonGroupComponent,
  M3ButtonGroupOption,
} from '../../../../shared/components/button/button-group.component';
import { M3TextFieldComponent } from '../../../../shared/components/text-field/text-field.component';
import { M3LinearProgressComponent } from '../../../../shared/components/progress/linear-progress.component';
import {
  AVAILABLE_COLORS,
  AVAILABLE_SIZES,
  PRODUCT_CATEGORIES,
  SIZE_PRESETS,
  SizePresetId,
  compareGarmentSizes,
  detectSizePresetFromSizes,
  extractUniqueSizesAndColors,
  getCategoryIcon,
  hasValidProductImage,
  inferSizePresetForCategory,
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

const QUICK_MARKUP_PERCENTS = [30, 50, 80, 100] as const;

const WIZARD_STEPS: readonly {
  readonly id: ProductFormStep;
  readonly number: number;
  readonly label: string;
  readonly icon: string;
}[] = [
  { id: 'INFO', number: 1, label: 'Identidad', icon: 'checkroom' },
  { id: 'VARIANTS', number: 2, label: 'Variantes', icon: 'tune' },
  { id: 'FINANCE', number: 3, label: 'Precios', icon: 'payments' },
];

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
 * M3 Expressive Boutique Garment Studio Dialog.
 * Features a persistent 4:5 live garment Lookbook card on the left (reacting live across all
 * 3 steps with drag-and-drop photo upload and aurora fallback) paired with a clean borderless
 * step editor on the right (numbered spring-gliding stepper, inline category creation,
 * Color × Size matrix with auto-pruning, and solid M3 lot economics).
 */
@Component({
  selector: 'app-product-form-modal',
  standalone: true,
  imports: [
    CommonModule,
    M3DialogComponent,
    M3ButtonComponent,
    M3ButtonGroupComponent,
    M3TextFieldComponent,
    M3LinearProgressComponent,
  ],
  templateUrl: './product-form-modal.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host ::ng-deep dialog.m3-dialog.product-wizard-dialog {
        width: min(920px, calc(100vw - 1.5rem));
        border: none;
      }

      .wizard-step-glider {
        position: absolute;
        top: 4px;
        bottom: 4px;
        left: 4px;
        width: calc((100% - 8px) / 3);
        border-radius: var(--md-comp-button-shape-pill, 24px);
        background-color: var(--md-sys-color-primary-container);
        box-shadow: var(--md-sys-elevation-level-1);
        transition: transform var(--md-sys-motion-spring-expressive-fast-spatial-duration, 350ms) var(--md-sys-motion-spring-expressive-fast-spatial-curve, cubic-bezier(0.42, 1.67, 0.21, 0.9));
        pointer-events: none;
        will-change: transform;
      }

      @media (prefers-reduced-motion: reduce) {
        .wizard-step-glider {
          transition: none;
        }
      }

      /* Trailing inline space for SKU Generar button tucked inside outlined text field */
      :host ::ng-deep .sku-inline-field .m3-text-field-control-row {
        padding-right: 112px;
      }

      /* Prevent overlapping 48px pseudo hitboxes on icon-only remove buttons in compact matrix */
      @media (pointer: fine) {
        .matrix-compact-hit .touch-target-48::after {
          min-inline-size: 36px;
          min-block-size: 36px;
        }
      }

      .prod-modal-aurora .m3-aurora-orb-1 {
        top: -20%;
        right: -24%;
        width: 124%;
      }

      .prod-modal-aurora .m3-aurora-orb-2 {
        bottom: -24%;
        left: -24%;
        width: 118%;
      }

      .prod-modal-aurora .m3-aurora-orb-3 {
        top: 20%;
        left: -6%;
        width: 110%;
      }
    `,
  ],
})
export class ProductFormModalComponent {
  private readonly cloudinary = inject(CloudinaryService);
  private readonly productService = inject(ProductService, { optional: true });
  private readonly settingsService = inject(SettingsService, { optional: true });
  private readonly stageOverlay = inject(StageOverlayService, { optional: true });
  private readonly appRef = inject(ApplicationRef);
  private readonly toast = inject(ToastService);

  readonly isOpen = input.required<boolean>();
  readonly editingProduct = input<Product | null>(null);
  readonly isDuplicate = input<boolean>(false);
  readonly initialStep = input<ProductFormStep>('INFO');
  readonly viewTransitionName = input<string | null>(null);

  readonly closed = output<void>();
  readonly saved = output<ProductSavePayload>();

  private persistedVariantIds = new Set<string>();
  private readonly colorStripRef = viewChild<ElementRef<HTMLDivElement>>('colorStrip');
  private readonly customCategoryInputRef =
    viewChild<ElementRef<HTMLInputElement>>('customCategoryInput');

  readonly canScrollColorsLeft = signal(false);
  readonly canScrollColorsRight = signal(false);

  readonly categories = PRODUCT_CATEGORIES;
  readonly availableSizes = AVAILABLE_SIZES;
  readonly sizePresets = SIZE_PRESETS;
  readonly sizePresetGroupOptions: M3ButtonGroupOption[] = SIZE_PRESETS.map((p) => ({
    id: p.id,
    label: p.label,
  }));
  readonly quickMarkupPercents = QUICK_MARKUP_PERCENTS;
  readonly wizardSteps = WIZARD_STEPS;

  readonly activeModalTab = signal<ProductFormStep>('INFO');
  readonly stepDirection = signal<'initial' | 'forward' | 'backward'>('initial');
  readonly isSwitchingStep = signal(false);
  readonly attemptedSave = signal(false);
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

  // Matrix, size scale, pack-cost, and category helper controls
  readonly showCustomCategoryInput = signal(false);
  readonly customCategoryDraft = signal('');
  readonly selectedSizePreset = signal<SizePresetId>('letters');
  readonly showCustomSizeInput = signal(false);
  readonly customSizeDraft = signal('');
  readonly customColorDraft = signal('');
  readonly bulkStockDraft = signal('5');
  readonly packCostMode = signal(false);
  readonly packTotalCostText = signal('');
  readonly packUnitsText = signal('4');

  readonly displayedSizeOptions = computed(() => {
    const preset =
      SIZE_PRESETS.find((p) => p.id === this.selectedSizePreset()) ?? SIZE_PRESETS[0];
    const merged = Array.from(new Set([...preset.sizes, ...this.activeSizes()]));
    return merged.sort((a, b) => compareGarmentSizes(a, b));
  });

  readonly activePresetSummary = computed(() => {
    const preset =
      SIZE_PRESETS.find((p) => p.id === this.selectedSizePreset()) ?? SIZE_PRESETS[0];
    const preview = this.activeSizes().slice(0, 5).join(', ');
    const extra = this.activeSizes().length > 5 ? '…' : '';
    return `${preset.label} (${preview}${extra})`;
  });

  readonly salePriceError = computed<string | null>(() => {
    const cost = this.costPrice();
    const sale = this.salePrice();
    if (cost > 0 && sale > 0 && sale <= cost) {
      return `Debe superar el costo (S/ ${cost.toFixed(2)})`;
    }
    return null;
  });

  readonly calculatedPackUnitCost = computed(() => {
    const packCost = sanitizeDecimalInput(this.packTotalCostText());
    const units = sanitizeIntegerInput(this.packUnitsText());
    if (packCost <= 0 || units <= 0) return 0;
    return Math.round((packCost / units) * 100) / 100;
  });

  /**
   * Dynamic boutique categories: merges default categories with existing catalog categories
   * (e.g. Poleras) and the currently selected category.
   */
  readonly availableCategories = computed(() => {
    const seen = new Set<string>();
    const merged: string[] = [];

    const pushCat = (raw?: string | null) => {
      const trimmed = (raw ?? '').trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      merged.push(trimmed);
    };

    for (const cat of PRODUCT_CATEGORIES) {
      pushCat(cat);
    }
    for (const p of this.productService?.products() ?? []) {
      pushCat(p.category);
    }
    pushCat(this.productCategory());

    return merged;
  });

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
        return 'Costos, precio al público y rentabilidad del lote';
    }
  });

  readonly activeStepIndex = computed(() => {
    const idx = WIZARD_STEPS.findIndex((s) => s.id === this.activeModalTab());
    return idx >= 0 ? idx : 0;
  });

  readonly isInfoComplete = computed(() => this.productName().trim().length > 0);
  readonly isVariantsComplete = computed(() => this.variants().length > 0 && this.totalStock() > 0);
  readonly isFinanceComplete = computed(
    () => this.costPrice() > 0 && this.salePrice() > this.costPrice()
  );

  readonly stepMotionClass = computed(() => {
    const dir = this.stepDirection();
    if (dir === 'forward') return 'm3-anim-forward-in';
    if (dir === 'backward') return 'm3-anim-backward-in';
    return '';
  });

  /** Active sizes ordered canonically (XS -> XXL, then numeric/custom ascending). */
  readonly activeSizes = computed(() => {
    const unique = Array.from(new Set(this.variants().map((v) => v.size)));
    return unique.sort((a, b) => compareGarmentSizes(a, b));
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

  readonly filteredSuggestedColors = computed(() => {
    const query = this.customColorDraft()
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const all = this.suggestedColors();
    if (!query) return all;
    return all.filter((color) =>
      color
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .includes(query)
    );
  });

  readonly exactFilteredColorMatch = computed(() => {
    const needle = this.customColorDraft().trim().toLowerCase();
    if (!needle) return false;
    return this.suggestedColors().some((c) => c.trim().toLowerCase() === needle);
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

  readonly totalLotProfit = computed(() => this.totalStock() * Math.max(0, this.profit()));

  readonly markupOverCost = computed(() => {
    const cost = this.costPrice();
    const sale = this.salePrice();
    if (cost <= 0 || sale <= cost) return 0;
    return Math.round(((sale - cost) / cost) * 1000) / 10;
  });

  readonly costShareOfPrice = computed(() => {
    const sale = this.salePrice();
    const cost = this.costPrice();
    if (sale <= 0 || cost <= 0) return 0;
    return Math.min(100, Math.round((cost / sale) * 100));
  });

  readonly profitShareOfPrice = computed(() => {
    const sale = this.salePrice();
    const cost = this.costPrice();
    if (sale <= 0 || sale <= cost) return 0;
    return Math.max(0, 100 - this.costShareOfPrice());
  });

  readonly taxPercent = computed(() => this.settingsService?.config?.()?.taxPercent ?? 18);

  readonly unitIgv = computed(() => {
    const sale = this.salePrice();
    const tax = this.taxPercent();
    if (sale <= 0 || tax <= 0) return 0;
    return Math.round((sale - sale / (1 + tax / 100)) * 100) / 100;
  });

  readonly breakEvenUnits = computed(() => {
    const totalStock = this.totalStock();
    const investment = this.totalCostInvestment();
    const sale = this.salePrice();
    if (totalStock <= 0 || investment <= 0 || sale <= 0) return 0;
    return Math.min(totalStock, Math.ceil(investment / sale));
  });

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

  readonly showValidationBanner = computed(() => {
    const issue = this.validationIssue();
    if (!issue) return false;
    return this.attemptedSave() || this.costPrice() > 0 || this.salePrice() > 0;
  });

  readonly nextStepLabel = computed(() =>
    this.activeModalTab() === 'INFO' ? 'Siguiente: Variantes' : 'Siguiente: Precios'
  );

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
      this.isSwitchingStep.set(false);
      this.attemptedSave.set(false);
      this.selectedFile.set(null);
      this.showCustomCategoryInput.set(false);
      this.customCategoryDraft.set('');
      this.showCustomSizeInput.set(false);
      this.customSizeDraft.set('');
      this.customColorDraft.set('');
      this.bulkStockDraft.set('5');
      this.packCostMode.set(false);
      this.packTotalCostText.set('');
      this.packUnitsText.set('4');

      if (product) {
        this.productName.set(duplicate ? `${product.name} (Copia)` : product.name);
        this.productBrand.set(product.brand || '');
        this.productBarcode.set(
          duplicate ? `BAR-${Math.floor(100000 + Math.random() * 900000)}` : product.barcode || ''
        );
        this.productCategory.set(product.category || 'General');
        this.minStock.set(product.minStock ?? 5);
        this.costPrice.set(product.cost);
        this.salePrice.set(product.price);
        this.costInputText.set(product.cost > 0 ? String(product.cost) : '');
        this.saleInputText.set(product.price > 0 ? String(product.price) : '');
        this.selectedImage.set(hasValidProductImage(product.image) ? product.image! : null);

        if (product.variants && product.variants.length > 0) {
          this.selectedSizePreset.set(
            detectSizePresetFromSizes(product.variants.map((v) => v.size))
          );
          if (duplicate) {
            this.persistedVariantIds = new Set();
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
          this.selectedSizePreset.set(inferSizePresetForCategory(product.category));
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

    effect(() => {
      this.isOpen();
      this.activeModalTab();
      this.filteredSuggestedColors();
      queueMicrotask(() => this.updateColorStripScroll());
    });
  }

  private resetForm(): void {
    this.productName.set('');
    this.productBrand.set('');
    this.productBarcode.set('');
    this.productCategory.set('General');
    this.selectedSizePreset.set('letters');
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

  selectCategory(category: string): void {
    this.productCategory.set(category);
    // For brand-new products without stock entered yet, adapt the default size scale smoothly
    if (!this.editingProduct() && this.totalStock() === 0) {
      const inferred = inferSizePresetForCategory(category);
      if (inferred !== this.selectedSizePreset()) {
        this.selectSizePreset(inferred);
      }
    }
  }

  onSizePresetSelection(selection: string[]): void {
    const next = selection[0] as SizePresetId | undefined;
    if (next && next !== this.selectedSizePreset()) {
      this.selectSizePreset(next);
    }
  }

  selectSizePreset(presetId: SizePresetId): void {
    this.selectedSizePreset.set(presetId);
    // Replace zero-stock draft curve when switching scale on a new product so the matrix matches immediately
    if (!this.editingProduct() && this.totalStock() === 0) {
      const preset = SIZE_PRESETS.find((p) => p.id === presetId) ?? SIZE_PRESETS[0];
      const colors = this.activeMatrixColors();
      const targetColors = colors.length > 0 ? colors : ['Negro'];
      const next: ProductVariant[] = [];
      for (const color of targetColors) {
        for (const size of preset.defaultSelected) {
          next.push({ id: crypto.randomUUID(), size, color, stock: 0, barcode: '' });
        }
      }
      this.variants.set(next);
    }
  }

  addCustomSize(rawSize: string): void {
    const cleaned = rawSize.trim().replace(/\s+/g, ' ').slice(0, 30);
    if (!cleaned) return;
    if (!this.activeSizes().some((s) => s.toLowerCase() === cleaned.toLowerCase())) {
      const colors = this.activeMatrixColors();
      const targetColors = colors.length > 0 ? colors : ['Negro'];
      const additions: ProductVariant[] = targetColors.map((color) => ({
        id: crypto.randomUUID(),
        size: cleaned,
        color,
        stock: 0,
        barcode: '',
      }));
      this.variants.update((list) => [...list, ...additions]);
    }
    this.customSizeDraft.set('');
    this.showCustomSizeInput.set(false);
  }

  togglePackCostMode(): void {
    const next = !this.packCostMode();
    this.packCostMode.set(next);
    if (next && !this.packTotalCostText() && this.costPrice() > 0) {
      const units = sanitizeIntegerInput(this.packUnitsText()) || 4;
      const estimatedPack = Math.round(this.costPrice() * units * 100) / 100;
      this.packTotalCostText.set(String(estimatedPack));
    }
  }

  updatePackTotalCost(val: string): void {
    this.packTotalCostText.set(val);
    this.syncUnitCostFromPack();
  }

  updatePackUnits(val: string): void {
    this.packUnitsText.set(val);
    this.syncUnitCostFromPack();
  }

  private syncUnitCostFromPack(): void {
    const unitCost = this.calculatedPackUnitCost();
    if (unitCost > 0) {
      this.costPrice.set(unitCost);
      this.costInputText.set(Number.isInteger(unitCost) ? String(unitCost) : unitCost.toFixed(2));
    }
  }

  isStepComplete(step: ProductFormStep): boolean {
    if (step === 'INFO') return this.isInfoComplete();
    if (step === 'VARIANTS') return this.isVariantsComplete();
    return this.isFinanceComplete();
  }

  onStepChange(nextId: string): void {
    const order: ProductFormStep[] = ['INFO', 'VARIANTS', 'FINANCE'];
    const currentIdx = order.indexOf(this.activeModalTab());
    const nextStep = nextId as ProductFormStep;
    const nextIdx = order.indexOf(nextStep);
    if (nextIdx === -1 || nextIdx === currentIdx) return;

    const isBackward = nextIdx < currentIdx;
    this.stepDirection.set(isBackward ? 'backward' : 'forward');

    if (this.stageOverlay) {
      this.isSwitchingStep.set(true);
      this.appRef.tick();
      this.stageOverlay.runViewTransition(
        () => this.activeModalTab.set(nextStep),
        () => this.isSwitchingStep.set(false),
        { isExiting: isBackward, rootClass: 'vt-wizard-step' }
      );
      return;
    }

    this.activeModalTab.set(nextStep);
  }

  generateBarcode(): void {
    this.productBarcode.set(`BAR-${Math.floor(100000 + Math.random() * 900000)}`);
  }

  toggleCustomCategory(): void {
    const next = !this.showCustomCategoryInput();
    this.showCustomCategoryInput.set(next);
    if (next) {
      queueMicrotask(() => this.customCategoryInputRef()?.nativeElement.focus());
    } else {
      this.customCategoryDraft.set('');
    }
  }

  closeCustomCategory(): void {
    this.showCustomCategoryInput.set(false);
    this.customCategoryDraft.set('');
  }

  addCustomCategory(raw: string): void {
    const formatted = formatColorTitleCase(raw);
    if (!formatted) return;
    this.selectCategory(formatted);
    this.closeCustomCategory();
  }

  clearImage(event: Event): void {
    event.stopPropagation();
    this.selectedImage.set(null);
    this.selectedFile.set(null);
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

  onColorStripWheel(event: WheelEvent): void {
    const el = this.colorStripRef()?.nativeElement;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      event.preventDefault();
      el.scrollLeft += event.deltaY;
      this.updateColorStripScroll();
    }
  }

  scrollColorStrip(direction: -1 | 1): void {
    const el = this.colorStripRef()?.nativeElement;
    if (!el) return;
    el.scrollBy({ left: direction * 220, behavior: 'smooth' });
  }

  updateColorStripScroll(): void {
    const el = this.colorStripRef()?.nativeElement;
    if (!el) {
      this.canScrollColorsLeft.set(false);
      this.canScrollColorsRight.set(false);
      return;
    }
    this.canScrollColorsLeft.set(el.scrollLeft > 4);
    this.canScrollColorsRight.set(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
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
    this.attemptedSave.set(true);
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
    const sanitizedVariants: ProductVariant[] = prunedVariants.map((variant) => {
      const isPersisted = editingId !== null && this.persistedVariantIds.has(variant.id);
      return isPersisted
        ? variant
        : {
            ...variant,
            id: undefined as unknown as string,
          };
    });
    const { sizes, colors } = extractUniqueSizesAndColors(sanitizedVariants);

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
        this.toast.warning('Error al subir la imagen. Se guardará sin fotografía.');
        imageUrl = null;
      } finally {
        this.isUploadingImage.set(false);
        this.uploadProgress.set(0);
      }
    }

    const preservedStatus = editingId ? (this.editingProduct()?.status ?? 'active') : 'active';

    this.saved.emit({
      editingId,
      data: {
        name: this.productName().trim(),
        category: this.productCategory().trim() || 'General',
        brand: this.productBrand().trim() || 'DENRAF',
        price: this.salePrice(),
        cost: this.costPrice(),
        stock: this.totalStock(),
        minStock: this.minStock(),
        sizes,
        colors,
        variants: sanitizedVariants,
        barcode: this.productBarcode().trim() || `BAR-${Date.now()}`,
        image: hasValidProductImage(imageUrl) ? imageUrl! : null,
        status: preservedStatus,
      },
    });
  }
}
