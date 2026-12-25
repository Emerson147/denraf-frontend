import { describe, it, expect } from 'vitest';
import { ReporteVentas } from '../../../core/services/report.service';
import { Product, Sale } from '../../../core/models';
import {
  buildAbcBreakdown,
  buildHeatmapMatrix,
  buildPaymentBreakdown,
  buildReportsExportSections,
  computeNextFairSchedule,
  computeRealProfitSeries,
  enrichTopProducts,
  findBestSalesDay,
  mergeVendorsPerformance,
  normalizeFairCityName,
  normalizePaymentMethodLabel,
  normalizeWeekdayIndex,
  resolveOperationalMetrics,
  sortTopProducts,
} from './reports.rules';

const sampleReport: ReporteVentas = {
  ingresosTotales: 2000,
  gananciaNeta: 800,
  productosVendidos: 25,
  totalVentas: 12,
  ticketPromedio: 166.67,
  crecimientoSemanal: 14.5,
  ventasPorDia: { Lun: 400, Mar: 600, Jue: 1000 },
  ventasPorSemana: {},
  nombreFeriaJueves: 'Acobamba',
  nombreFeriaDomingo: 'Paucará',
  ventasFerias: 1200,
  gananciaFerias: 480,
  ventasTienda: 800,
  gananciaTienda: 320,
  ingresosFeriaJueves: 1200,
  ingresosFeriaDomingo: 0,
  mejorFeria: 'Acobamba',
  ingresosMejorFeria: 700,
  topProductos: [
    { nombre: 'Pantalon', categoria: 'Jeans', unidadesVendidas: 10, ingresos: 1200, margen: 40 },
  ],
  ventasPorCategoria: { Jeans: 1200, General: 800 },
  ventasPorVendedor: [
    { nombre: 'Emerson', totalVentas: 10, totalIngresos: 1700, ticketPromedio: 170, participacion: 85 },
  ],
  productosA: [
    { nombre: 'Pantalon', categoria: 'Jeans', unidades: 10, ingresos: 1200, porcentajeDelTotal: 60, clasificacion: 'A' },
  ],
  productosB: [
    { nombre: 'Casaca', categoria: 'General', unidades: 5, ingresos: 500, porcentajeDelTotal: 25, clasificacion: 'B' },
  ],
  productosC: [
    { nombre: 'Polo', categoria: 'General', unidades: 10, ingresos: 300, porcentajeDelTotal: 15, clasificacion: 'C' },
  ],
  promedioMovilJueves: 650,
  promedioMovilDomingo: 500,
  tendenciaJueves: 'Creciente',
  tendenciaDomingo: 'Estable',
  proximaFeria: 'Feria Acobamba',
  prediccionProximaFeria: 800,
  tendenciaProximaFeria: 'Creciente',
  confianzaProximaFeria: 'Alta',
  ventasAnuladas: 1,
  montoAnuladas: 85,
  totalDescuentos: 50,
  ventasPorMetodoPago: { cash: 900, yape: 1100 },
  ventasPorHora: [
    { diaSemana: 'MIERCOLES', hora: 11, cantidadVentas: 3, ingresos: 450 },
    { diaSemana: 'Jueves', hora: 22, cantidadVentas: 5, ingresos: 820 },
  ],
  desde: '2026-12-18T00:00:00',
  hasta: '2026-12-25T23:59:59',
  periodo: 'semana',
};

