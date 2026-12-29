import { Product } from '../../../core/models';
import { calculateMarginPercent } from '../../../core/domain/money.rules';
import {
  LiquidacionItem,
  LiquidacionResumen,
} from '../../../core/services/backend-liquidacion.service';
import { ProductAnalysis, StockAlert } from '../../../core/services/inventory.service';

export type FairRotationSegment = 'all' | 'high' | 'variety' | 'frozen';
export type AbcClassFilter = 'ALL' | 'A' | 'B' | 'C';
export type LiquidationTierPercent = 20 | 30 | 40;

export interface InventoryAbcItem {
  readonly productId: string;
  readonly name: string;
  readonly category: string;
  readonly image: string;
  readonly stock: number;
  readonly sold30d: number;
  readonly revenue30d: number;
  readonly revenueSharePercent: number;
  readonly costCapital: number;
  readonly retailPotential: number;
  readonly marginPercent: number;
  readonly missingCost: boolean;
  readonly daysUntilStockout: number;
  readonly abcClass: 'A' | 'B' | 'C';
}

export interface CapitalHealthView {
  readonly totalInvested: number;
  readonly activeCapital: number;
  readonly slowCapital: number;
  readonly frozenCapital: number;
  readonly activePercent: number;
  readonly slowPercent: number;
  readonly frozenPercent: number;
  readonly targetLiberation: number;
  readonly activeCount: number;
  readonly slowCount: number;
  readonly frozenCount: number;
  readonly isLocalFallback: boolean;
}

export interface LiquidationTierOption {
  readonly discountPercent: LiquidationTierPercent;
  readonly label: string;
  readonly price: number;
  readonly unitProfit: number;
}

export interface LiquidationPlanItem {
  readonly productId: string;
  readonly name: string;
  readonly category: string;
  readonly stock: number;
  readonly costPrice: number;
  readonly missingCost: boolean;
  readonly currentPrice: number;
  readonly fairsWithoutSale: number;
  readonly daysWithoutSale: number;
  readonly frozenCapital: number;
  readonly recoveryPotential: number;
  readonly week1: LiquidationTierOption;
  readonly week2: LiquidationTierOption;
  readonly week3: LiquidationTierOption;
}

export interface FairRotationItem {
  readonly productId: string;
  readonly name: string;
  readonly category: string;
  readonly stock: number;
  readonly rotationPerFair: number;
  readonly fairsWithoutSale: number;
  readonly segment: Exclude<FairRotationSegment, 'all'>;
  readonly shouldReorder: boolean;
}

export interface FairSegmentCounts {
  readonly all: number;
  readonly high: number;
  readonly variety: number;
  readonly frozen: number;
}

const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Computes normalized capital health percentages from backend liquidation summary,
 * gracefully falling back to local catalog cost valuation when the endpoint is loading or empty.
 */
export function computeCapitalHealth(
  resumen: LiquidacionResumen | null | undefined,
  products: readonly Product[]
): CapitalHealthView {
  const activeProducts = products.filter((p) => p.status !== 'archived');
  const stockedProducts = activeProducts.filter((p) => (p.stock || 0) > 0);
  const localTotal = round2(
    stockedProducts.reduce((sum, p) => sum + (p.stock || 0) * (p.cost || 0), 0)
  );

  const hasBackendData = !!resumen && resumen.totalCapital > 0;
  if (!hasBackendData) {
    return {
      totalInvested: localTotal,
      activeCapital: localTotal,
      slowCapital: 0,
      frozenCapital: 0,
      activePercent: localTotal > 0 ? 100 : 0,
      slowPercent: 0,
      frozenPercent: 0,
      targetLiberation: 0,
      activeCount: stockedProducts.length,
      slowCount: 0,
      frozenCount: 0,
      isLocalFallback: localTotal > 0,
    };
  }

  const total = Math.max(0, resumen.totalCapital);
  const active = Math.max(0, resumen.capitalActivo);
  const slow = Math.max(0, resumen.capitalLento);
  const frozen = Math.max(0, resumen.capitalCongelado);

  const activePercent = total > 0 ? round2((active / total) * 100) : 0;
  const slowPercent = total > 0 ? round2((slow / total) * 100) : 0;
  const frozenPercent = total > 0 ? round2((frozen / total) * 100) : 0;

  return {
    totalInvested: round2(total),
    activeCapital: round2(active),
    slowCapital: round2(slow),
    frozenCapital: round2(frozen),
    activePercent,
    slowPercent,
    frozenPercent,
    targetLiberation: round2(resumen.metaLiberacion || 0),
    activeCount: resumen.productosActivos || 0,
    slowCount: resumen.productosLentos || 0,
    frozenCount: resumen.productosCongelados || 0,
    isLocalFallback: false,
  };
}

