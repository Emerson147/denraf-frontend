import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardResponse } from '../../core/models';
import { DashboardService } from '../../core/services/dashboard.service';
import { ProductService } from '../../core/services/product.service';
import { DashboardPageComponent } from './dashboard-page.component';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

const MOCK_DASHBOARD: DashboardResponse = {
  ventasHoy: 4,
  ingresosHoy: 420,
  ingresosSemana: 2850,
  gananciaNeta: 1120,
  inversionTotal: 1730,
  mejorDiaSemana: 'Sábado',
  ingresosMejorDia: 890,
  margenRentabilidad: 39.3,
  roi: 64.7,
  ticketPromedio: 142.5,
  ingresosSemanaAnterior: 2300,
  crecimientoSemanal: 23.9,
  ventasPorDia: { Lunes: 300, Martes: 450, Sábado: 890 },
  topProductos: [],
  actividadReciente: [
    {
      saleNumber: 'VTA-2026-0001',
      productoPrincipal: 'Blazer Lino Arena',
      total: 249.9,
      paymentMethod: 'yape',
      status: 'completed',
      createdAt: '2026-12-24T12:00:00Z',
    },
  ],
  productosRentables: [
    {
      nombre: 'Blazer Lino Arena',
      categoria: 'Sastrería',
      unidadesVendidas: 6,
      ingresos: 1500,
      margen: 40,
      gananciaGenerada: 600,
    },
    {
      nombre: 'Camisa Oxford',
      categoria: 'Camisas',
      unidadesVendidas: 5,
      ingresos: 750,
      margen: 40,
      gananciaGenerada: 300,
    },
  ],
  productosStockBajo: [
    { nombre: 'Blazer Lino Arena', categoria: 'Sastrería', stock: 2, minStock: 5 },
  ],
  proyeccion: {
    ingresosEstimados: 3200,
    ventasEstimadas: 22,
    tendencia: '+12%',
    confianza: 'high',
  },
  conversion: 0.42,
};

