import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { InventoryService } from './inventory.service';
import { ProductService } from './product.service';
import { SalesService } from './sales.service';
import { Product, Sale } from '../models';

describe('InventoryService (Analytics Accuracy & Regressions)', () => {
  const productsSig = signal<Product[]>([]);
  const salesSig = signal<Sale[]>([]);

  beforeEach(() => {
    productsSig.set([
      {
        id: 'p1',
        name: 'Casaca Bomber',
        category: 'Casacas',
        brand: 'DENRAF',
        price: 100,
        cost: 50,
        stock: 10,
        minStock: 5,
        sizes: ['M'],
        colors: ['Negro'],
        variants: [{ id: 'v1', size: 'M', color: 'Negro', stock: 10 }],
        barcode: 'BAR-1',
        image: '',
        status: 'active',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'p2',
        name: 'Polo Basico',
        category: 'Polos',
        brand: 'DENRAF',
        price: 50,
        cost: 25,
        stock: 4,
        minStock: 6,
        sizes: ['S'],
        colors: ['Blanco'],
        variants: [{ id: 'v2', size: 'S', color: 'Blanco', stock: 4 }],
        barcode: 'BAR-2',
        image: '',
        status: 'active',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'p-arch',
        name: 'Archivado',
        category: 'General',
        brand: 'DENRAF',
        price: 50,
        cost: 25,
        stock: 20,
        minStock: 5,
        sizes: ['M'],
        colors: ['Negro'],
        variants: [],
        barcode: 'BAR-3',
        image: '',
        status: 'archived',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    salesSig.set([
      {
        id: 's-ok',
        saleNumber: 'VENTA-0001',
        date: new Date(),
        total: 300,
        subtotal: 254.24,
        discount: 0,
        tax: 45.76,
        paymentMethod: 'cash',
        items: [
          { productId: 'p1', productName: 'Casaca Bomber', size: 'M', quantity: 10, unitPrice: 100, subtotal: 1000 },
        ],
        createdBy: 'u1',
        status: 'completed',
        saleType: 'tienda',
      },
      {
        id: 's-cancelled',
        saleNumber: 'VENTA-0002',
        date: new Date(),
        total: 900,
        subtotal: 762.71,
        discount: 0,
        tax: 137.29,
        paymentMethod: 'cash',
        items: [
          { productId: 'p1', productName: 'Casaca Bomber', size: 'M', quantity: 30, unitPrice: 100, subtotal: 3000 },
        ],
        createdBy: 'u1',
        status: 'cancelled',
        saleType: 'tienda',
      },
    ]);

    TestBed.configureTestingModule({
      providers: [
        InventoryService,
        { provide: ProductService, useValue: { products: productsSig.asReadonly() } },
        { provide: SalesService, useValue: { allSales: salesSig.asReadonly() } },
      ],
    });
  });

  it('excludes cancelled sales and archived products, uses 60-day overstock threshold, and avoids Infinity alert copy', () => {
    const service = TestBed.inject(InventoryService);
    const analytics = service.productAnalytics();

    // Archived product is excluded
    expect(analytics.map((a) => a.product.id)).toEqual(['p1', 'p2']);

    // p1 only counts 10 units from completed sale (ignores 30 units from cancelled sale)
    const p1 = analytics.find((a) => a.product.id === 'p1')!;
    expect(p1.totalSold).toBe(10);
    // 10 units in 30 days = 0.33/day -> 10 in stock = 30 days coverage -> healthy (NOT overstocked!)
    expect(p1.status).toBe('healthy');

    // p2 has stock 4 <= minStock 6 and zero sales -> low status, alert must NOT say "Infinity"
    const p2 = analytics.find((a) => a.product.id === 'p2')!;
    expect(p2.status).toBe('low');
    expect(p2.reorderQuantity).toBeGreaterThan(0);

    const lowAlert = service.stockAlerts().find((a) => a.product.id === 'p2')!;
    expect(lowAlert.message).not.toContain('Infinity');

    // productsByCategory excludes archived products
    expect(service.productsByCategory().map((c) => c.category)).toEqual(['Casacas', 'Polos']);

    // Applies proportional sale.discount to 30-day net revenue
    salesSig.set([
      {
        id: 's-disc',
        saleNumber: 'VENTA-0003',
        date: new Date(),
        total: 180,
        subtotal: 200,
        discount: 20,
        tax: 27.46,
        paymentMethod: 'cash',
        items: [
          { productId: 'p1', productName: 'Casaca Bomber', size: 'M', quantity: 2, unitPrice: 100, subtotal: 200 },
        ],
        createdBy: 'u1',
        status: 'completed',
        saleType: 'tienda',
      },
    ]);
    const p1Discounted = service.productAnalytics().find((a) => a.product.id === 'p1')!;
    expect(p1Discounted.revenue).toBe(180);
  });
});
