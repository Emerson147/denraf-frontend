import { Sale } from '../../../core/models';
import {
  computeSalesSummary,
  extractTicketNumber,
  filterSalesByQuery,
  paginateSales,
} from './sales.rules';
import { mapSaleDtoToDomain } from '../infrastructure/sales.mapper';

describe('sales.rules & sales.mapper', () => {
  const makeSale = (id: string, saleNumber: string, total: number, status: Sale['status']): Sale =>
    mapSaleDtoToDomain(
      {
        id,
        saleNumber,
        createdAt: '2026-05-15T10:00:00',
        total,
        status,
        paymentMethod: 'yape',
        items: [{ productId: 'p1', productName: 'Jean Slim', quantity: 1, unitPrice: total, subtotal: total }],
      },
      0.18,
      () => undefined
    );

  it('maps SaleDto into domain Sale with dynamic tax breakdown', () => {
    const sale = makeSale('1', 'VENTA-0042', 118, 'completed');
    expect(sale.subtotal).toBeCloseTo(100, 4);
    expect(sale.tax).toBeCloseTo(18, 4);
    expect(extractTicketNumber(sale.saleNumber)).toBe(42);
  });

  it('computes summary excluding cancelled sales', () => {
    const sales = [
      makeSale('1', 'VENTA-0001', 100, 'completed'),
      makeSale('2', 'VENTA-0002', 200, 'completed'),
      makeSale('3', 'VENTA-0003', 999, 'cancelled'),
    ];
    const summary = computeSalesSummary(sales);
    expect(summary).toEqual({ count: 2, total: 300, average: 150 });
  });

  it('filters across all sales BEFORE paginating so page-2 items remain searchable', () => {
    const sales = Array.from({ length: 15 }, (_, idx) =>
      makeSale(`id-${idx}`, `VENTA-${String(idx + 1).padStart(4, '0')}`, 50, 'completed')
    );

    const matched = filterSalesByQuery(sales, 'VENTA-0014');
    expect(matched).toHaveLength(1);

    const page = paginateSales(matched, 0, 10);
    expect(page.items).toHaveLength(1);
    expect(page.items[0].saleNumber).toBe('VENTA-0014');
    expect(page.totalPages).toBe(1);
  });
});