describe('reports.rules', () => {
  it('computes daily net profit series using real period margin instead of hardcoded 30%', () => {
    const profit = computeRealProfitSeries([400, 600, 1000], 2000, 800);
    expect(profit).toEqual([160, 240, 400]);
  });

  it('calculates real calendar days and Spanish formatted date until next fair', () => {
    const tuesday = new Date(2026, 11, 22, 10, 0, 0);
    const thuFair = computeNextFairSchedule(sampleReport, tuesday);
    expect(thuFair.dayLabel).toBe('Jueves');
    expect(thuFair.daysUntil).toBe(2);
    expect(thuFair.countdownLabel).toBe('En 2 días');
    expect(thuFair.formattedDateEs.toLowerCase()).toContain('jueves');
    expect(thuFair.confidence).toBe('Alta');

    const thursday = new Date(2026, 11, 24, 8, 0, 0);
    expect(computeNextFairSchedule(sampleReport, thursday).countdownLabel).toBe('Hoy');
  });

  it('normalizes weekdays, expands night hours automatically, and detects peak heatmap slot + window', () => {
    expect(normalizeWeekdayIndex('MIERCOLES')).toBe(2);
    expect(normalizeWeekdayIndex('Miércoles')).toBe(2);
    expect(normalizeWeekdayIndex('Thursday')).toBe(3);

    const matrix = buildHeatmapMatrix(sampleReport.ventasPorHora);
    expect(matrix.series).toHaveLength(7);
    expect(matrix.series[0].data.some((p) => p.x === '22:00')).toBe(true);
    expect(matrix.peakDay).toBe('Jueves');
    expect(matrix.peakHour).toBe('22:00');
    expect(matrix.peakRevenue).toBe(820);
    expect(matrix.peakWindowLabel).toBe('Noche (18:00+)');
  });

  it('falls back to real period sales when backend omits ventasPorMetodoPago, discounts, or cancelled count', () => {
    const legacyReport: ReporteVentas = {
      ...sampleReport,
      ventasPorMetodoPago: undefined,
      ventasAnuladas: undefined,
      montoAnuladas: undefined,
      totalDescuentos: undefined,
    };

    const periodSales: Sale[] = [
      {
        id: 's1',
        saleNumber: 'VENTA-1',
        date: new Date(2026, 11, 24, 15, 0),
        items: [],
        subtotal: 300,
        discount: 20,
        tax: 42.71,
        total: 280,
        paymentMethod: 'yape',
        status: 'completed',
        saleType: 'feria-acobamba',
        createdBy: 'Emerson',
      },
      {
        id: 's2',
        saleNumber: 'VENTA-2',
        date: new Date(2026, 11, 24, 16, 0),
        items: [],
        subtotal: 120,
        discount: 0,
        tax: 18.31,
        total: 120,
        paymentMethod: 'cash',
        status: 'completed',
        saleType: 'feria-acobamba',
        createdBy: 'Emerson',
      },
      {
        id: 's3',
        saleNumber: 'VENTA-3',
        date: new Date(2026, 11, 24, 17, 0),
        items: [],
        subtotal: 90,
        discount: 0,
        tax: 13.73,
        total: 90,
        paymentMethod: 'plin',
        status: 'cancelled',
        saleType: 'feria-acobamba',
        createdBy: 'Emerson',
      },
    ];

    const payments = buildPaymentBreakdown(legacyReport, periodSales);
    expect(payments).toHaveLength(2);
    expect(payments[0].label).toBe('Yape');
    expect(payments[0].amount).toBe(280);
    expect(payments[0].count).toBe(1);
    expect(payments[1].label).toBe('Efectivo');

    const ops = resolveOperationalMetrics(legacyReport, periodSales);
    expect(ops.totalDiscounts).toBe(20);
    expect(ops.cancelledCount).toBe(1);
    expect(ops.cancelledAmount).toBe(90);
  });

  it('enriches top products with real catalog images, sorts by margin/units, and detects best sales day', () => {
    const catalog = [
      { id: 'p1', name: 'Pantalon', image: 'https://cdn.example/pantalon.jpg' } as Product,
    ];
    const enriched = enrichTopProducts(sampleReport, catalog);
    expect(enriched[0].image).toBe('https://cdn.example/pantalon.jpg');
    expect(enriched[0].profit).toBe(480);

    const sorted = sortTopProducts(
      [
        { ...enriched[0], name: 'A', revenue: 500, margin: 20, sold: 10 },
        { ...enriched[0], name: 'B', revenue: 300, margin: 55, sold: 2 },
      ],
      'margin'
    );
    expect(sorted[0].name).toBe('B');
    expect(findBestSalesDay(sampleReport.ventasPorDia)).toEqual({ day: 'Jue', revenue: 1000 });
    expect(normalizeFairCityName('Paucara', 'Paucará')).toBe('Paucará');
  });

  it('merges backend period vendors with zero-sale active users without duplicates', () => {
    const merged = mergeVendorsPerformance(sampleReport.ventasPorVendedor, [
      { id: 'u1', nombre: 'Emerson', email: 'e@d.pe', role: 'ADMIN', active: true } as any,
      { id: 'u2', nombre: 'Ana', email: 'a@d.pe', role: 'VENDEDOR', active: true } as any,
    ]);

    expect(merged).toHaveLength(2);
    expect(merged[0].name).toBe('Emerson');
    expect(merged[0].initials).toBe('EM');
    expect(merged[1].name).toBe('Ana');
    expect(merged[1].revenue).toBe(0);
  });

  it('normalizes payment labels and builds numeric export sections with payments and real prediction', () => {
    expect(normalizePaymentMethodLabel('cash')).toBe('Efectivo');
    expect(normalizePaymentMethodLabel('yape')).toBe('Yape');

    const abc = buildAbcBreakdown(sampleReport);
    expect(abc.summary.A.share).toBe(60);

    const vendors = mergeVendorsPerformance(sampleReport.ventasPorVendedor, []);
    const payments = buildPaymentBreakdown(sampleReport, []);
    const ops = resolveOperationalMetrics(sampleReport, []);
    const sections = buildReportsExportSections(sampleReport, vendors, payments, ops, new Date(2026, 11, 22));

    expect(typeof sections['Resumen Ejecutivo'][0]['Valor']).toBe('number');
    expect(sections['Resumen Ejecutivo'][0]['Valor']).toBe(2000);
    expect(sections['Métodos de Pago']).toHaveLength(2);
    expect(sections['Predicción Feria'][0]['Tendencia']).toBe('Creciente');
    expect(sections['Predicción Feria'][0]['Confianza']).toBe('Alta');
  });
});