describe('DashboardPageComponent (M3 Expressive Bento)', () => {
  let dashboardDataSignal: ReturnType<typeof signal<DashboardResponse | null>>;
  let isLoadingSignal: ReturnType<typeof signal<boolean>>;
  let isRefreshingSignal: ReturnType<typeof signal<boolean>>;
  let errorSignal: ReturnType<typeof signal<string | null>>;
  let fetchSpy: ReturnType<typeof vi.fn>;
  let refreshSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    dashboardDataSignal = signal<DashboardResponse | null>(null);
    isLoadingSignal = signal(false);
    isRefreshingSignal = signal(false);
    errorSignal = signal<string | null>(null);
    fetchSpy = vi.fn().mockResolvedValue(undefined);
    refreshSpy = vi.fn().mockResolvedValue(undefined);

    TestBed.configureTestingModule({
      imports: [DashboardPageComponent],
      providers: [
        provideRouter([]),
        {
          provide: DashboardService,
          useValue: {
            dashboardData: dashboardDataSignal,
            isLoading: isLoadingSignal,
            isRefreshing: isRefreshingSignal,
            error: errorSignal,
            fetchDashboardData: fetchSpy,
            refresh: refreshSpy,
          },
        },
        {
          provide: ProductService,
          useValue: {
            products: signal([
              { id: 'p1', name: 'Blazer Lino Arena', image: 'https://cdn.denraf.pe/blazer.jpg' },
              { id: 'p2', name: 'Camisa Oxford', image: 'https://cdn.denraf.pe/camisa.jpg' },
            ]),
          },
        },
      ],
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches weekly dashboard metrics on init and maps period changes to backend endpoints', () => {
    const fixture = TestBed.createComponent(DashboardPageComponent);
    const component = fixture.componentInstance;

    component.ngOnInit();
    expect(fetchSpy).toHaveBeenCalledWith('semana');

    component.onPeriodChange({
      option: 'today',
      label: 'Hoy',
      startDate: new Date(2026, 11, 24),
      endDate: new Date(2026, 11, 24),
    });
    expect(fetchSpy).toHaveBeenCalledWith('hoy');
    expect(component.activePeriodLabel()).toBe('Hoy');

    component.onPeriodChange({
      option: 'custom',
      label: '2026-12-01 → 2026-12-24',
      startDate: new Date(2026, 11, 1),
      endDate: new Date(2026, 11, 24),
    });
    expect(fetchSpy).toHaveBeenCalledWith('custom', '2026-12-01', '2026-12-24');
  });

  it('computes real confidence progress, translates labels, and exposes stock badge count on M3 Tabs', () => {
    const fixture = TestBed.createComponent(DashboardPageComponent);
    const component = fixture.componentInstance;

    // Without data -> 0% confidence, never hardcoded 80%
    expect(component.projectionConfidence().percent).toBe(0);
    expect(component.projectionConfidence().label).toBe('Sin historial');

    dashboardDataSignal.set(MOCK_DASHBOARD);
    expect(component.projectionConfidence().label).toBe('Alta');
    expect(component.projectionConfidence().percent).toBe(90);

    // Spanish backend values ("Alta" / "Media" / "Baja") must map identically
    dashboardDataSignal.set({
      ...MOCK_DASHBOARD,
      proyeccion: { ...MOCK_DASHBOARD.proyeccion, confianza: 'Media' },
    });
    expect(component.projectionConfidence().label).toBe('Media');
    expect(component.projectionConfidence().percent).toBe(60);

    expect(component.paymentLabel('cash')).toBe('Efectivo');
    expect(component.paymentLabel('card')).toBe('Tarjeta');
    expect(component.paymentLabel('yape')).toBe('Yape');

    const stockTab = component.insightTabs().find((t) => t.id === 'stockBajo');
    expect(stockTab?.badge).toBe(1);
    expect(component.productSharePercent(1500)).toBe(100);
    expect(component.productSharePercent(750)).toBe(50);
  });

  it('filters recent transactions by status via M3 Filter Chips and resets filter on period change', () => {
    const fixture = TestBed.createComponent(DashboardPageComponent);
    const component = fixture.componentInstance;

    dashboardDataSignal.set({
      ...MOCK_DASHBOARD,
      actividadReciente: [
        ...MOCK_DASHBOARD.actividadReciente,
        {
          saleNumber: 'VTA-2026-0002',
          productoPrincipal: 'Camisa Oxford',
          total: 120,
          paymentMethod: 'efectivo',
          status: 'cancelled',
          createdAt: '2026-12-24T13:00:00Z',
        },
      ],
    });

    expect(component.transactionCounts()).toEqual({ all: 2, completed: 1, pending: 0, cancelled: 1 });
    expect(component.filteredTransactions().length).toBe(2);

    component.transactionFilter.set('cancelled');
    expect(component.filteredTransactions().length).toBe(1);
    expect(component.filteredTransactions()[0].saleNumber).toBe('VTA-2026-0002');

    component.onPeriodChange({
      option: 'today',
      label: 'Hoy',
      startDate: new Date(2026, 11, 24),
      endDate: new Date(2026, 11, 24),
    });
    expect(component.transactionFilter()).toBe('all');
  });

  it('delegates refreshDashboard() cleanly to DashboardService.refresh()', () => {
    const fixture = TestBed.createComponent(DashboardPageComponent);
    fixture.componentInstance.refreshDashboard();
    expect(refreshSpy).toHaveBeenCalledTimes(1);
  });

  it('computes directional Shared-Axis X motion classes and switches between bar and area chart modes', () => {
    const fixture = TestBed.createComponent(DashboardPageComponent);
    const component = fixture.componentInstance;

    dashboardDataSignal.set(MOCK_DASHBOARD);

    expect(component.leadGarment()?.nombre).toBe('Blazer Lino Arena');
    expect(component.leadGarment()?.image).toBe('https://cdn.denraf.pe/blazer.jpg');
    expect(component.runnerUpGarments().length).toBe(1);

    expect(component.chartMode()).toBe('bar');
    expect(component.weeklyChartOptions().chart?.type).toBe('bar');
    component.setChartMode('area');
    expect(component.chartMode()).toBe('area');
    expect(component.weeklyChartOptions().chart?.type).toBe('area');

    expect(component.tabDirection()).toBe('initial');
    expect(component.tabPanelMotionClass()).toBe('m3-anim-item-in');

    component.onInsightTabChange('proyeccion');
    expect(component.activeDashboardTab()).toBe('proyeccion');
    expect(component.tabDirection()).toBe('forward');
    expect(component.tabPanelMotionClass()).toBe('m3-anim-forward-in');

    component.onInsightTabChange('stockBajo');
    expect(component.activeDashboardTab()).toBe('stockBajo');
    expect(component.tabDirection()).toBe('backward');
    expect(component.tabPanelMotionClass()).toBe('m3-anim-backward-in');
  });
});