/**
 * Maps backend frozen items (>8 fairs without sale) into actionable 3-tier liquidation plans
 * ordered by highest frozen capital at risk first.
 */
export function buildLiquidationPlanItems(
  items: readonly LiquidacionItem[]
): LiquidationPlanItem[] {
  return items
    .filter((item) => item.estado === 'CONGELADO' && item.stock > 0)
    .map((item) => {
      const p20 = round2(item.precioConDescuento20 || item.precioActual * 0.8);
      const p30 = round2(item.precioConDescuento30 || item.precioActual * 0.7);
      const p40 = round2(item.precioConDescuento40 || item.precioActual * 0.6);
      const cost = round2(item.costo || 0);

      return {
        productId: item.productoId,
        name: item.nombre,
        category: item.categoria || 'General',
        stock: item.stock,
        costPrice: cost,
        missingCost: cost <= 0,
        currentPrice: round2(item.precioActual),
        fairsWithoutSale: item.feriasSinVender,
        daysWithoutSale: item.diasSinVender,
        frozenCapital: round2(item.capitalCongelado),
        recoveryPotential: round2(item.potencialRecuperacion || p20 * item.stock),
        week1: {
          discountPercent: 20 as const,
          label: 'Sem. 1 (-20%)',
          price: p20,
          unitProfit: round2(p20 - cost),
        },
        week2: {
          discountPercent: 30 as const,
          label: 'Sem. 2 (-30%)',
          price: p30,
          unitProfit: round2(p30 - cost),
        },
        week3: {
          discountPercent: 40 as const,
          label: 'Sem. 3 (-40%)',
          price: p40,
          unitProfit: round2(p40 - cost),
        },
      };
    })
    .sort((a, b) => b.frozenCapital - a.frozenCapital);
}

/**
 * Classifies catalog items into High Rotation (>= 1/fair), Frozen (CONGELADO), or Variety.
 */
export function classifyFairRotation(items: readonly LiquidacionItem[]): FairRotationItem[] {
  return items
    .filter((item) => (item.stock || 0) > 0)
    .map((item) => {
      let segment: Exclude<FairRotationSegment, 'all'>;
      if (item.estado === 'CONGELADO') {
        segment = 'frozen';
      } else if (item.rotacionPorFeria >= 1) {
        segment = 'high';
      } else {
        segment = 'variety';
      }

      return {
        productId: item.productoId,
        name: item.nombre,
        category: item.categoria || 'General',
        stock: item.stock,
        rotationPerFair: round2(item.rotacionPorFeria || 0),
        fairsWithoutSale: item.feriasSinVender || 0,
        segment,
        shouldReorder: segment === 'high' && item.stock < 10,
      };
    })
    .sort((a, b) => b.rotationPerFair - a.rotationPerFair || b.fairsWithoutSale - a.fairsWithoutSale);
}

export function computeFairSegmentCounts(
  items: readonly FairRotationItem[]
): FairSegmentCounts {
  let high = 0;
  let variety = 0;
  let frozen = 0;
  for (const item of items) {
    if (item.segment === 'high') high++;
    else if (item.segment === 'frozen') frozen++;
    else variety++;
  }
  return { all: items.length, high, variety, frozen };
}

/**
 * Computes Pareto ABC classification across active inventory by crossing 30-day valid sales
 * revenue with current stock capital, margin, and coverage days.
 */
export function buildInventoryAbcItems(
  analytics: readonly ProductAnalysis[]
): InventoryAbcItem[] {
  const sorted = [...analytics].sort(
    (a, b) =>
      b.revenue - a.revenue ||
      b.product.stock * b.product.cost - a.product.stock * a.product.cost
  );

  const totalRevenue = sorted.reduce((sum, item) => sum + (item.revenue || 0), 0);
  let cumulativeShare = 0;

  return sorted.map((item) => {
    const revenue30d = round2(item.revenue || 0);
    const share = totalRevenue > 0 ? round2((revenue30d / totalRevenue) * 100) : 0;
    const prevCumulative = cumulativeShare;
    cumulativeShare = round2(cumulativeShare + share);

    let abcClass: 'A' | 'B' | 'C';
    if (revenue30d <= 0) {
      abcClass = 'C';
    } else if (prevCumulative < 80) {
      abcClass = 'A';
    } else if (prevCumulative < 95) {
      abcClass = 'B';
    } else {
      abcClass = 'C';
    }

    const stock = item.product.stock || 0;
    const cost = item.product.cost || 0;
    const price = item.product.price || 0;
    const missingCost = cost <= 0;

    return {
      productId: item.product.id,
      name: item.product.name,
      category: item.product.category || 'General',
      image: item.product.image || '/images/placeholder-product.svg',
      stock,
      sold30d: item.totalSold || 0,
      revenue30d,
      revenueSharePercent: share,
      costCapital: round2(stock * cost),
      retailPotential: round2(stock * price),
      marginPercent: missingCost ? 0 : round2(calculateMarginPercent(price, cost)),
      missingCost,
      daysUntilStockout: item.daysUntilStockout,
      abcClass,
    };
  });
}

