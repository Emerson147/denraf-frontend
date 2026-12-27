import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { computed, signal } from '@angular/core';
import { of } from 'rxjs';
import { SalesHistoryComponent } from './sales-history.component';
import { SalesService } from '../../../core/services/sales.service';
import { ProductService } from '../../../core/services/product.service';
import { BackendAuthService } from '../../../core/services/backend-auth.service';
import { SettingsService } from '../../../core/services/settings.service';
import { ToastService } from '../../../core/services/toast.service';
import { SalesReportExporterService } from '../infrastructure/sales-report-exporter.service';
import { StageOverlayService } from '../../../core/dialog/stage-overlay.service';
import { Sale } from '../../../core/models';
import {
  SaleChannelFilter,
  SalePaymentFilter,
  SaleSortDirection,
  SaleSortField,
  SaleStatusFilter,
  computeAccountingSummary,
  computeSalesCounts,
  filterSales,
  filterSalesByQuery,
  sortSales,
} from '../domain/sales.rules';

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

const SAMPLE_SALES: Sale[] = [
  {
    id: 'sale-1',
    saleNumber: 'VENTA-0001',
    date: new Date('2026-12-24T10:15:00'),
    total: 118,
    subtotal: 100,
    discount: 0,
    tax: 18,
    paymentMethod: 'cash',
    items: [
      {
        productId: 'p1',
        productName: 'Casaca Bomber',
        quantity: 1,
        unitPrice: 118,
        subtotal: 118,
        size: 'M',
        color: 'Negro',
      },
    ],
    customer: { id: 'c1', name: 'Ana Torres', phone: '987654321', totalPurchases: 1, tier: 'nuevo' },
    vendedorId: 'u1',
    createdBy: 'u1',
    status: 'completed',
    saleType: 'tienda',
    notes: 'Canal: Feria · Pagó: S/ 150.00, Cambio: S/ 32.00',
  },
  {
    id: 'sale-2',
    saleNumber: 'VENTA-0002',
    date: new Date('2026-12-24T11:30:00'),
    total: 236,
    subtotal: 200,
    discount: 10,
    tax: 36,
    paymentMethod: 'yape',
    items: [
      {
        productId: 'p2',
        productName: 'Jean Wide Leg',
        quantity: 2,
        unitPrice: 118,
        subtotal: 236,
        size: 'S',
        color: 'Azul',
      },
    ],
    vendedorId: 'u1',
    createdBy: 'u1',
    status: 'completed',
    saleType: 'tienda',
    notes: '',
  },
  {
    id: 'sale-3',
    saleNumber: 'VENTA-0003',
    date: new Date('2026-12-24T12:00:00'),
    total: 500,
    subtotal: 423.73,
    discount: 0,
    tax: 76.27,
    paymentMethod: 'card',
    items: [
      {
        productId: 'p3',
        productName: 'Abrigo Oversize',
        quantity: 1,
        unitPrice: 500,
        subtotal: 500,
        size: 'L',
        color: 'Beige',
      },
    ],
    vendedorId: 'u1',
    createdBy: 'u1',
    status: 'cancelled',
    saleType: 'tienda',
    notes: '',
  },
];

