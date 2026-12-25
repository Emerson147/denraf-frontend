import { Product, ProductVariant } from '../../../core/models';
import { calculateMarginPercent } from '../../../core/domain/money.rules';

export interface ProductFormDraft {
  name: string;
  costPrice: number;
  salePrice: number;
  variants: readonly ProductVariant[];
}

export type ProductStockStatus = 'all' | 'healthy' | 'low' | 'out';
export type ProductSortField = 'name' | 'stock' | 'price' | 'margin' | 'value';
export type ProductSortDirection = 'asc' | 'desc';

export interface InventorySummary {
  readonly totalSkus: number;
  readonly totalVariants: number;
  readonly totalUnits: number;
  readonly healthyCount: number;
  readonly lowCount: number;
  readonly outCount: number;
  readonly costValue: number;
  readonly retailValue: number;
  readonly projectedProfit: number;
  readonly averageMarginPercent: number;
}

export interface StockStatusCounts {
  readonly all: number;
  readonly healthy: number;
  readonly low: number;
  readonly out: number;
}

export const PRODUCT_CATEGORIES = [
  'General',
  'Casacas',
  'Pantalones',
  'Polos',
  'Jeans',
  'Accesorios',
  'Calzado',
] as const;

export const AVAILABLE_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'] as const;

export const AVAILABLE_COLORS = [
  'Negro',
  'Blanco',
  'Gris',
  'Azul',
  'Rojo',
  'Verde',
  'Amarillo',
  'Beige',
  'Rosa',
] as const;

const GARMENT_COLOR_SWATCHES: Record<string, string> = {
  negro: '#18181b',
  blanco: '#fafafa',
  azul: '#2563eb',
  'azul marino': '#1e3a8a',
  celeste: '#38bdf8',
  rojo: '#dc2626',
  vino: '#7f1d1d',
  amarillo: '#eab308',
  mostaza: '#ca8a04',
  verde: '#16a34a',
  oliva: '#4d7c0f',
  gris: '#71717a',
  plomo: '#52525b',
  beige: '#d6c7a9',
  crema: '#f5f0e1',
  cafe: '#78350f',
  café: '#78350f',
  marrón: '#78350f',
  rosa: '#f472b6',
  morado: '#7c3aed',
  naranja: '#f97316',
};

const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

export function resolveColorSwatch(colorName?: string): string {
  const key = (colorName || '').trim().toLowerCase();
  return GARMENT_COLOR_SWATCHES[key] ?? 'var(--md-sys-color-primary)';
}

/**
 * Computes effective product stock: sum of variant stocks when variants exist, else base stock.
 */
export function calculateProductStock(input: {
  stock?: number;
  variants?: readonly { stock?: number }[];
}): number {
  if (input.variants && input.variants.length > 0) {
    return input.variants.reduce((sum, v) => sum + (v.stock || 0), 0);
  }
  return input.stock || 0;
}

/**
 * Classifies a product into healthy, low, or out-of-stock using its configured minStock threshold.
 */
export function resolveProductStockStatus(
  product: Pick<Product, 'stock' | 'minStock'>
): Exclude<ProductStockStatus, 'all'> {
  if ((product.stock || 0) <= 0) return 'out';
  if (product.stock <= (product.minStock || 5)) return 'low';
  return 'healthy';
}

export function getProductMarginPercent(product: Pick<Product, 'price' | 'cost'>): number {
  return calculateMarginPercent(product.price || 0, product.cost || 0);
}

/**
 * Computes real-time financial and operational KPIs across an inventory slice.
 */
export function computeInventorySummary(products: readonly Product[]): InventorySummary {
  let totalVariants = 0;
  let totalUnits = 0;
  let healthyCount = 0;
  let lowCount = 0;
  let outCount = 0;
  let costValue = 0;
  let retailValue = 0;
  let marginSum = 0;

  for (const p of products) {
    const stock = p.stock || 0;
    const cost = p.cost || 0;
    const price = p.price || 0;

    totalVariants += p.variants?.length || 1;
    totalUnits += stock;
    costValue += stock * cost;
    retailValue += stock * price;
    marginSum += calculateMarginPercent(price, cost);

    const status = resolveProductStockStatus(p);
    if (status === 'out') outCount++;
    else if (status === 'low') lowCount++;
    else healthyCount++;
  }

  const totalSkus = products.length;
  return {
    totalSkus,
    totalVariants,
    totalUnits,
    healthyCount,
    lowCount,
    outCount,
    costValue: round2(costValue),
    retailValue: round2(retailValue),
    projectedProfit: round2(retailValue - costValue),
    averageMarginPercent: totalSkus > 0 ? round2(marginSum / totalSkus) : 0,
  };
}

export function computeStockStatusCounts(products: readonly Product[]): StockStatusCounts {
  let healthy = 0;
  let low = 0;
  let out = 0;
  for (const p of products) {
    const status = resolveProductStockStatus(p);
    if (status === 'out') out++;
    else if (status === 'low') low++;
    else healthy++;
  }
  return { all: products.length, healthy, low, out };
}

/**
 * Validates required product invariants before persisting.
 */
export function isProductFormValid(draft: ProductFormDraft): boolean {
  return (
    draft.name.trim().length > 0 &&
    draft.costPrice > 0 &&
    draft.salePrice > 0 &&
    draft.salePrice > draft.costPrice &&
    draft.variants.length > 0 &&
    draft.variants.every((v) => v.stock >= 0)
  );
}

/**
 * Extracts unique sizes and colors from a variant matrix.
 */
