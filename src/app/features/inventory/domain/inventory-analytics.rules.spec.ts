import { Product } from '../../../core/models';
import { LiquidacionItem, LiquidacionResumen } from '../../../core/services/backend-liquidacion.service';
import {
  buildInventoryAbcItems,
  buildInventoryAnalyticsExportSections,
  buildLiquidationPlanItems,
  classifyFairRotation,
  computeCapitalHealth,
  computeFairSegmentCounts,
} from './inventory-analytics.rules';

const MOCK_PRODUCTS: Product[] = [
  {
    id: 'p1',
    name: 'Casaca Bomber',
    category: 'Casacas',
    brand: 'DENRAF',
    price: 120,
    cost: 60,
    stock: 10,
    minStock: 5,
    sizes: ['M'],
    colors: ['Negro'],
    variants: [],
    barcode: 'BAR-1',
    image: '',
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

const MOCK_ITEMS: LiquidacionItem[] = [
  {
    productoId: 'p1',
    nombre: 'Casaca Bomber',
    categoria: 'Casacas',
    stock: 6,
    costo: 60,
    precioActual: 120,
    diasSinVender: 35,
    feriasSinVender: 10,
    rotacionPorFeria: 0.1,
    estado: 'CONGELADO',
    precioConDescuento20: 96,
    precioConDescuento30: 84,
    precioConDescuento40: 72,
    precioCongelado: 60,
    capitalCongelado: 360,
    potencialRecuperacion: 576,
  },
  {
    productoId: 'p2',
    nombre: 'Jean Wide Leg',
    categoria: 'Jeans',
    stock: 5,
    costo: 55,
    precioActual: 110,
    diasSinVender: 2,
    feriasSinVender: 0,
    rotacionPorFeria: 2.5,
    estado: 'ACTIVO',
    precioConDescuento20: 88,
    precioConDescuento30: 77,
    precioConDescuento40: 66,
    precioCongelado: 55,
    capitalCongelado: 0,
    potencialRecuperacion: 0,
  },
  {
    productoId: 'p3',
    nombre: 'Polo Pima',
    categoria: 'Polos',
    stock: 8,
    costo: 30,
    precioActual: 65,
    diasSinVender: 15,
    feriasSinVender: 5,
    rotacionPorFeria: 0.4,
    estado: 'LENTO',
    precioConDescuento20: 52,
    precioConDescuento30: 45.5,
    precioConDescuento40: 39,
    precioCongelado: 30,
    capitalCongelado: 0,
    potencialRecuperacion: 0,
  },
];

describe('inventory-analytics.rules', () => {
  it('computes normalized capital health and falls back to local catalog when backend is empty', () => {
    const fallback = computeCapitalHealth(null, MOCK_PRODUCTS);
    expect(fallback.isLocalFallback).toBe(true);
    expect(fallback.totalInvested).toBe(600);
    expect(fallback.activePercent).toBe(100);

    const resumen: LiquidacionResumen = {
      totalCapital: 1000,
      capitalActivo: 500,
      capitalLento: 150,
      capitalCongelado: 350,
      metaLiberacion: 200,
      ratioLiquidez: 35,
      productosActivos: 4,
      productosLentos: 2,
      productosCongelados: 1,
    };
    const health = computeCapitalHealth(resumen, MOCK_PRODUCTS);
    expect(health.isLocalFallback).toBe(false);
    expect(health.activePercent).toBe(50);
    expect(health.slowPercent).toBe(15);
    expect(health.frozenPercent).toBe(35);
    expect(health.targetLiberation).toBe(200);
  });

  it('builds 3-tier liquidation plans, classifies fair rotation segments, and builds 4 export sheets', () => {
    const plans = buildLiquidationPlanItems(MOCK_ITEMS);
    expect(plans).toHaveLength(1);
    expect(plans[0].week1).toEqual({
      discountPercent: 20,
      label: 'Sem. 1 (-20%)',
      price: 96,
      unitProfit: 36,
    });
    expect(plans[0].week3.price).toBe(72);

    const rotation = classifyFairRotation(MOCK_ITEMS);
    const counts = computeFairSegmentCounts(rotation);
    expect(counts).toEqual({ all: 3, high: 1, variety: 1, frozen: 1 });
    expect(rotation.find((r) => r.productId === 'p2')?.shouldReorder).toBe(true);

    const sections = buildInventoryAnalyticsExportSections({
      capital: computeCapitalHealth(null, MOCK_PRODUCTS),
      liquidation: plans,
      rotation,
      abcItems: buildInventoryAbcItems([
        {
          product: MOCK_PRODUCTS[0],
          totalSold: 12,
          revenue: 1440,
          rotationRate: 0.4,
          daysUntilStockout: 25,
          status: 'healthy',
          demandLevel: 'medium',
          reorderQuantity: 0,
        },
      ]),
      reorders: [],
      alerts: [],
    });
    expect(Object.keys(sections)).toEqual([
      'Resumen Ejecutivo',
      'Análisis ABC',
      'Plan Liquidación',
      'Rotación por Feria',
      'Sugerido Comprar',
    ]);
    expect(sections['Análisis ABC'][0]['Clasificación']).toBe('A');
    expect(typeof sections['Plan Liquidación'][0]['Capital en Riesgo (S/)']).toBe('number');

    // Excludes 0-stock items from rotation stagnant counts and flags cost=0 items as missingCost
    const rotationWithSoldOut = classifyFairRotation([
      ...MOCK_ITEMS,
      { ...MOCK_ITEMS[0], productoId: 'p-out', stock: 0, estado: 'CONGELADO' },
    ]);
    expect(rotationWithSoldOut.find((r) => r.productId === 'p-out')).toBeUndefined();

    const abcHotSale = buildInventoryAbcItems([
      {
        product: { ...MOCK_PRODUCTS[0], id: 'p-hot', cost: 0, price: 80 },
        totalSold: 2,
        revenue: 160,
        rotationRate: 0.1,
        daysUntilStockout: 10,
        status: 'healthy',
        demandLevel: 'low',
        reorderQuantity: 0,
      },
    ]);
    expect(abcHotSale[0].missingCost).toBe(true);
    expect(abcHotSale[0].marginPercent).toBe(0);
  });
});
