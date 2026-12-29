import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Client, Product, VentaRequest, VentaResponse } from '../../../core/models';
import { BackendAuthService } from '../../../core/services/backend-auth.service';
import { ClientService } from '../../../core/services/client.service';
import { DashboardService } from '../../../core/services/dashboard.service';
import { SalesPort } from '../../sales/domain/sales.port';
import { SaleDto } from '../../sales/domain/sales.models';
import { ProductPort } from '../../inventory/domain/product.port';
import { PosFacade } from './pos.facade';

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
      store.set(key, String(value));
    },
  };
}

class InMemorySalesPort extends SalesPort {
  createdRequests: VentaRequest[] = [];
  nextResponseOverride: Partial<VentaResponse> | null = null;
  async fetchAllByFilter(): Promise<SaleDto[]> {
    return [];
  }
  async create(request: VentaRequest): Promise<VentaResponse> {
    this.createdRequests.push(request);
    const override = this.nextResponseOverride;
    this.nextResponseOverride = null;
    return {
      id: 'sale-1',
      saleNumber: 'VENTA-0001',
      total: 118,
      subtotal: 100,
      discount: request.discount ?? 0,
      tax: request.tax ?? 18,
      paymentMethod: request.paymentMethod,
      status: 'completed',
      createdAt: new Date().toISOString(),
      ...override,
    };
  }
  async cancel(): Promise<void> {}
}

class InMemoryProductPort extends ProductPort {
  createdProducts: Product[] = [];
  async fetchAll(): Promise<Product[]> {
    return [];
  }
  async create(product: Product): Promise<Product> {
    const saved: Product = {
      ...product,
      id: `prod-db-${this.createdProducts.length + 1}`,
      variants: product.variants?.map((v, idx) => ({
        ...v,
        id: `var-db-${this.createdProducts.length + 1}-${idx + 1}`,
      })),
    };
    this.createdProducts.push(saved);
    return saved;
  }
  async update(_id: string, product: Product): Promise<Product> {
    return product;
  }
  async remove(): Promise<void> {}
  async reactivate(id: string): Promise<Product> {
    const found = this.createdProducts.find((p) => p.id === id);
    return found ? { ...found, status: 'active' } : ({ id, status: 'active' } as Product);
  }
}

