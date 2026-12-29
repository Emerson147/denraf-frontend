import { describe, it, expect } from 'vitest';
import { InventoryMovement, Product } from '../../../core/models';
import {
  buildMovementsExportSections,
  buildUniformVariantQuantities,
  calculatePackUnitCost,
  computeMovementOperationPlan,
  computeMovementsSummary,
  filterMovements,
  formatMovementDate,
  parseMovementDate,
  resolveMovementDelta,
  resolveMovementTotalCost,
  resolveMovementUnitCost,
} from './inventory-movements.rules';

const baseProduct: Product = {
  id: 'prod-1',
  name: 'Casaca Bomber Minimalista',
  category: 'Casacas',
  price: 150,
  cost: 60,
  stock: 10,
  minStock: 3,
  sizes: ['S', 'M'],
  colors: ['Negro', 'Madera'],
  barcode: 'CAS-001',
  image: '/img/casaca.jpg',
  createdAt: new Date('2026-12-01T10:00:00'),
  updatedAt: new Date('2026-12-01T10:00:00'),
  variants: [
    { id: 'v-s-negro', size: 'S', color: 'Negro', stock: 4 },
    { id: 'v-m-madera', size: 'M', color: 'Madera', stock: 6 },
  ],
};

const sampleMovements: InventoryMovement[] = [
  {
    id: 'm1',
    movementNumber: 'MOV-0001',
    type: 'entrada',
    productId: 'prod-1',
    productName: 'Casaca Bomber Minimalista',
    variantId: 'v-s-negro',
    size: 'S',
    color: 'Negro',
    quantity: 5,
    cost: 60,
    totalCost: 300,
    reason: 'Compra mayorista',
    supplier: 'Textil Gamarra',
    invoice: 'F001-123',
    date: new Date('2026-12-25T10:00:00'),
    createdAt: [2026, 12, 25, 10, 0, 0] as unknown as string,
    createdBy: 'Emerson',
  },
  {
    id: 'm2',
    movementNumber: 'MOV-0002',
    type: 'ajuste',
    productId: 'prod-1',
    productName: 'Casaca Bomber Minimalista',
    variantId: 'v-m-madera',
    size: 'M',
    color: 'Madera',
    quantity: -2,
    reason: 'Conteo físico',
    date: new Date('2026-12-24T15:30:00'),
    createdAt: '2026-12-24T15:30:00',
    createdBy: 'Ana',
  },
];