/**
 * Builds accounting-ready Excel/CSV/PDF export sections for Inventory Analysis.
 */
export function buildInventoryAnalyticsExportSections(params: {
  capital: CapitalHealthView;
  liquidation: readonly LiquidationPlanItem[];
  rotation: readonly FairRotationItem[];
  abcItems?: readonly InventoryAbcItem[];
  reorders: readonly ProductAnalysis[];
  alerts: readonly StockAlert[];
}): Record<string, Record<string, unknown>[]> {
  const { capital, liquidation, rotation, abcItems = [], reorders, alerts } = params;

  const resumen = [
    { Métrica: 'Capital Inventariado (S/)', Valor: capital.totalInvested },
    { Métrica: 'Capital Activo <4 ferias (S/)', Valor: capital.activeCapital },
    { Métrica: 'Capital Lento 4-8 ferias (S/)', Valor: capital.slowCapital },
    { Métrica: 'Capital Congelado >8 ferias (S/)', Valor: capital.frozenCapital },
    { Métrica: 'Ratio Capital Congelado (%)', Valor: `${capital.frozenPercent.toFixed(1)}%` },
    { Métrica: 'Meta Liberación 60d (S/)', Valor: capital.targetLiberation },
    { Métrica: 'SKUs en Plan Liquidación', Valor: liquidation.length },
    { Métrica: 'Alertas Activas de Stock', Valor: alerts.length },
  ];

  const analisisAbc = abcItems.map((item) => ({
    Clasificación: item.abcClass,
    Producto: item.name,
    Categoría: item.category,
    'Vendidas 30d': item.sold30d,
    'Ingresos 30d (S/)': item.revenue30d,
    'Aporte (%)': `${item.revenueSharePercent.toFixed(1)}%`,
    'Stock Actual': item.stock,
    'Capital Costo (S/)': item.costCapital,
    'Venta Potencial (S/)': item.retailPotential,
    'Margen (%)': item.missingCost ? 'Sin costo' : `${item.marginPercent.toFixed(1)}%`,
  }));

  const planLiquidacion = liquidation.map((item) => ({
    Producto: item.name,
    Categoría: item.category,
    Stock: item.stock,
    'Ferias Sin Venta': item.fairsWithoutSale,
    'Costo (S/)': item.costPrice,
    'Precio Actual (S/)': item.currentPrice,
    'Sem. 1 -20% (S/)': item.week1.price,
    'Sem. 2 -30% (S/)': item.week2.price,
    'Sem. 3 -40% (S/)': item.week3.price,
    'Capital en Riesgo (S/)': item.frozenCapital,
  }));

  const rotacionFeria = rotation.map((item) => ({
    Producto: item.name,
    Categoría: item.category,
    Segmento:
      item.segment === 'high'
        ? 'Alta Rotación'
        : item.segment === 'frozen'
          ? 'Estancado'
          : 'Variedad',
    Stock: item.stock,
    'Rotación / Feria': item.rotationPerFair,
    'Ferias Sin Venta': item.fairsWithoutSale,
    Reabastecer: item.shouldReorder ? 'Sí' : 'No',
  }));

  const reposicion = reorders.map((r) => ({
    Producto: r.product.name,
    Categoría: r.product.category,
    'Stock Actual': r.product.stock,
    'Stock Mín.': r.product.minStock || 5,
    'Rotación / Día': round2(r.rotationRate),
    'Cobertura (Días)': Number.isFinite(r.daysUntilStockout) ? r.daysUntilStockout : 'Sin ventas 30d',
    'Sugerido Comprar': r.reorderQuantity,
    'Inversión Est. (S/)': round2(r.reorderQuantity * r.product.cost),
  }));

  return {
    'Resumen Ejecutivo': resumen,
    'Análisis ABC': analisisAbc,
    'Plan Liquidación': planLiquidacion,
    'Rotación por Feria': rotacionFeria,
    'Sugerido Comprar': reposicion,
  };
}
