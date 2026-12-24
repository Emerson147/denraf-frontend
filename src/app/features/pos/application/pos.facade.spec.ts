import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Client, Product, VentaRequest, VentaResponse } from '../../../core/models';
import { BackendAuthService } from '../../../core/services/backend-auth.service';
import { ClientService } from '../../../core/services/client.service';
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
  async fetchAllByFilter(): Promise<SaleDto[]> {
    return [];
  }
  async create(request: VentaRequest): Promise<VentaResponse> {
    this.createdRequests.push(request);
    return {
      id: 'sale-1',
      saleNumber: 'VENTA-0001',
      total: 118,
      subtotal: 100,
      discount: 0,
      tax: 18,
      paymentMethod: request.paymentMethod,
      status: 'completed',
      createdAt: new Date().toISOString(),
    };
  }
  async cancel(): Promise<void> {}
}

class InMemoryProductPort extends ProductPort {
  async fetchAll(): Promise<Product[]> {
    return [];
  }
  async create(product: Product): Promise<Product> {
    return product;
  }
  async update(): Promise<void> {}
  async remove(): Promise<void> {}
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
    vi.spyOn(clientService, 'forceSync').mockImplementation(() => {});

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
});