describe('inventory-movements.rules', () => {
  it('parses Spring Boot LocalDateTime array and ISO strings safely', () => {
    const fromArray = parseMovementDate([2026, 12, 25, 14, 30, 0]);
    expect(fromArray).not.toBeNull();
    expect(fromArray?.getFullYear()).toBe(2026);
    expect(fromArray?.getMonth()).toBe(11);
    expect(fromArray?.getDate()).toBe(25);

    const fromIso = parseMovementDate('2026-12-25T10:15:00Z');
    expect(fromIso).not.toBeNull();

    expect(parseMovementDate(null)).toBeNull();
    expect(formatMovementDate(null)).toBe('Sin fecha');
  });

  it('resolves signed movement delta from quantityBefore and quantityAfter for Spring Boot ajuste', () => {
    const ajusteResponse: InventoryMovement = {
      ...sampleMovements[1],
      quantity: 2, // Spring Boot stores target stock (>= 0)
      quantityBefore: 8,
      quantityAfter: 2,
    };

    expect(resolveMovementDelta(ajusteResponse)).toBe(-6);
    expect(computeMovementsSummary([ajusteResponse]).netAdjustmentUnits).toBe(-6);
  });

  it('resolves unitCost/cost and computes totalCost fallback accurately', () => {
    const withUnitCost = {
      ...sampleMovements[0],
      cost: undefined,
      totalCost: undefined,
      unitCost: 42.5,
      quantity: 4,
    } as unknown as InventoryMovement;

    expect(resolveMovementUnitCost(withUnitCost)).toBe(42.5);
    expect(resolveMovementTotalCost(withUnitCost)).toBe(170);
  });

  it('computes real-time summary KPIs including investment, today counts, and net adjustments', () => {
    const now = new Date(2026, 11, 25, 18, 0, 0);
    const summary = computeMovementsSummary(sampleMovements, now);

    expect(summary.totalCount).toBe(2);
    expect(summary.entradasCount).toBe(1);
    expect(summary.todayEntradas).toBe(1);
    expect(summary.ajustesCount).toBe(1);
    expect(summary.todayAjustes).toBe(0);
    expect(summary.unitsReceived).toBe(5);
    expect(summary.totalInvestment).toBe(300);
    expect(summary.netAdjustmentUnits).toBe(-2);
  });

  it('filters movements across supplier, invoice, movementNumber, color, and user', () => {
    expect(filterMovements(sampleMovements, 'gamarra')).toHaveLength(1);
    expect(filterMovements(sampleMovements, 'F001-123')).toHaveLength(1);
    expect(filterMovements(sampleMovements, 'madera')).toHaveLength(1);
    expect(filterMovements(sampleMovements, 'ana')).toHaveLength(1);
    expect(filterMovements(sampleMovements, '   ')).toHaveLength(2);
  });

  it('computes Entrada plan adding stock to selected variants', () => {
    const plan = computeMovementOperationPlan(
      baseProduct,
      'entrada',
      { 'v-s-negro': 3, 'v-m-madera': 0 },
      null
    );

    expect(plan.error).toBeUndefined();
    expect(plan.lines).toHaveLength(1);
    expect(plan.lines[0].delta).toBe(3);
    expect(plan.lines[0].nextStock).toBe(7);
    expect(plan.netDelta).toBe(3);
    expect(plan.absoluteUnits).toBe(3);
    expect(plan.updatedTotalStock).toBe(13);
  });

  it('computes negative Ajuste delta accurately without summing raw physical counts', () => {
    const plan = computeMovementOperationPlan(
      baseProduct,
      'ajuste',
      { 'v-s-negro': 1, 'v-m-madera': 8 },
      null
    );

    expect(plan.error).toBeUndefined();
    expect(plan.lines).toHaveLength(2);
    expect(plan.lines[0].delta).toBe(-3);
    expect(plan.lines[1].delta).toBe(2);
    expect(plan.netDelta).toBe(-1);
    expect(plan.absoluteUnits).toBe(5);
    expect(plan.updatedTotalStock).toBe(9);
  });

  it('rejects negative physical counts', () => {
    const plan = computeMovementOperationPlan(
      baseProduct,
      'ajuste',
      { 'v-s-negro': -2 },
      null
    );

    expect(plan.error).toBeDefined();
    expect(plan.lines).toHaveLength(0);
  });

  it('builds Resumen Ejecutivo and Kardex Compras export sheets', () => {
    const sections = buildMovementsExportSections(sampleMovements);
    expect(Object.keys(sections)).toEqual(['Resumen Ejecutivo', 'Kardex Compras']);
    expect(sections['Kardex Compras']).toHaveLength(2);
    expect(sections['Kardex Compras'][0]['Inversión Total (S/)']).toBe(300);
    expect(sections['Kardex Compras'][0]['Proveedor']).toBe('Textil Gamarra');
  });

  it('calculates wholesale pack unit cost and uniform variant curve quantities', () => {
    expect(calculatePackUnitCost(180, 12)).toBe(15);
    expect(calculatePackUnitCost(100, 3)).toBe(33.33);
    expect(calculatePackUnitCost(0, 12)).toBe(0);
    expect(calculatePackUnitCost(120, 0)).toBe(0);

    const filled = buildUniformVariantQuantities(baseProduct.variants!, 6);
    expect(filled).toEqual({ 'v-s-negro': 6, 'v-m-madera': 6 });
  });
});
