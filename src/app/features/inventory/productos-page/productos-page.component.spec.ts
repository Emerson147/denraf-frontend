import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ProductosPageComponent } from './productos-page.component';
import { ProductService } from '../../../core/services/product.service';
import { ToastService } from '../../../core/services/toast.service';
import { ExportService } from '../../../core/services/export.service';
import { StageOverlayService } from '../../../core/dialog/stage-overlay.service';
import { CloudinaryService } from '../../../core/services/cloudinary.service';
import { Product } from '../../../core/models';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'prod-1',
    name: 'Casaca Bomber Minimalista',
    category: 'General',
    brand: 'DENRAF',
    price: 78,
    cost: 42,
    stock: 0,
    minStock: 5,
    sizes: ['S', 'M'],
    colors: ['Negro', 'Azul'],
    variants: [
      { id: 'v1', size: 'S', color: 'Negro', stock: 0 },
      { id: 'v2', size: 'M', color: 'Azul', stock: 0 },
    ],
    barcode: 'BAR-1798161074388',
    image: '/images/placeholder-product.svg',
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: 'prod-2',
    name: 'Pantalon Cargo',
    category: 'Pantalones',
    brand: 'VOLCAT',
    price: 110,
    cost: 55,
    stock: 7,
    minStock: 5,
    sizes: ['S', 'M'],
    colors: ['Negro'],
    variants: [
      { id: 'v3', size: 'S', color: 'Negro', stock: 4 },
      { id: 'v4', size: 'M', color: 'Negro', stock: 3 },
    ],
    barcode: 'BAR-1798161135420',
    image: '/images/placeholder-product.svg',
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: 'prod-3',
    name: 'Polo Basico Algodon',
    category: 'Polos',
    brand: 'DENRAF',
    price: 50,
    cost: 25,
    stock: 3,
    minStock: 5,
    sizes: ['M'],
    colors: ['Blanco'],
    variants: [{ id: 'v5', size: 'M', color: 'Blanco', stock: 3 }],
    barcode: 'BAR-555555',
    image: '/images/placeholder-product.svg',
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