export function extractUniqueSizesAndColors(variants: readonly ProductVariant[]): {
  sizes: string[];
  colors: string[];
} {
  return {
    sizes: Array.from(new Set(variants.map((v) => v.size))),
    colors: Array.from(new Set(variants.map((v) => v.color))),
  };
}

/**
 * Filters products by category, optional gender keyword, free-text query (name/category/brand/barcode),
 * and stock health status.
 */
export function filterProducts(
  products: readonly Product[],
  category: string | null,
  gender: string | null,
  rawQuery: string,
  stockStatus: ProductStockStatus = 'all'
): Product[] {
  let result = products;

  if (category) {
    result = result.filter((p) => p.category === category);
  }

  if (gender) {
    const g = gender.toLowerCase();
    result = result.filter(
      (p) => p.name.toLowerCase().includes(g) || p.category.toLowerCase().includes(g)
    );
  }

  if (stockStatus !== 'all') {
    result = result.filter((p) => resolveProductStockStatus(p) === stockStatus);
  }

  const query = rawQuery.toLowerCase().trim();
  if (query) {
    result = result.filter(
      (p) =>
        p.name.toLowerCase().includes(query) ||
        p.category.toLowerCase().includes(query) ||
        (p.brand || '').toLowerCase().includes(query) ||
        (p.barcode || '').toLowerCase().includes(query)
    );
  }

  return [...result];
}

/**
 * Sorts inventory items deterministically before pagination.
 */
export function sortProducts(
  products: readonly Product[],
  field: ProductSortField,
  direction: ProductSortDirection
): Product[] {
  const factor = direction === 'asc' ? 1 : -1;
  return [...products].sort((a, b) => {
    let cmp = 0;
    switch (field) {
      case 'stock':
        cmp = (a.stock || 0) - (b.stock || 0);
        break;
      case 'price':
        cmp = (a.price || 0) - (b.price || 0);
        break;
      case 'margin':
        cmp = getProductMarginPercent(a) - getProductMarginPercent(b);
        break;
      case 'value':
        cmp = (a.stock || 0) * (a.cost || 0) - (b.stock || 0) * (b.cost || 0);
        break;
      case 'name':
      default:
        cmp = a.name.localeCompare(b.name, 'es');
        break;
    }
    return cmp * factor;
  });
}

/**
 * Builds Excel/CSV accounting-ready multi-section inventory export datasets with real numeric cells.
 */
export function buildInventoryExportSections(
  products: readonly Product[]
): Record<string, Record<string, unknown>[]> {
  const summary = computeInventorySummary(products);

  const resumen = [
    { Métrica: 'SKUs Activos', Valor: summary.totalSkus },
    { Métrica: 'Total Variantes', Valor: summary.totalVariants },
    { Métrica: 'Unidades en Stock', Valor: summary.totalUnits },
    { Métrica: 'SKUs Saludables', Valor: summary.healthyCount },
    { Métrica: 'SKUs Stock Bajo', Valor: summary.lowCount },
    { Métrica: 'SKUs Agotados', Valor: summary.outCount },
    { Métrica: 'Capital Invertido Costo (S/)', Valor: summary.costValue },
    { Métrica: 'Valor Venta Potencial (S/)', Valor: summary.retailValue },
    { Métrica: 'Ganancia Proyectada (S/)', Valor: summary.projectedProfit },
    { Métrica: 'Margen Promedio (%)', Valor: `${summary.averageMarginPercent.toFixed(1)}%` },
  ];

  const catalogo = products.map((p) => {
    const status = resolveProductStockStatus(p);
    return {
      Producto: p.name,
      Categoría: p.category,
      Marca: p.brand || 'DENRAF',
      'Código / SKU': p.barcode || '-',
      Stock: p.stock,
      'Stock Mín.': p.minStock || 5,
      Estado: status === 'out' ? 'Agotado' : status === 'low' ? 'Stock Bajo' : 'Saludable',
      'Costo (S/)': round2(p.cost),
      'Precio Venta (S/)': round2(p.price),
      'Margen (%)': `${getProductMarginPercent(p).toFixed(1)}%`,
      'Valor Costo (S/)': round2(p.stock * p.cost),
      'Valor Venta (S/)': round2(p.stock * p.price),
    };
  });

  const matrizVariantes: Record<string, unknown>[] = [];
  for (const p of products) {
    for (const v of p.variants || []) {
      matrizVariantes.push({
        Producto: p.name,
        Categoría: p.category,
        Talla: v.size,
        Color: v.color,
        Stock: v.stock,
        'Costo Unit. (S/)': round2(p.cost),
        'Precio Unit. (S/)': round2(p.price),
        'Valor Costo (S/)': round2(v.stock * p.cost),
      });
    }
  }

  return {
    'Resumen Ejecutivo': resumen,
    'Catálogo Productos': catalogo,
    'Matriz Variantes': matrizVariantes,
  };
}

/**
 * 1-indexed pagination slice for inventory tables/grids.
 */
export function paginateProducts(
  products: readonly Product[],
  page: number,
  pageSize: number
): { items: Product[]; totalPages: number } {
  const size = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(products.length / size));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * size;
  return {
    items: products.slice(start, start + size),
    totalPages,
  };
}

export function getCategoryIcon(category: string): string {
  const icons: Record<string, string> = {
    General: 'inventory_2',
    Casacas: 'checkroom',
    Pantalones: 'straighten',
    Polos: 'dry_cleaning',
    Jeans: 'style',
    Accesorios: 'diamond',
    Calzado: 'steps',
  };
  return icons[category] || 'category';
}