describe('PosFacade (Hexagonal integration with in-memory ports)', () => {
  let facade: PosFacade;
  let salesPort: InMemorySalesPort;
  let authService: BackendAuthService;
  let clientService: ClientService;

  const product: Product = {
    id: 'prod-1',
    name: 'Polo Básico',
    category: 'Polos',
    price: 118,
    cost: 50,
    stock: 10,
    minStock: 2,
    sizes: ['M'],
    image: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const client: Client = {
    id: 'client-1',
    name: 'Ana Torres',
    phone: '999888777',
    totalSpent: 0,
    totalPurchases: 0,
    tier: 'nuevo',
  };

  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    salesPort = new InMemorySalesPort();

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SalesPort, useValue: salesPort },
        { provide: ProductPort, useClass: InMemoryProductPort },
        PosFacade,
      ],
    });

    authService = TestBed.inject(BackendAuthService);
    clientService = TestBed.inject(ClientService);
    facade = TestBed.inject(PosFacade);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('captures client LTV and sale total BEFORE clearing cart on finalizeCheckout', async () => {
    authService.currentUser.set({
      token: 'opaque-token',
      id: 'vendor-uuid-1',
      email: 'vendedor@denraf.com',
      nombre: 'Carlos',
      rol: 'VENDEDOR',
      expiresIn: 3600,
    });
    localStorage.setItem('denraf_token', 'opaque-token');

    const ltvSpy = vi.spyOn(clientService, 'updateClientLtvLocally');
    vi.spyOn(clientService, 'forceSync').mockResolvedValue(undefined);

    facade.addItem(product);
    facade.selectClient(client);
    facade.setQuickPayment('yape');

    await facade.finalizeCheckout();

    expect(salesPort.createdRequests).toHaveLength(1);
    expect(salesPort.createdRequests[0].vendedorId).toBe('vendor-uuid-1');
    expect(salesPort.createdRequests[0].paymentMethod).toBe('yape');
    expect(salesPort.createdRequests[0].tax).toBeCloseTo(18, 4);

    // Verifica que LTV recibió el customerId y el total REAL (118), no null ni 0
    expect(ltvSpy).toHaveBeenCalledWith('client-1', 118);

    // Carrito y cliente limpios tras éxito
    expect(facade.cart()).toEqual([]);
    expect(facade.selectedClient()).toBeNull();
  });

  it('rejects checkout without authenticated user and preserves the cart', async () => {
    const httpTesting = TestBed.inject(HttpTestingController);
    facade.addItem(product);
    facade.setQuickPayment('cash');

    await expect(facade.finalizeCheckout()).rejects.toThrow('Usuario no autenticado');
    expect(facade.cart()).toHaveLength(1);
    expect(salesPort.createdRequests).toHaveLength(0);
    httpTesting.verify();
  });

  it('notifies DashboardService in real time after sale, computes cash change, and supports Plin', async () => {
    authService.currentUser.set({
      token: 'opaque-token',
      id: 'vendor-uuid-2',
      email: 'caja@denraf.com',
      nombre: 'Lucía',
      rol: 'VENDEDOR',
      expiresIn: 3600,
    });
    localStorage.setItem('denraf_token', 'opaque-token');

    const dashboardService = TestBed.inject(DashboardService);
    const notifySpy = vi.spyOn(dashboardService, 'notifySalesChanged');
    vi.spyOn(clientService, 'forceSync').mockResolvedValue(undefined);

    facade.addItem(product);
    facade.setQuickPayment('cash');
    facade.setCashReceived(200);
    expect(facade.changeDue()).toBeCloseTo(82, 2);

    await facade.finalizeCheckout();

    expect(notifySpy).toHaveBeenCalledTimes(1);
    expect(salesPort.createdRequests[0].notes).toContain('Pagó: S/ 200.00');
    expect(salesPort.createdRequests[0].notes).toContain('Cambio: S/ 82.00');
    expect(facade.cashReceived()).toBe(0);

    facade.addItem(product);
    facade.setQuickPayment('plin');
    await facade.finalizeCheckout();

    expect(salesPort.createdRequests[1].paymentMethod).toBe('plin');
    expect(notifySpy).toHaveBeenCalledTimes(2);
  });

  it('prevents double-submit while a sale HTTP request is already in flight', async () => {
    authService.currentUser.set({
      token: 'opaque-token',
      id: 'vendor-uuid-3',
      email: 'caja@denraf.com',
      nombre: 'Lucía',
      rol: 'VENDEDOR',
      expiresIn: 3600,
    });
    localStorage.setItem('denraf_token', 'opaque-token');
    vi.spyOn(clientService, 'forceSync').mockResolvedValue(undefined);

    let resolveSale!: (v: VentaResponse) => void;
    vi.spyOn(salesPort, 'create').mockImplementation(
      (req) =>
        new Promise<VentaResponse>((resolve) => {
          salesPort.createdRequests.push(req);
          resolveSale = resolve;
        })
    );

    facade.addItem(product);
    facade.setQuickPayment('card');

    const first = facade.finalizeCheckout();
    const second = facade.finalizeCheckout(); // Must be ignored while submitting

    expect(facade.isSubmitting()).toBe(true);
    resolveSale({
      id: 'sale-2',
      saleNumber: 'VENTA-0002',
      total: 118,
      subtotal: 100,
      discount: 0,
      tax: 18,
      paymentMethod: 'card',
      status: 'completed',
      createdAt: new Date().toISOString(),
    });

    await Promise.all([first, second]);
    expect(facade.isSubmitting()).toBe(false);
    expect(salesPort.createdRequests).toHaveLength(1);
  });

  it('tracks live remaining stock per variant/product and generates smart cash bills > total', () => {
    const pantalon: Product = {
      ...product,
      id: 'prod-pantalon',
      name: 'Pantalon',
      price: 110,
      stock: 6,
      variants: [
        { id: 'var-s', size: 'S', color: 'Amarillo', stock: 1 },
        { id: 'var-m', size: 'M', color: 'Amarillo', stock: 5 },
      ],
    };

    expect(facade.getRemainingProductStock(pantalon)).toBe(6);
    expect(facade.getRemainingVariantStock(pantalon.variants![0])).toBe(1);

    facade.addItem(pantalon, pantalon.variants![0]);
    expect(facade.getRemainingVariantStock(pantalon.variants![0])).toBe(0);
    expect(facade.getRemainingVariantStock(pantalon.variants![1])).toBe(5);
    expect(facade.getRemainingProductStock(pantalon)).toBe(5);

    facade.addItem(pantalon, pantalon.variants![1]);
    expect(facade.total()).toBe(220);
    // Smart bills for S/ 220 must all be > 220 (e.g. [230, 250, 300])
    expect(facade.smartCashBills()).toEqual([230, 250, 300]);
  });

  it('applies percentage discount to net totals and captures real backend saleNumber in lastCompletedSale', async () => {
    authService.currentUser.set({
      token: 'opaque-token',
      id: 'vendor-uuid-4',
      email: 'caja@denraf.com',
      nombre: 'Emerson',
      rol: 'ADMIN',
      expiresIn: 3600,
    });
    localStorage.setItem('denraf_token', 'opaque-token');
    vi.spyOn(clientService, 'forceSync').mockResolvedValue(undefined);

    facade.addItem({ ...product, price: 200 }, undefined, 'Empaque regalo');
    facade.setChannel('envio');
    facade.setReceiptType('boleta');
    facade.setDiscountPercent(10);

    expect(facade.discountAmount()).toBe(20);
    expect(facade.total()).toBe(180);
    expect(facade.subtotal() + facade.tax()).toBeCloseTo(180, 2);

    salesPort.nextResponseOverride = {
      saleNumber: 'VENTA-0099',
      subtotal: 200, // Backend Venta.subtotal is gross IGV-inclusive before discount
      tax: 27.46,
      discount: 20,
      total: 180,
    };

    facade.setQuickPayment('cash');
    facade.setCashReceived(200);
    await facade.finalizeCheckout();

    expect(salesPort.createdRequests[0].discount).toBe(20);
    expect(salesPort.createdRequests[0].notes).toContain('Empaque regalo');
    expect(facade.lastCompletedSale()?.saleNumber).toBe('VENTA-0099');
    expect(facade.lastCompletedSale()?.grossTotal).toBe(200);
    expect(facade.lastCompletedSale()?.subtotal).toBe(152.54); // Op. Gravada = 180 - 27.46
    expect(facade.lastCompletedSale()?.tax).toBe(27.46);
    expect(facade.lastCompletedSale()?.total).toBe(180);
    expect(facade.lastCompletedSale()?.cashierName).toBe('Emerson');
    expect(facade.lastCompletedSale()?.documentType).toBe('boleta');
    expect(facade.lastCompletedSale()?.channelLabel).toBe('Envío');
    expect(facade.lastCompletedSale()?.changeDue).toBe(20);
    expect(facade.discountPercent()).toBe(0);
  });

  it('registers a quick product on the fly (venta en caliente) and adds it immediately to the cart', async () => {
    authService.currentUser.set({
      token: 'opaque-token',
      id: 'admin-uuid-1',
      email: 'admin@denraf.com',
      nombre: 'Emerson',
      rol: 'ADMIN',
      expiresIn: 3600,
    });
    expect(facade.canCreateQuickProduct()).toBe(true);

    facade.searchQuery.set('Polera Nueva');
    const created = await facade.registerQuickProduct({
      name: 'Polera Nueva',
      category: 'Poleras',
      price: 95,
      stock: 4,
      cost: 0,
      size: 'L',
      color: 'Negro',
    });

    expect(created.id).toBe('prod-db-1');
    expect(created.variants?.[0].id).toBe('var-db-1-1');
    expect(facade.searchQuery()).toBe('');
    expect(facade.cart()).toHaveLength(1);
    expect(facade.cart()[0].product.id).toBe('prod-db-1');
    expect(facade.cart()[0].variant?.id).toBe('var-db-1-1');
    expect(facade.total()).toBe(95);
  });
});