describe('ProductosPageComponent (Fase 2B.4 M3 Expressive)', () => {
  const productsSig = signal<Product[]>(SAMPLE_PRODUCTS);
  let productServiceMock: {
    products: ReturnType<typeof productsSig.asReadonly>;
    isLoading: ReturnType<typeof signal<boolean>>;
    isSyncing: ReturnType<typeof signal<boolean>>;
    forceSync: ReturnType<typeof vi.fn>;
    updateStockAsync: ReturnType<typeof vi.fn>;
    updateProduct: ReturnType<typeof vi.fn>;
    updateProductAsync: ReturnType<typeof vi.fn>;
    createProductAsync: ReturnType<typeof vi.fn>;
    addProduct: ReturnType<typeof vi.fn>;
    deleteProduct: ReturnType<typeof vi.fn>;
    reactivateProduct: ReturnType<typeof vi.fn>;
  };
  let toastMock: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    warning: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
  };
  let exportServiceMock: {
    exportToExcel: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    productsSig.set(SAMPLE_PRODUCTS.map((p) => ({ ...p, variants: p.variants?.map((v) => ({ ...v })) })));

    productServiceMock = {
      products: productsSig.asReadonly(),
      isLoading: signal(false),
      isSyncing: signal(false),
      forceSync: vi.fn().mockResolvedValue(undefined),
      updateStockAsync: vi.fn().mockResolvedValue(true),
      updateProduct: vi.fn().mockReturnValue(true),
      updateProductAsync: vi.fn().mockResolvedValue(SAMPLE_PRODUCTS[0]),
      createProductAsync: vi.fn().mockResolvedValue(SAMPLE_PRODUCTS[0]),
      addProduct: vi.fn().mockReturnValue(SAMPLE_PRODUCTS[0]),
      deleteProduct: vi.fn().mockImplementation(async (id: string) => {
        productsSig.update((list) => list.filter((p) => p.id !== id));
        return true;
      }),
      reactivateProduct: vi.fn().mockImplementation(async (id: string) => {
        const target = productsSig().find((p) => p.id === id);
        if (!target) return null;
        const restored = { ...target, status: 'active' as const };
        productsSig.update((list) => list.map((p) => (p.id === id ? restored : p)));
        return restored;
      }),
    };

    toastMock = {
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
      info: vi.fn(),
    };

    exportServiceMock = {
      exportToExcel: vi.fn().mockResolvedValue(undefined),
    };

    const stageOverlayMock = {
      runViewTransition: (mutate: () => void, onDone?: () => void) => {
        mutate();
        onDone?.();
      },
    };

    const cloudinaryMock = {
      isConfigured: () => false,
      uploadImage: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [ProductosPageComponent],
      providers: [
        { provide: ProductService, useValue: productServiceMock },
        { provide: ToastService, useValue: toastMock },
        { provide: ExportService, useValue: exportServiceMock },
        { provide: StageOverlayService, useValue: stageOverlayMock },
        { provide: CloudinaryService, useValue: cloudinaryMock },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('computes dynamic categories including General and real-time KPIs', () => {
    const fixture = TestBed.createComponent(ProductosPageComponent);
    const comp = fixture.componentInstance;
    fixture.detectChanges();

    expect(comp.categories()).toEqual(['General', 'Pantalones', 'Polos']);
    expect(comp.summary().totalSkus).toBe(3);
    expect(comp.summary().totalUnits).toBe(10);
    expect(comp.summary().outCount).toBe(1);
    expect(comp.summary().lowCount).toBe(1);
    expect(comp.summary().healthyCount).toBe(1);
  });

  it('filters by dynamic category, stock status, and barcode, and sorts columns', () => {
    const fixture = TestBed.createComponent(ProductosPageComponent);
    const comp = fixture.componentInstance;
    fixture.detectChanges();

    comp.applyCategory('General');
    expect(comp.filteredProducts().map((p) => p.id)).toEqual(['prod-1']);

    comp.clearFilters();
    comp.applyStockStatus('low');
    expect(comp.filteredProducts().map((p) => p.id)).toEqual(['prod-3']);

    comp.clearFilters();
    comp.toggleSort('stock');
    expect(comp.filteredProducts()[0].id).toBe('prod-2');
    expect(comp.ariaSort('stock')).toBe('descending');
  });

  it('persists live variant stock adjustments via updateStockAsync', async () => {
    const fixture = TestBed.createComponent(ProductosPageComponent);
    const comp = fixture.componentInstance;
    fixture.detectChanges();

    const prod = SAMPLE_PRODUCTS[1];
    const variant = prod.variants![0];
    await comp.adjustVariantStock(prod, variant, 1);

    expect(productServiceMock.updateStockAsync).toHaveBeenCalledWith('prod-2', 1, 'v3', {
      size: 'S',
      color: 'Negro',
    });
  });

  it('archives selected products via M3 confirmation dialog without window.confirm and exports selection', async () => {
    const fixture = TestBed.createComponent(ProductosPageComponent);
    const comp = fixture.componentInstance;
    fixture.detectChanges();

    comp.toggleSelection('prod-1');
    comp.toggleSelection('prod-3');

    await comp.exportSelectedToExcel();
    expect(exportServiceMock.exportToExcel).toHaveBeenCalledTimes(1);

    comp.requestArchiveBulk();
    expect(comp.archiveDialogOpen()).toBe(true);
    expect(comp.archiveTargets()).toHaveLength(2);

    await comp.confirmArchive();
    expect(productServiceMock.deleteProduct).toHaveBeenCalledTimes(2);
    expect(comp.archiveDialogOpen()).toBe(false);
    expect(comp.selectedProducts()).toEqual([]);
    expect(comp.products()).toHaveLength(1);
  });

  it('switches view mode with View Transitions and opens wizard directly on VARIANTS step', () => {
    const fixture = TestBed.createComponent(ProductosPageComponent);
    const comp = fixture.componentInstance;
    fixture.detectChanges();

    expect(comp.viewMode()).toBe('list');
    comp.onViewModeSelection(['grid']);
    expect(comp.viewMode()).toBe('grid');
    expect(comp.isSwitchingViewMode()).toBe(false);

    comp.openEdit('prod-2', 'variants:prod-2', 'VARIANTS');
    expect(comp.isDialogOpen()).toBe(true);
    expect(comp.formInitialStep()).toBe('VARIANTS');
    expect(comp.isDuplicateMode()).toBe(false);
  });

  it('filters archived products, reactivates them, and audits missing-cost items', async () => {
    productsSig.set([
      ...SAMPLE_PRODUCTS,
      {
        ...SAMPLE_PRODUCTS[2],
        id: 'prod-hot',
        name: 'Polera Bordado',
        category: 'Poleras',
        cost: 0,
        price: 80,
        stock: 1,
        status: 'active',
      },
      {
        ...SAMPLE_PRODUCTS[0],
        id: 'prod-arch',
        name: 'Casaca Archivada',
        status: 'archived',
      },
    ]);

    const fixture = TestBed.createComponent(ProductosPageComponent);
    const comp = fixture.componentInstance;
    fixture.detectChanges();

    // Active summary excludes archived items and flags missing cost
    expect(comp.summary().totalSkus).toBe(4);
    expect(comp.missingCostCount()).toBe(1);

    comp.toggleMissingCostFilter(true);
    expect(comp.filteredProducts().map((p) => p.id)).toEqual(['prod-hot']);

    comp.clearFilters();
    comp.setCatalogStatusFilter('archived');
    expect(comp.filteredProducts().map((p) => p.id)).toEqual(['prod-arch']);

    await comp.reactivateProduct(comp.filteredProducts()[0]);
    expect(productServiceMock.reactivateProduct).toHaveBeenCalledWith('prod-arch');
    expect(comp.archivedCatalogProducts()).toHaveLength(0);
  });
});
