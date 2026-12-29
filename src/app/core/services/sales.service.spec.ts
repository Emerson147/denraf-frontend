import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { SalesService } from './sales.service';
import { ProductService } from './product.service';
import { NotificationService } from './notification.service';
import { ToastService } from './toast.service';
import { ErrorHandlerService } from './error-handler.service';
import { ClientService } from './client.service';
import { GamificationService } from './gamification.service';
import { BackendAuthService } from './backend-auth.service';
import { SettingsService } from './settings.service';
import { DashboardService } from './dashboard.service';
import { SalesPort } from '../../features/sales/domain/sales.port';
import { ProductPort } from '../../features/inventory/domain/product.port';
import { Product, VentaRequest, VentaResponse } from '../models';
import { SaleDto } from '../../features/sales/domain/sales.models';

describe('SalesService.cancelSale (Stock Restoration Reconciliation)', () => {
  const flushAsync = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

  function setupTest(backendAutoRestoresOnCancel: boolean) {
    let backendProduct: Product = {
      id: 'prod-1',
      name: 'Casaca bomber minimalista',
      category: 'General',
      price: 78,
      cost: 40,
      stock: 0,
      minStock: 2,
      sizes: ['S', 'M'],
      colors: ['Negro', 'Blanco'],
      variants: [
        { id: 'v-s-blanco', size: 'S', color: 'Blanco', stock: 0 },
        { id: 'v-m-negro', size: 'M', color: 'Negro', stock: 0 },
      ],
      image: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const saleDto: SaleDto = {
      id: 'sale-13',
      saleNumber: 'VENTA-0013',
      createdAt: '2026-12-25T00:13:00',
      total: 312,
      paymentMethod: 'cash',
      status: 'completed',
      items: [
        {
          productId: 'prod-1',
          productName: 'Casaca bomber minimalista',
          quantity: 4,
          unitPrice: 78,
          subtotal: 312,
          size: 'M',
          color: 'Negro',
          // Simulates backend omitting variantId on GET /ventas
        },
      ],
    };

    const productUpdateSpy = vi.fn(async (_id: string, updated: Product): Promise<Product> => {
      backendProduct = {
        ...updated,
        variants: updated.variants?.map((v) => ({ ...v })),
      };
      return backendProduct;
    });

    const mockProductPort: Partial<ProductPort> = {
      fetchAll: vi.fn(async () => [
        {
          ...backendProduct,
          variants: backendProduct.variants?.map((v) => ({ ...v })),
        },
      ]),
      update: productUpdateSpy,
    };

    const mockSalesPort: Partial<SalesPort> = {
      fetchAllByFilter: vi.fn(async () => [{ ...saleDto }]),
      create: vi.fn(async (_req: VentaRequest) => ({}) as VentaResponse),
      cancel: vi.fn(async () => {
        saleDto.status = 'cancelled';
        if (backendAutoRestoresOnCancel) {
          backendProduct = {
            ...backendProduct,
            stock: 4,
            variants: backendProduct.variants!.map((v) =>
              v.id === 'v-m-negro' ? { ...v, stock: 4 } : { ...v }
            ),
          };
        }
      }),
    };

    const currentUser = signal<{ id: string } | null>({ id: 'u1' });

    TestBed.configureTestingModule({
      providers: [
        SalesService,
        ProductService,
        { provide: SalesPort, useValue: mockSalesPort },
        { provide: ProductPort, useValue: mockProductPort },
        { provide: BackendAuthService, useValue: { currentUser, isAuthenticated: () => true } },
        { provide: NotificationService, useValue: { success: vi.fn() } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } },
        {
          provide: ErrorHandlerService,
          useValue: {
            handleError: vi.fn(),
            handleSyncOperation: (fn: () => unknown) => fn(),
          },
        },
        { provide: ClientService, useValue: { getClientById: () => undefined } },
        { provide: GamificationService, useValue: { loadData: vi.fn() } },
        { provide: SettingsService, useValue: { taxRate: 0.18 } },
        { provide: DashboardService, useValue: { notifySalesChanged: vi.fn() } },
      ],
    });

    const salesService = TestBed.inject(SalesService);
    const productService = TestBed.inject(ProductService);
    return { salesService, productService, productUpdateSpy };
  }

  it('restores variant stock via (size, color) fallback when backend does not auto-restore on cancel', async () => {
    const { salesService, productService, productUpdateSpy } = setupTest(false);
    await productService.forceSync();
    await salesService.fetchPaginatedSales(0, 10);

    expect(productService.getProductById('prod-1')?.stock).toBe(0);

    const ok = salesService.cancelSale('sale-13', 'Devolución', true);
    expect(ok).toBe(true);
    await flushAsync();

    expect(productUpdateSpy).toHaveBeenCalledTimes(1);
    const restored = productService.getProductById('prod-1')!;
    expect(restored.stock).toBe(4);
    expect(restored.variants?.find((v) => v.id === 'v-m-negro')?.stock).toBe(4);
  });

  it('does not overwrite or double-restore stock when backend already restored it on cancel', async () => {
    const { salesService, productService, productUpdateSpy } = setupTest(true);
    await productService.forceSync();
    await salesService.fetchPaginatedSales(0, 10);

    const ok = salesService.cancelSale('sale-13', 'Devolución', true);
    expect(ok).toBe(true);
    await flushAsync();

    expect(productUpdateSpy).not.toHaveBeenCalled();
    const restored = productService.getProductById('prod-1')!;
    expect(restored.stock).toBe(4);
    expect(restored.variants?.find((v) => v.id === 'v-m-negro')?.stock).toBe(4);
  });
});