describe('SalesHistoryComponent (M3 Expressive Accounting Master-Detail)', () => {
  let cancelSaleSpy: ReturnType<typeof vi.fn>;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    vi.stubGlobal('localStorage', createMemoryStorage());

    const dataset = signal<Sale[]>(SAMPLE_SALES);
    const searchQuery = signal('');
    const statusFilter = signal<SaleStatusFilter>('all');
    const paymentMethodFilter = signal<SalePaymentFilter>('all');
    const channelFilter = signal<SaleChannelFilter>('all');
    const sortField = signal<SaleSortField>('date');
    const sortDirection = signal<SaleSortDirection>('desc');
    const currentPage = signal(0);
    const pageSize = signal(10);
    const isLoading = signal(false);

    const queryMatched = computed(() => filterSalesByQuery(dataset(), searchQuery()));
    const matching = computed(() =>
      sortSales(
        filterSales(dataset(), {
          query: searchQuery(),
          status: statusFilter(),
          paymentMethod: paymentMethodFilter(),
          channel: channelFilter(),
        }),
        sortField(),
        sortDirection()
      )
    );
    const accounting = computed(() => computeAccountingSummary(matching()));

    cancelSaleSpy = vi.fn(() => true);
    fetchSpy = vi.fn(() => Promise.resolve());

    const mockSalesService = {
      isLoading,
      currentPage,
      pageSize,
      searchQuery,
      statusFilter,
      paymentMethodFilter,
      channelFilter,
      sortField,
      sortDirection,
      sales: matching,
      matchingSales: matching,
      distribution: computed(() => computeSalesCounts(queryMatched())),
      filteredCounts: computed(() => computeSalesCounts(matching())),
      accountingSummary: accounting,
      totalElements: computed(() => matching().length),
      totalPages: computed(() => 1),
      validElements: computed(() => accounting().count),
      totalFilteredRevenue: computed(() => accounting().total),
      setSearchQuery: (q: string) => searchQuery.set(q),
      setStatusFilter: (s: SaleStatusFilter) => statusFilter.set(s),
      setPaymentMethodFilter: (m: SalePaymentFilter) => paymentMethodFilter.set(m),
      setChannelFilter: (c: SaleChannelFilter) => channelFilter.set(c),
      toggleSort: (field: SaleSortField) => {
        if (sortField() === field) {
          sortDirection.update((d) => (d === 'asc' ? 'desc' : 'asc'));
        } else {
          sortField.set(field);
          sortDirection.set('desc');
        }
      },
      clearClientFilters: () => {
        searchQuery.set('');
        statusFilter.set('all');
        paymentMethodFilter.set('all');
        channelFilter.set('all');
      },
      fetchPaginatedSales: fetchSpy,
      changePageSize: (size: number) => {
        pageSize.set(size);
        return Promise.resolve();
      },
      cancelSale: cancelSaleSpy,
    };

    const mockStageOverlay = {
      runViewTransition: (mutate: () => void, cleanup?: () => void) => {
        mutate();
        cleanup?.();
      },
    };

    await TestBed.configureTestingModule({
      imports: [SalesHistoryComponent],
      providers: [
        provideRouter([]),
        { provide: SalesService, useValue: mockSalesService },
        { provide: ProductService, useValue: { getProductById: () => undefined } },
        {
          provide: BackendAuthService,
          useValue: { getUsers: () => of([{ id: 'u1', nombre: 'Elena' }]) },
        },
        {
          provide: SettingsService,
          useValue: { config: signal({ businessName: 'DENRAF', ruc: '20123456789', taxPercent: 18 }) },
        },
        {
          provide: ToastService,
          useValue: { info: vi.fn(), warning: vi.fn(), success: vi.fn(), error: vi.fn() },
        },
        {
          provide: SalesReportExporterService,
          useValue: {
            buildExportSections: vi.fn(() => ({ ventas: [] })),
            exportZenPdf: vi.fn(() => Promise.resolve()),
          },
        },
        { provide: StageOverlayService, useValue: mockStageOverlay },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('computes 4 accounting KPIs accurately, resolves parsed channel, and auto-selects first sale in inspector', () => {
    const fixture = TestBed.createComponent(SalesHistoryComponent);
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.summary().count).toBe(2);
    expect(comp.summary().total).toBe(354);
    expect(comp.summary().subtotal).toBe(300);
    expect(comp.summary().tax).toBe(54);
    expect(comp.summary().cashTotal).toBe(118);
    expect(comp.summary().digitalTotal).toBe(236);
    expect(comp.summary().cancelledCount).toBe(1);
    expect(comp.summary().cancelledTotal).toBe(500);
    expect(comp.cashSharePercent()).toBe(33);
    expect(comp.inspectedSale()?.saleNumber).toBe('VENTA-0003');

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('24 dic 2026');
    expect(text).toContain('Efectivo');
    expect(text).toContain('Yape');
    expect(text).toContain('Tarjeta');
    expect(text).toContain('Feria');
  });

  it('filters by parsed channel, payment method, and status, and sorts columns cleanly', () => {
    const fixture = TestBed.createComponent(SalesHistoryComponent);
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    comp.toggleChannelFilter('feria');
    fixture.detectChanges();
    expect(comp.filteredSales()).toHaveLength(1);
    expect(comp.filteredSales()[0].saleNumber).toBe('VENTA-0001');
    expect(comp.inspectedMeta().amountPaid).toBe(150);
    expect(comp.inspectedMeta().changeDue).toBe(32);

    comp.clearAllFilters();
    comp.toggleSort('total');
    fixture.detectChanges();
    expect(comp.filteredSales()[0].saleNumber).toBe('VENTA-0003');
  });

  it('clamps and applies custom local date ranges and delegates sale cancellation', () => {
    const fixture = TestBed.createComponent(SalesHistoryComponent);
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    comp.onCustomStartChange('2026-12-20');
    comp.onCustomEndChange('2026-12-10'); // earlier than start -> clamped
    expect(comp.customEndDate()).toBe('2026-12-20');

    comp.onCustomEndChange('2026-12-24');
    comp.applyCustomRange();
    fixture.detectChanges();

    expect(comp.selectedPeriod()).toBe('custom');
    expect(fetchSpy).toHaveBeenLastCalledWith(0, 10, {
      desde: '2026-12-20T00:00:00',
      hasta: '2026-12-24T23:59:59',
    });

    comp.openCancelFromDetail(SAMPLE_SALES[0]);
    comp.confirmCancelSale({ reason: 'Devolución', restoreStock: true });
    expect(cancelSaleSpy).toHaveBeenCalledWith('sale-1', 'Devolución', true);
  });
});
