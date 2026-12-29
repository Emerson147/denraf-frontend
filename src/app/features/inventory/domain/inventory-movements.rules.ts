import { InventoryMovement, Product, ProductVariant } from '../../../core/models';

export type MovementFormType = 'entrada' | 'ajuste';

export interface MovementSummary {
  readonly totalCount: number;
  readonly entradasCount: number;
  readonly todayEntradas: number;
  readonly ajustesCount: number;
  readonly todayAjustes: number;
  readonly unitsReceived: number;
  readonly totalInvestment: number;
  readonly netAdjustmentUnits: number;
}

export interface MovementOperationLine {
  readonly productId: string;
  readonly productName: string;
  readonly variantId?: string;
  readonly size?: string;
  readonly color?: string;
  readonly currentStock: number;
  readonly nextStock: number;
  readonly delta: number;
}

export interface MovementOperationPlan {
  readonly lines: readonly MovementOperationLine[];
  readonly netDelta: number;
  readonly absoluteUnits: number;
  readonly updatedVariants?: ProductVariant[];
  readonly updatedTotalStock: number;
  readonly error?: string;
}

export const MOVEMENT_QUICK_REASONS: Record<MovementFormType, readonly string[]> = {
  entrada: [
    'Compra mayorista',
    'Reposición de stock',
    'Nueva colección',
    'Ingreso por proveedor',
  ],
  ajuste: [
    'Conteo físico',
    'Corrección de inventario',
    'Merma / Daño',
    'Devolución interna',
  ],
};

const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Calculates unit cost from a wholesale pack / dozen purchase (e.g. S/ 180 / 12 = S/ 15.00).
 */
export function calculatePackUnitCost(packTotalCost: number, unitsInPack: number): number {
  if (!Number.isFinite(packTotalCost) || packTotalCost <= 0) return 0;
  if (!Number.isFinite(unitsInPack) || unitsInPack <= 0) return 0;
  return round2(packTotalCost / Math.floor(unitsInPack));
}

/**
 * Builds a uniform variant quantity map for 1-click curve filling in the movement wizard.
 */
export function buildUniformVariantQuantities(
  variants: readonly ProductVariant[],
  fillValue: number
): Record<string, number> {
  const safe = Math.max(0, Math.floor(Number.isFinite(fillValue) ? fillValue : 0));
  const next: Record<string, number> = {};
  for (const v of variants) {
    next[v.id] = safe;
  }
  return next;
}

/**
 * Safely parses movement timestamps from Date, ISO string, or Spring Boot LocalDateTime array.
 */
