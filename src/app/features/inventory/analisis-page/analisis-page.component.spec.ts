import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { AnalisisPageComponent } from './analisis-page.component';
import {
  BackendLiquidacionService,
  LiquidacionResponse,
} from '../../../core/services/backend-liquidacion.service';
import { InventoryService, InventoryMetrics, ProductAnalysis, StockAlert } from '../../../core/services/inventory.service';
import { Notification, NotificationService } from '../../../core/services/notification.service';
import { ProductService } from '../../../core/services/product.service';
import { ToastService } from '../../../core/services/toast.service';
import { StageOverlayService } from '../../../core/dialog/stage-overlay.service';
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

const SAMPLE_RESPONSE: LiquidacionResponse = {
  resumen: {
    totalCapital: 1500,
    capitalActivo: 900,
    capitalLento: 240,
    capitalCongelado: 360,
    metaLiberacion: 180,
    ratioLiquidez: 24,
    productosActivos: 3,
    productosLentos: 1,
    productosCongelados: 1,
  },
  productos: [
    {
      productoId: 'prod-1',
      nombre: 'Casaca Bomber',
      categoria: 'Casacas',
      stock: 6,
      costo: 60,
      precioActual: 120,
      diasSinVender: 35,
      feriasSinVender: 10,
      rotacionPorFeria: 0.1,
      estado: 'CONGELADO',
      precioConDescuento20: 96,
      precioConDescuento30: 84,
      precioConDescuento40: 72,
      precioCongelado: 60,
      capitalCongelado: 360,
      potencialRecuperacion: 576,
    },
  ],
};

describe('AnalisisPageComponent (Fase 2B.5 M3 Expressive)', () => {
  const productsSig = signal<Product[]>([
    {
      id: 'prod-1',
      name: 'Casaca Bomber',
      category: 'Casacas',
      brand: 'DENRAF',
      price: 120,
      cost: 60,
      stock: 6,
      minStock: 5,
      sizes: ['M'],
      colors: ['Negro'],
      variants: [],
      barcode: 'BAR-1',
      image: '',
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ]);
  const metricsSig = signal<InventoryMetrics>({
    totalProducts: 1,
    totalValue: 360,
    averageRotation: 0.5,
    criticalProducts: 0,
    lowStockProducts: 0,
    overstockedProducts: 0,
    outOfStockProducts: 0,
  });
  const alertsSig = signal<StockAlert[]>([]);
  const reordersSig = signal<ProductAnalysis[]>([]);
  const analyticsSig = signal<ProductAnalysis[]>([]);

  let liquidacionMock: { getLiquidaciones: ReturnType<typeof vi.fn> };
  const realtimeSig = signal<Notification | null>(null);
  let productServiceMock: {
    products: ReturnType<typeof productsSig.asReadonly>;
    updateProduct: ReturnType<typeof vi.fn>;
    updateProductAsync: ReturnType<typeof vi.fn>;
    forceSync: ReturnType<typeof vi.fn>;
  };
  let toastMock: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
    warning: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    vi.stubGlobal('localStorage', createMemoryStorage());

    liquidacionMock = {
      getLiquidaciones: vi.fn().mockReturnValue(of(SAMPLE_RESPONSE)),
    };

    realtimeSig.set(null);
    productServiceMock = {
      products: productsSig.asReadonly(),
      updateProduct: vi.fn().mockReturnValue(true),
      updateProductAsync: vi.fn().mockImplementation(async (id: string, updates: Partial<Product>) => ({
        ...productsSig()[0],
        ...updates,
        id,
      })),
      forceSync: vi.fn().mockResolvedValue(undefined),
    };

    toastMock = {
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
      warning: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [AnalisisPageComponent],
      providers: [
        provideRouter([]),
        { provide: BackendLiquidacionService, useValue: liquidacionMock },
        { provide: ProductService, useValue: productServiceMock },
        {
          provide: NotificationService,
          useValue: { latestRealtimeEvent: realtimeSig.asReadonly() },
        },
        { provide: ToastService, useValue: toastMock },
        {
          provide: InventoryService,
          useValue: {
            metrics: metricsSig.asReadonly(),
            stockAlerts: alertsSig.asReadonly(),
            reorderSuggestions: reordersSig.asReadonly(),
            productAnalytics: analyticsSig.asReadonly(),
          },
        },
        {
          provide: StageOverlayService,
          useValue: {
            runViewTransition: (mutate: () => void, onDone?: () => void) => {
              mutate();
              onDone?.();
            },
          },
        },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders capital health KPIs, switches tabs, and applies liquidation discount via M3 dialog', async () => {
    const fixture = TestBed.createComponent(AnalisisPageComponent);
    const comp = fixture.componentInstance;
    fixture.detectChanges();

    expect(comp.capitalHealth().totalInvested).toBe(1500);
    expect(comp.capitalHealth().frozenPercent).toBe(24);
    expect(comp.liquidationItems()).toHaveLength(1);
    // Smart default tab picks LIQUIDACION automatically when frozen SKUs exist
    expect(comp.activeTab()).toBe('LIQUIDACION');

    // Apply -30% liquidation tier via dialog (awaited against backend before refreshing liquidacion)
    const item = comp.liquidationItems()[0];
    comp.openDiscountDialog(item, 20, 'tbl:prod-1');
    expect(comp.discountDialogOpen()).toBe(true);

    comp.selectedDiscountTier.set(30);
    await comp.confirmApplyLiquidationPrice();

    expect(productServiceMock.updateProductAsync).toHaveBeenCalledWith('prod-1', { price: 84 });
    expect(liquidacionMock.getLiquidaciones).toHaveBeenCalledTimes(2);
    expect(comp.discountDialogOpen()).toBe(false);
    expect(toastMock.success).toHaveBeenCalledTimes(1);

    // SSE multi-device realtime event triggers background refresh
    realtimeSig.set({
      id: 'n1',
      type: 'info',
      priority: 'info',
      category: 'sales',
      title: 'Nueva venta',
      message: 'VENTA-0100',
      timestamp: new Date(),
      read: false,
    });
    fixture.detectChanges();
    expect(liquidacionMock.getLiquidaciones).toHaveBeenCalledTimes(3);

    // Tab navigation (ROTACION is before LIQUIDACION -> backward)
    comp.onTabChange('ROTACION');
    expect(comp.activeTab()).toBe('ROTACION');
    expect(comp.tabDirection()).toBe('backward');

    // RadialBar uses 4 distinct semantic colors (Sobrestock uses info blue, never colliding with success green)
    const radial = comp.inventoryHealthRadialOptions();
    expect(radial.chart?.type).toBe('radialBar');
    expect(radial.colors).toHaveLength(4);
    expect(radial.colors![0]).not.toBe(radial.colors![3]);

    // Comparative Sales 30d vs. Capital Stock chart has 2 series
    const comparison = comp.salesVsCapitalChartOptions();
    expect(comparison.series).toHaveLength(2);
  });

  it('falls back gracefully to local catalog capital when /liquidacion fails', () => {
    liquidacionMock.getLiquidaciones.mockReturnValue(throwError(() => new Error('500')));

    const fixture = TestBed.createComponent(AnalisisPageComponent);
    const comp = fixture.componentInstance;
    fixture.detectChanges();

    expect(comp.liquidacionError()).toBeTruthy();
    expect(comp.capitalHealth().isLocalFallback).toBe(true);
    expect(comp.capitalHealth().totalInvested).toBe(360);
  });
});
