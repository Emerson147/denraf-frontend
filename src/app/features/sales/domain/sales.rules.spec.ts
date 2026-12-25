import { Sale } from '../../../core/models';
import {
  computeAccountingSummary,
  computeSalesCounts,
  computeSalesSummary,
  extractTicketNumber,
  filterSales,
  filterSalesByQuery,
  formatPaymentMethodLabel,
  formatSaleAuditClipboard,
  formatSpanishDate,
  normalizePaymentMethodKey,
  paginateSales,
  parseSaleNotesMetadata,
  sortSales,
} from './sales.rules';
import { mapSaleDtoToDomain } from '../infrastructure/sales.mapper';

describe('sales.rules & sales.mapper', () => {
  const makeSale = (
    id: string,
    saleNumber: string,
    total: number,
    status: Sale['status'],
    paymentMethod = 'yape',
    quantity = 1,
    notes = '',
    createdAt = '2026-05-15T10:00:00'
  ): Sale =>
    mapSaleDtoToDomain(
      {
        id,
        saleNumber,
        createdAt,
        total,
        status,
        paymentMethod,
        notes,
        items: [
          {
            productId: 'p1',
            productName: 'Jean Slim',
            quantity,
            unitPrice: total / quantity,
            subtotal: total,
          },
        ],
      },
      0.18,
      () => undefined
    );

  it('maps SaleDto into domain Sale with dynamic tax breakdown and Spanish varianteId', () => {
    const sale = mapSaleDtoToDomain(
      {
        id: '1',
        saleNumber: 'VENTA-0042',
        createdAt: '2026-05-15T10:00:00',
        total: 118,
        status: 'completed',
        paymentMethod: 'yape',
        items: [
          {
            productId: 'p1',
            productName: 'Casaca Bomber',
            quantity: 2,
            unitPrice: 59,
            subtotal: 118,
            size: 'M',
            color: 'Negro',
            varianteId: 'var-m-negro',
          },
        ],
      },
      0.18,
      () => undefined
    );
    expect(sale.subtotal).toBeCloseTo(100, 4);
    expect(sale.tax).toBeCloseTo(18, 4);
    expect(sale.items[0].variantId).toBe('var-m-negro');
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

  it('normalizes legacy and English POS payment codes into Spanish labels', () => {
    expect(normalizePaymentMethodKey('cash')).toBe('cash');
    expect(normalizePaymentMethodKey('Efectivo')).toBe('cash');
    expect(normalizePaymentMethodKey('card')).toBe('card');
    expect(normalizePaymentMethodKey('Tarjeta')).toBe('card');
    expect(normalizePaymentMethodKey('plin')).toBe('plin');

    expect(formatPaymentMethodLabel('cash')).toBe('Efectivo');
    expect(formatPaymentMethodLabel('card')).toBe('Tarjeta');
    expect(formatPaymentMethodLabel('yape')).toBe('Yape');
    expect(formatPaymentMethodLabel('plin')).toBe('Plin');
  });

  it('parses POS structured channel and cash payment breakdown from notes', () => {
    const meta = parseSaleNotesMetadata({
      saleType: 'tienda',
      notes: 'Canal: Feria · Pagó: S/ 160.00, Cambio: S/ 4.00',
    });
    expect(meta).toEqual({
      channelKey: 'feria',
      channelLabel: 'Feria',
      amountPaid: 160,
      changeDue: 4,
      cleanNote: '',
    });

    const withCustomNote = parseSaleNotesMetadata({
      saleType: 'tienda',
      notes: 'Canal: Envío · Comprobante: Boleta de Venta · Entregar en portería',
    });
    expect(withCustomNote.channelKey).toBe('envio');
    expect(withCustomNote.channelLabel).toBe('Envío');
    expect(withCustomNote.documentLabel).toBe('Boleta');
    expect(withCustomNote.cleanNote).toBe('Entregar en portería');

    const clipboardText = formatSaleAuditClipboard(
      makeSale('1', 'VENTA-0012', 118, 'completed', 'cash', 1, 'Canal: Feria · Comprobante: Boleta de Venta · Pagó: S/ 120.00, Cambio: S/ 2.00'),
      'Emerson Admin',
      18
    );
    expect(clipboardText).toContain('VENTA-0012 (Boleta) · Completada');
    expect(clipboardText).toContain('Canal: Feria');
    expect(clipboardText).toContain('Op. Gravada: S/ 100.00 | IGV (18%): S/ 18.00 | Total: S/ 118.00');
    expect(clipboardText).toContain('Pago: Efectivo · Recibido: S/ 120.00 · Vuelto: S/ 2.00 · Cajero: Emerson Admin');
  });

  it('composes query, status, payment, and channel filters and computes accounting metrics', () => {
    const sales = [
      makeSale('1', 'VENTA-0001', 118, 'completed', 'cash', 2, 'Canal: Feria'),
      makeSale('2', 'VENTA-0002', 236, 'completed', 'yape', 1, 'Canal: Envío'),
      makeSale('3', 'VENTA-0003', 95, 'cancelled', 'card', 3, ''),
    ];

    const counts = computeSalesCounts(sales);
    expect(counts.total).toBe(3);
    expect(counts.completed).toBe(2);
    expect(counts.cancelled).toBe(1);
    expect(counts.totalUnits).toBe(3);
    expect(counts.byPayment).toEqual({ cash: 1, yape: 1, plin: 0, card: 1 });
    expect(counts.byChannel).toEqual({ tienda: 1, feria: 1, envio: 1 });

    const accounting = computeAccountingSummary(sales);
    expect(accounting.count).toBe(2);
    expect(accounting.total).toBeCloseTo(354, 2);
    expect(accounting.subtotal).toBeCloseTo(300, 2);
    expect(accounting.tax).toBeCloseTo(54, 2);
    expect(accounting.cashTotal).toBeCloseTo(118, 2);
    expect(accounting.digitalTotal).toBeCloseTo(236, 2);
    expect(accounting.cancelledCount).toBe(1);
    expect(accounting.cancelledTotal).toBeCloseTo(95, 2);

    expect(filterSales(sales, { channel: 'feria' })).toHaveLength(1);
    expect(filterSales(sales, { status: 'completed', paymentMethod: 'yape' })[0].saleNumber).toBe(
      'VENTA-0002'
    );
  });

  it('sorts sales by total and saleNumber and formats Spanish dates', () => {
    const sales = [
      makeSale('1', 'VENTA-0002', 80, 'completed', 'cash', 1, '', '2026-12-24T10:00:00'),
      makeSale('2', 'VENTA-0010', 250, 'completed', 'yape', 1, '', '2026-12-24T12:00:00'),
      makeSale('3', 'VENTA-0005', 150, 'completed', 'card', 1, '', '2026-12-24T11:00:00'),
    ];

    expect(sortSales(sales, 'total', 'desc').map((s) => s.saleNumber)).toEqual([
      'VENTA-0010',
      'VENTA-0005',
      'VENTA-0002',
    ]);
    expect(sortSales(sales, 'saleNumber', 'asc').map((s) => s.saleNumber)).toEqual([
      'VENTA-0002',
      'VENTA-0005',
      'VENTA-0010',
    ]);
    expect(formatSpanishDate('2026-12-24T22:16:00')).toBe('24 dic 2026');
  });
});
