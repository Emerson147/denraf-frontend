import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { InventoryMovementsComponent } from './inventory-movements.component';
import { InventoryMovementService } from '../../../core/services/inventory-movement.service';
import { ProductService } from '../../../core/services/product.service';
import { BackendAuthService } from '../../../core/services/backend-auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { StageOverlayService } from '../../../core/dialog/stage-overlay.service';
import { InventoryMovement, Product } from '../../../core/models';

describe('InventoryMovementsComponent', () => {
  let fixture: ComponentFixture<InventoryMovementsComponent>;
  let component: InventoryMovementsComponent;

  const sampleProduct: Product = {
    id: 'p1',
    name: 'Polera Oversize',
    category: 'Poleras',
    price: 120,
    cost: 50,
    stock: 10,
    minStock: 2,
    sizes: ['S', 'M'],
    colors: ['Crudo', 'Negro'],
    barcode: 'POL-01',
    image: '/img/polera.jpg',
    createdAt: new Date('2026-12-01T10:00:00'),
    updatedAt: new Date('2026-12-01T10:00:00'),
    variants: [
      { id: 'v1', size: 'S', color: 'Crudo', stock: 4 },
      { id: 'v2', size: 'M', color: 'Negro', stock: 6 },
    ],
  };

  const sampleMovement: InventoryMovement = {
    id: 'mov-1',
    movementNumber: 'ENTR-0001',
    type: 'entrada',
    productId: 'p1',
    productName: 'Polera Oversize',
    variantId: 'v1',
    size: 'S',
    color: 'Crudo',
    quantity: 4,
    cost: 50,
    totalCost: 200,
    reason: 'Compra mayorista',
    supplier: 'Taller Sur',
    invoice: 'F001-99',
    date: new Date(),
    createdAt: new Date().toISOString(),
    createdBy: 'Emerson',
  };

  let movementServiceMock: {
    movements: ReturnType<typeof signal<InventoryMovement[]>>;
    totalElements: ReturnType<typeof signal<number>>;
    totalPages: ReturnType<typeof signal<number>>;
    currentPage: ReturnType<typeof signal<number>>;
    pageSize: ReturnType<typeof signal<number>>;
    isLoading: ReturnType<typeof signal<boolean>>;
    isRefreshing: ReturnType<typeof signal<boolean>>;
    currentTypeFilter: ReturnType<typeof signal<string | null>>;
    currentSearchFilter: ReturnType<typeof signal<string>>;
    currentDateRange: ReturnType<typeof signal<{ start: string; end: string } | null>>;
    fetchPaginatedMovements: ReturnType<typeof vi.fn>;
    changePageSize: ReturnType<typeof vi.fn>;
    registerBatch: ReturnType<typeof vi.fn>;
    registerEntrada: ReturnType<typeof vi.fn>;
    registerAjuste: ReturnType<typeof vi.fn>;
    forceSync: ReturnType<typeof vi.fn>;
    notifyInventoryChanged: ReturnType<typeof vi.fn>;
  };

  let productServiceMock: {
    products: ReturnType<typeof signal<Product[]>>;
    updateProduct: ReturnType<typeof vi.fn>;
    forceSync: ReturnType<typeof vi.fn>;
  };

  let toastMock: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    warning: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    movementServiceMock = {
      movements: signal<InventoryMovement[]>([sampleMovement]),
      totalElements: signal(1),
      totalPages: signal(1),
      currentPage: signal(0),
      pageSize: signal(20),
      isLoading: signal(false),
      isRefreshing: signal(false),
      currentTypeFilter: signal<string | null>(null),
      currentSearchFilter: signal(''),
      currentDateRange: signal<{ start: string; end: string } | null>(null),
      fetchPaginatedMovements: vi.fn().mockResolvedValue(undefined),
      changePageSize: vi.fn().mockResolvedValue(undefined),
      registerBatch: vi.fn().mockResolvedValue([sampleMovement]),
      registerEntrada: vi.fn().mockResolvedValue(sampleMovement),
      registerAjuste: vi.fn().mockResolvedValue({ ...sampleMovement, type: 'ajuste', quantity: 2 }),
      forceSync: vi.fn().mockResolvedValue(undefined),
      notifyInventoryChanged: vi.fn(),
    };

    productServiceMock = {
      products: signal<Product[]>([sampleProduct]),
      updateProduct: vi.fn(),
      forceSync: vi.fn().mockResolvedValue(undefined),
    };

    toastMock = {
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
      info: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [InventoryMovementsComponent],
      providers: [
        { provide: InventoryMovementService, useValue: movementServiceMock },
        { provide: ProductService, useValue: productServiceMock },
        {
          provide: BackendAuthService,
          useValue: { currentUser: signal({ nombre: 'Emerson' }) },
        },
        { provide: ToastService, useValue: toastMock },
        {
          provide: StageOverlayService,
          useValue: {
            runViewTransition: (mutate: () => void, done?: () => void) => {
              mutate();
              done?.();
            },
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(InventoryMovementsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('opens new movement dialog when clicking the Nueva Compra button in the DOM', () => {
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('button')
    ) as HTMLButtonElement[];
    const newPurchaseBtn = buttons.find((b) => b.textContent?.includes('Nueva Compra'));

    expect(newPurchaseBtn).toBeTruthy();
    newPurchaseBtn!.click();
    fixture.detectChanges();

    expect(component.showNewMovementDialog()).toBe(true);
    expect(component.activeModalStep()).toBe('ITEMS');
  });

  it('advances from Step 1 to Step 2 only when valid quantities exist and returns cleanly', () => {
    component.openNewMovementDialog('entrada');
    component.goToDetailsStep();
    expect(component.activeModalStep()).toBe('ITEMS');
    expect(toastMock.error).toHaveBeenCalled();

    component.selectProduct(sampleProduct);
    component.variantQuantities.set({ v1: 2 });
    component.goToDetailsStep();
    expect(component.activeModalStep()).toBe('DETAILS');

    component.goToItemsStep();
    expect(component.activeModalStep()).toBe('ITEMS');
  });

  it('computes real investment and entrada KPIs on init', () => {
    expect(movementServiceMock.fetchPaginatedMovements).toHaveBeenCalledWith(0, 20);
    expect(component.summary().entradasCount).toBe(1);
    expect(component.summary().totalInvestment).toBe(200);
    expect(component.summary().unitsReceived).toBe(4);
  });

  it('submits multi-variant purchase with changed unitCost via atomic registerBatch WITHOUT calling stale productService.updateProduct', async () => {
    component.openNewMovementDialog('entrada');
    component.selectProduct(sampleProduct);
    component.bulkFillInput.set('6');
    component.applyBulkFillToVariants(); // fills v1=6, v2=6 (+12 uds)
    component.updatePackUnits('12');
    component.updatePackTotalCost('720'); // S/ 60.00 unit cost (!== sampleProduct.cost 50)
    component.reason.set('Compra mayorista');

    expect(component.parsedUnitCost()).toBe(60);
    expect(component.operationPlan().absoluteUnits).toBe(12);

    await component.submitMovement();

    expect(movementServiceMock.registerBatch).toHaveBeenCalledTimes(1);
    expect(movementServiceMock.registerBatch).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'entrada',
          data: expect.objectContaining({ productId: 'p1', varianteId: 'v1', quantity: 6, unitCost: 60 }),
        }),
        expect.objectContaining({
          type: 'entrada',
          data: expect.objectContaining({ productId: 'p1', varianteId: 'v2', quantity: 6, unitCost: 60 }),
        }),
      ])
    );
    // Crucial regression check: NEVER overwrite backend stock with stale product PUT
    expect(productServiceMock.updateProduct).not.toHaveBeenCalled();
    expect(toastMock.success).toHaveBeenCalled();
    expect(component.showNewMovementDialog()).toBe(false);
  });

  it('does NOT close dialog or show success when backend batch returns null', async () => {
    movementServiceMock.registerBatch.mockResolvedValueOnce(null);

    component.openNewMovementDialog('entrada');
    component.selectProduct(sampleProduct);
    component.variantQuantities.set({ v1: 5 });
    component.reason.set('Compra mayorista');

    await component.submitMovement();

    expect(productServiceMock.updateProduct).not.toHaveBeenCalled();
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(toastMock.error).toHaveBeenCalled();
    expect(component.showNewMovementDialog()).toBe(true);
  });

  it('registers negative Ajuste using target stock (>= 0) and varianteId via registerBatch', async () => {
    component.openNewMovementDialog('ajuste');
    component.selectProduct(sampleProduct);
    component.variantQuantities.set({ v1: 2 }); // stock 4 -> 2 (delta -2, target stock = 2)
    component.reason.set('Conteo físico');

    expect(component.operationPlan().netDelta).toBe(-2);
    expect(component.operationPlan().updatedTotalStock).toBe(8);

    await component.submitMovement();

    expect(movementServiceMock.registerBatch).toHaveBeenCalledWith([
      expect.objectContaining({
        type: 'ajuste',
        data: expect.objectContaining({
          productId: 'p1',
          varianteId: 'v1',
          quantity: 2,
          reason: 'Conteo físico',
        }),
      }),
    ]);
    expect(productServiceMock.updateProduct).not.toHaveBeenCalled();
    expect(toastMock.success).toHaveBeenCalled();
    expect(component.showNewMovementDialog()).toBe(false);
  });

  it('blocks duplicate concurrent submissions while isSubmitting is active', async () => {
    let resolveRequest!: (val: InventoryMovement[] | null) => void;
    movementServiceMock.registerBatch.mockImplementationOnce(
      () => new Promise<InventoryMovement[] | null>((resolve) => (resolveRequest = resolve))
    );

    component.openNewMovementDialog('entrada');
    component.selectProduct(sampleProduct);
    component.variantQuantities.set({ v1: 3 });
    component.reason.set('Reposición de stock');

    const first = component.submitMovement();
    const second = component.submitMovement();

    expect(movementServiceMock.registerBatch).toHaveBeenCalledTimes(1);

    resolveRequest([sampleMovement]);
    await Promise.all([first, second]);

    expect(movementServiceMock.registerBatch).toHaveBeenCalledTimes(1);
  });
});