export function parseMovementDate(dateInput: unknown): Date | null {
  if (!dateInput) return null;
  if (dateInput instanceof Date) {
    return Number.isNaN(dateInput.getTime()) ? null : dateInput;
  }
  if (Array.isArray(dateInput) && dateInput.length >= 3) {
    const parsed = new Date(
      Number(dateInput[0]),
      Number(dateInput[1]) - 1,
      Number(dateInput[2]),
      Number(dateInput[3] || 0),
      Number(dateInput[4] || 0),
      Number(dateInput[5] || 0)
    );
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(String(dateInput));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatMovementDate(dateInput: unknown): string {
  const parsed = parseMovementDate(dateInput);
  if (!parsed) return 'Sin fecha';
  return parsed.toLocaleDateString('es-PE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function resolveMovementDelta(movement: InventoryMovement): number {
  if (
    typeof movement.quantityBefore === 'number' &&
    typeof movement.quantityAfter === 'number' &&
    Number.isFinite(movement.quantityBefore) &&
    Number.isFinite(movement.quantityAfter)
  ) {
    return movement.quantityAfter - movement.quantityBefore;
  }
  return movement.quantity || 0;
}

export function resolveMovementUnitCost(movement: InventoryMovement): number {
  const raw = movement.unitCost ?? movement.cost ?? 0;
  return Number.isFinite(raw) && raw > 0 ? round2(raw) : 0;
}

export function resolveMovementTotalCost(movement: InventoryMovement): number {
  if (typeof movement.totalCost === 'number' && Number.isFinite(movement.totalCost) && movement.totalCost > 0) {
    return round2(movement.totalCost);
  }
  const unit = resolveMovementUnitCost(movement);
  return unit > 0 ? round2(unit * Math.abs(resolveMovementDelta(movement))) : 0;
}

/**
 * Computes real-time operational & financial KPIs for the current movements slice.
 */
export function computeMovementsSummary(
  movements: readonly InventoryMovement[],
  now: Date = new Date()
): MovementSummary {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let entradasCount = 0;
  let todayEntradas = 0;
  let ajustesCount = 0;
  let todayAjustes = 0;
  let unitsReceived = 0;
  let totalInvestment = 0;
  let netAdjustmentUnits = 0;

  for (const m of movements) {
    const d = parseMovementDate(m.createdAt || m.date);
    const isToday = !!d && d >= startOfToday;

    const delta = resolveMovementDelta(m);
    if (m.type === 'entrada') {
      entradasCount++;
      if (isToday) todayEntradas++;
      unitsReceived += Math.max(0, delta);
      totalInvestment += resolveMovementTotalCost(m);
    } else if (m.type === 'ajuste') {
      ajustesCount++;
      if (isToday) todayAjustes++;
      netAdjustmentUnits += delta;
    }
  }

  return {
    totalCount: movements.length,
    entradasCount,
    todayEntradas,
    ajustesCount,
    todayAjustes,
    unitsReceived,
    totalInvestment: round2(totalInvestment),
    netAdjustmentUnits,
  };
}

/**
 * Filters movements across product name, movement number, reason, supplier, invoice, user, and variant.
 */
export function filterMovements(
  movements: readonly InventoryMovement[],
  rawQuery: string
): InventoryMovement[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [...movements];

  return movements.filter(
    (m) =>
      (m.productName || '').toLowerCase().includes(query) ||
      (m.movementNumber || '').toLowerCase().includes(query) ||
      (m.reason || '').toLowerCase().includes(query) ||
      (m.supplier || '').toLowerCase().includes(query) ||
      (m.invoice || '').toLowerCase().includes(query) ||
      (m.createdBy || '').toLowerCase().includes(query) ||
      (m.size || '').toLowerCase().includes(query) ||
      (m.color || '').toLowerCase().includes(query)
  );
}

/**
 * Computes exact per-variant (or product-level) stock deltas for Entrada (purchase) vs Ajuste (physical count).
 * Prevents negative physical counts and guarantees netDelta accurately reflects negative adjustments.
 */
export function computeMovementOperationPlan(
  product: Product,
  movementType: MovementFormType,
  variantInputs: Readonly<Record<string, number | null | undefined>>,
  singleQuantity: number | null
): MovementOperationPlan {
  const variants = product.variants ?? [];

  if (variants.length > 0) {
    const lines: MovementOperationLine[] = [];
    const updatedVariants: ProductVariant[] = [];

    for (const variant of variants) {
      const raw = variantInputs[variant.id];
      if (raw === undefined || raw === null || !Number.isFinite(raw)) {
        updatedVariants.push({ ...variant });
        continue;
      }

      const safeInput = Math.floor(raw);
      if (safeInput < 0) {
        return {
          lines: [],
          netDelta: 0,
          absoluteUnits: 0,
          updatedTotalStock: product.stock,
          error: `La cantidad para ${variant.size} ${variant.color} no puede ser negativa.`,
        };
      }

      if (movementType === 'entrada') {
        if (safeInput === 0) {
          updatedVariants.push({ ...variant });
          continue;
        }
        const nextStock = variant.stock + safeInput;
        lines.push({
          productId: product.id,
          productName: product.name,
          variantId: variant.id,
          size: variant.size,
          color: variant.color,
          currentStock: variant.stock,
          nextStock,
          delta: safeInput,
        });
        updatedVariants.push({ ...variant, stock: nextStock });
      } else {
        const delta = safeInput - variant.stock;
        if (delta === 0) {
          updatedVariants.push({ ...variant });
          continue;
        }
        lines.push({
          productId: product.id,
          productName: product.name,
          variantId: variant.id,
          size: variant.size,
          color: variant.color,
          currentStock: variant.stock,
          nextStock: safeInput,
          delta,
        });
        updatedVariants.push({ ...variant, stock: safeInput });
      }
    }

    const netDelta = lines.reduce((sum, l) => sum + l.delta, 0);
    const absoluteUnits = lines.reduce((sum, l) => sum + Math.abs(l.delta), 0);
    const updatedTotalStock = updatedVariants.reduce((sum, v) => sum + v.stock, 0);

    return {
      lines,
      netDelta,
      absoluteUnits,
      updatedVariants,
      updatedTotalStock,
      error:
        lines.length === 0
          ? movementType === 'entrada'
            ? 'Ingresa una cantidad mayor a 0 en al menos una variante.'
            : 'Modifica el stock físico de al menos una variante para registrar un ajuste.'
          : undefined,
    };
  }

  // Product without variants
  if (singleQuantity === null || !Number.isFinite(singleQuantity)) {
    return {
      lines: [],
      netDelta: 0,
      absoluteUnits: 0,
      updatedTotalStock: product.stock,
      error: 'Ingresa una cantidad válida.',
    };
  }

  const safeQty = Math.floor(singleQuantity);
  if (movementType === 'entrada') {
    if (safeQty <= 0) {
      return {
        lines: [],
        netDelta: 0,
        absoluteUnits: 0,
        updatedTotalStock: product.stock,
        error: 'La cantidad recibida debe ser mayor a 0.',
      };
    }
    return {
      lines: [
        {
          productId: product.id,
          productName: product.name,
          currentStock: product.stock,
          nextStock: product.stock + safeQty,
          delta: safeQty,
        },
      ],
      netDelta: safeQty,
      absoluteUnits: safeQty,
      updatedTotalStock: product.stock + safeQty,
    };
  }

  if (safeQty < 0) {
    return {
      lines: [],
      netDelta: 0,
      absoluteUnits: 0,
      updatedTotalStock: product.stock,
      error: 'El stock físico no puede ser negativo.',
    };
  }

  const delta = safeQty - product.stock;
  if (delta === 0) {
    return {
      lines: [],
      netDelta: 0,
      absoluteUnits: 0,
      updatedTotalStock: product.stock,
      error: 'El nuevo stock físico es igual al actual.',
    };
  }

  return {
    lines: [
      {
        productId: product.id,
        productName: product.name,
        currentStock: product.stock,
        nextStock: safeQty,
        delta,
      },
    ],
    netDelta: delta,
    absoluteUnits: Math.abs(delta),
    updatedTotalStock: safeQty,
  };
}

/**
 * Builds accounting-ready Excel/CSV/PDF export datasets for Inventory Movements / Purchases.
 */
export function buildMovementsExportSections(
  movements: readonly InventoryMovement[]
): Record<string, Record<string, unknown>[]> {
  const summary = computeMovementsSummary(movements);

  const resumen = [
    { Métrica: 'Total Movimientos', Valor: summary.totalCount },
    { Métrica: 'Entradas / Compras', Valor: summary.entradasCount },
    { Métrica: 'Unidades Ingresadas', Valor: summary.unitsReceived },
    { Métrica: 'Inversión Total Compras (S/)', Valor: summary.totalInvestment },
    { Métrica: 'Ajustes de Inventario', Valor: summary.ajustesCount },
    { Métrica: 'Ajuste Neto (Uds.)', Valor: summary.netAdjustmentUnits },
  ];

  const kardex = movements.map((m) => {
    const unitCost = resolveMovementUnitCost(m);
    const totalCost = resolveMovementTotalCost(m);
    const delta = resolveMovementDelta(m);
    return {
      'Nº Movimiento': m.movementNumber || '-',
      Tipo: m.type === 'entrada' ? 'Entrada' : m.type === 'ajuste' ? 'Ajuste' : m.type,
      Fecha: formatMovementDate(m.createdAt || m.date),
      Producto: m.productName,
      Talla: m.size || '-',
      Color: m.color || '-',
      'Stock Antes': m.quantityBefore ?? '-',
      'Stock Después': m.quantityAfter ?? '-',
      Variación: delta,
      'Costo Unit. (S/)': unitCost,
      'Inversión Total (S/)': totalCost,
      Motivo: m.reason || '-',
      Proveedor: m.supplier || '-',
      'Factura / Doc.': m.invoice || '-',
      Usuario: m.createdBy || '-',
    };
  });

  return {
    'Resumen Ejecutivo': resumen,
    'Kardex Compras': kardex,
  };
}
