import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ProductFormModalComponent } from './product-form-modal.component';
import { CloudinaryService } from '../../../../core/services/cloudinary.service';
import { ProductService } from '../../../../core/services/product.service';
import { SettingsService } from '../../../../core/services/settings.service';
import { ToastService } from '../../../../core/services/toast.service';
import { Product } from '../../../../core/models';

const CATALOG_SEED: Product[] = [
  {
    id: 'cat-1',
    name: 'Casaca Atelier',
    category: 'Casacas',
    brand: 'DENRAF',
    price: 150,
    cost: 80,
    stock: 4,
    minStock: 5,
    sizes: ['M'],
    colors: ['Madera', 'Sky'],
    variants: [
      { id: 'v1', size: 'M', color: 'Madera', stock: 2 },
      { id: 'v2', size: 'M', color: 'Sky', stock: 2 },
    ],
    barcode: 'BAR-111',
    image: '/images/placeholder-product.svg',
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

describe('ProductFormModalComponent (Color x Size Matrix)', () => {
  const productsSig = signal<Product[]>(CATALOG_SEED);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ProductFormModalComponent],
      providers: [
        {
          provide: ProductService,
          useValue: { products: productsSig.asReadonly() },
        },
        {
          provide: SettingsService,
          useValue: { config: signal({ taxPercent: 18 }).asReadonly() },
        },
        {
          provide: CloudinaryService,
          useValue: { isConfigured: () => false, uploadImage: vi.fn() },
        },
        {
          provide: ToastService,
          useValue: { success: vi.fn(), warning: vi.fn(), info: vi.fn(), error: vi.fn() },
        },
      ],
    }).compileComponents();
  });

  it('suggests catalog fashion colors first, adds custom shades across all active sizes, and fills stock in bulk', () => {
    const fixture = TestBed.createComponent(ProductFormModalComponent);
    fixture.componentRef.setInput('isOpen', true);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    // Prioritizes catalog colors (Madera, Sky) ahead of defaults
    expect(comp.suggestedColors().slice(0, 2)).toEqual(['Madera', 'Sky']);

    // Default active sizes are S, M, L
    expect(comp.activeSizes()).toEqual(['S', 'M', 'L']);

    // Adding a custom fashion shade creates one cell per active size
    comp.addMatrixColor('madera oscura');
    expect(comp.activeMatrixColors()).toEqual(['Negro', 'Madera Oscura']);
    expect(comp.variants()).toHaveLength(6);

    // Individual cell update + bulk fill
    comp.setCellStock('Madera Oscura', 'M', '8');
    expect(comp.getCellStock('Madera Oscura', 'M')).toBe(8);
    expect(comp.rowTotalStock('Madera Oscura')).toBe(8);

    comp.bulkStockDraft.set('4');
    comp.fillAllVariantsStock();
    expect(comp.totalStock()).toBe(24);
    expect(comp.columnTotalStock('S')).toBe(8);
  });

  it('computes quick markup prices and reports actionable validation issues when incomplete', () => {
    const fixture = TestBed.createComponent(ProductFormModalComponent);
    fixture.componentRef.setInput('isOpen', true);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    expect(comp.validationIssue()).toEqual({
      message: 'Falta completar el nombre de la prenda',
      targetStep: 'INFO',
    });

    comp.productName.set('Casaca Denim Sky');
    comp.updateCost('60');
    comp.applyMarkupPercent(50);

    expect(comp.salePrice()).toBe(90);
    expect(comp.profit()).toBe(30);
    expect(comp.validationIssue()).toBeNull();
    expect(comp.isFormValid()).toBe(true);
  });

  it('prunes empty cells on assorted save and preloads curve with zero stock when duplicating', async () => {
    const fixture = TestBed.createComponent(ProductFormModalComponent);
    fixture.componentRef.setInput('isOpen', true);
    fixture.componentRef.setInput('editingProduct', CATALOG_SEED[0]);
    fixture.componentRef.setInput('isDuplicate', true);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    expect(comp.modalTitle()).toBe('Duplicar prenda');
    expect(comp.productName()).toBe('Casaca Atelier (Copia)');
    expect(comp.totalStock()).toBe(0);
    expect(comp.productBarcode()).not.toBe('BAR-111');

    // Buy assorted pack: only Madera M = 2, leave Sky M = 0
    comp.setCellStock('Madera', 'M', '2');
    const savedSpy = vi.fn();
    comp.saved.subscribe(savedSpy);

    await comp.saveProduct();
    expect(savedSpy).toHaveBeenCalledTimes(1);
    const payload = savedSpy.mock.calls[0][0];
    expect(payload.editingId).toBeNull();
    expect(payload.data.variants).toHaveLength(1);
    expect(payload.data.variants[0].color).toBe('Madera');
    expect(payload.data.variants[0].stock).toBe(2);
    expect(payload.data.variants[0].id).toBeUndefined();
  });

  it('preserves persisted variant IDs on edit while omitting IDs on newly added variants and supports custom categories', async () => {
    const fixture = TestBed.createComponent(ProductFormModalComponent);
    fixture.componentRef.setInput('isOpen', true);
    fixture.componentRef.setInput('editingProduct', CATALOG_SEED[0]);
    fixture.componentRef.setInput('isDuplicate', false);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    comp.addCustomCategory('poleras bordadas');
    expect(comp.productCategory()).toBe('Poleras Bordadas');
    expect(comp.availableCategories()).toContain('Poleras Bordadas');

    // Add a new size L (creates brand new unpersisted variants) and set stock on Madera L
    comp.toggleSize('L');
    comp.setCellStock('Madera', 'L', '5');

    const savedSpy = vi.fn();
    comp.saved.subscribe(savedSpy);

    await comp.saveProduct();
    expect(savedSpy).toHaveBeenCalledTimes(1);
    const payload = savedSpy.mock.calls[0][0];
    expect(payload.editingId).toBe('cat-1');

    const persistedV1 = payload.data.variants.find((v: { size: string; color: string }) => v.size === 'M' && v.color === 'Madera');
    const newVarL = payload.data.variants.find((v: { size: string; color: string }) => v.size === 'L' && v.color === 'Madera');
    expect(persistedV1?.id).toBe('v1');
    expect(newVarL?.id).toBeUndefined();
    expect(newVarL?.stock).toBe(5);
  });

  it('switches retail size scales (pants/kids/unit), adds custom sizes, and computes pack-to-unit cost', () => {
    const fixture = TestBed.createComponent(ProductFormModalComponent);
    fixture.componentRef.setInput('isOpen', true);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    // Selecting Jeans automatically switches to Pants numeric scale (28, 30, 32)
    comp.selectCategory('Jeans');
    expect(comp.selectedSizePreset()).toBe('pants');
    expect(comp.activeSizes()).toEqual(['28', '30', '32']);

    // Switching to Kids sorts numerically (2, 4, 6, 8, 10 instead of 10 before 2)
    comp.selectSizePreset('kids');
    comp.toggleSize('2');
    comp.toggleSize('10');
    expect(comp.activeSizes()).toEqual(['2', '4', '6', '8', '10']);

    // Custom size support (e.g. Brasier 34C or Pack x4)
    comp.addCustomSize('34C');
    expect(comp.activeSizes()).toContain('34C');

    // Pack-to-unit cost helper (e.g. Medias pack S/ 28 with 4 vendible 3-packs -> S/ 7.00 c/u)
    comp.togglePackCostMode();
    comp.updatePackTotalCost('28');
    comp.updatePackUnits('4');
    expect(comp.calculatedPackUnitCost()).toBe(7);
    expect(comp.costPrice()).toBe(7);

    // Or sold by single pair (12 pairs -> S/ 2.33 c/u)
    comp.updatePackUnits('12');
    expect(comp.calculatedPackUnitCost()).toBe(2.33);
    expect(comp.costPrice()).toBe(2.33);
  });
});
