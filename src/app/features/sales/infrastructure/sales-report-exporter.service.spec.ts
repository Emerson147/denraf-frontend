import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { SalesReportExporterService } from './sales-report-exporter.service';
import { LoggerService } from '../../../core/services/logger.service';
import { ToastService } from '../../../core/services/toast.service';
import { SettingsService } from '../../../core/services/settings.service';
import { Sale } from '../../../core/models';

const MOCK_SALES: Sale[] = [
  {
    id: 's1',
    saleNumber: 'VENTA-0001',
    date: new Date('2026-12-24T10:00:00'),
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
    vendedorId: 'u1',
    createdBy: 'u1',
    status: 'completed',
    saleType: 'tienda',
    notes: 'Canal: Feria · Comprobante: Boleta de Venta · Pagó: S/ 120.00, Cambio: S/ 2.00',
  },
  {
    id: 's2',
    saleNumber: 'VENTA-0002',
    date: new Date('2026-12-24T12:00:00'),
    total: 500,
    subtotal: 423.73,
    discount: 0,
    tax: 76.27,
    paymentMethod: 'card',
    items: [
      {
        productId: 'p2',
        productName: 'Abrigo Anulado',
        quantity: 2,
        unitPrice: 250,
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

describe('SalesReportExporterService (Accounting Accuracy)', () => {
  let service: SalesReportExporterService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        SalesReportExporterService,
        { provide: LoggerService, useValue: { log: vi.fn() } },
        { provide: ToastService, useValue: { warning: vi.fn(), success: vi.fn(), error: vi.fn() } },
        {
          provide: SettingsService,
          useValue: {
            config: signal({ businessName: 'DENRAF', ruc: '20123456789', taxPercent: 18 }),
          },
        },
      ],
    });
    service = TestBed.inject(SalesReportExporterService);
  });

  it('excludes cancelled sales from rankings/totals while emitting numeric Excel currency cells and parsed channels', () => {
    const sections = service.buildExportSections(
      MOCK_SALES,
      { count: 1, total: 118, average: 118 },
      'Hoy',
      () => 'Emerson Admin'
    );

    const resumen = sections['Resumen Ejecutivo'];
    const netRow = resumen.find((r) => r['Métrica'] === 'Venta Neta Activa (S/)');
    const igvRow = resumen.find((r) => r['Métrica'] === 'IGV 18% (S/)');
    const cancelledAmtRow = resumen.find((r) => r['Métrica'] === 'Monto Anulado (S/)');
    expect(netRow?.['Valor']).toBe(118);
    expect(igvRow?.['Valor']).toBe(18);
    expect(cancelledAmtRow?.['Valor']).toBe(500);

    // Channels must resolve Feria from structured notes and exclude cancelled Tienda sale
    const canales = sections['Resumen por Canal'];
    expect(canales).toHaveLength(1);
    expect(canales[0]['Canal']).toBe('Feria');
    expect(canales[0]['Total (S/)']).toBe(118);

    // Top products must exclude cancelled Abrigo Anulado
    const top = sections['Top Productos'];
    expect(top).toHaveLength(1);
    expect(top[0]['Producto']).toBe('Casaca Bomber');
    expect(typeof top[0]['Ingresos (S/)']).toBe('number');

    // Full sales list retains both rows with numeric totals and explicit Estado
    const listado = sections['Detalle de Ventas'];
    expect(listado).toHaveLength(2);
    expect(listado[0]['Canal']).toBe('Feria');
    expect(listado[0]['Comprobante']).toBe('Boleta');
    expect(typeof listado[0]['Total (S/)']).toBe('number');
    expect(listado[1]['Estado']).toBe('Anulada');
  });
});
