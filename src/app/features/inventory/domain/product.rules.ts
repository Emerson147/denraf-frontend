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

export interface SizeVariantGroup {
  readonly size: string;
  readonly totalStock: number;
  readonly variants: readonly ProductVariant[];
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

export type SizePresetId = 'letters' | 'pants' | 'kids' | 'bra' | 'unit';

export interface SizePreset {
  readonly id: SizePresetId;
  readonly label: string;
  readonly sizes: readonly string[];
  readonly defaultSelected: readonly string[];
}

export const SIZE_PRESETS: readonly SizePreset[] = [
  {
    id: 'letters',
    label: 'Letras',
    sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
    defaultSelected: ['S', 'M', 'L'],
  },
  {
    id: 'pants',
    label: 'Pantalón',
    sizes: ['26', '28', '30', '32', '34', '36', '38'],
    defaultSelected: ['28', '30', '32'],
  },
  {
    id: 'kids',
    label: 'Niños',
    sizes: ['2', '4', '6', '8', '10', '12', '14', '16'],
    defaultSelected: ['4', '6', '8'],
  },
  {
    id: 'bra',
    label: 'Brasier',
    sizes: ['32B', '34B', '36B', '38B', '34C', '36C'],
    defaultSelected: ['34B', '36B'],
  },
  {
    id: 'unit',
    label: 'Única / Pack',
    sizes: ['Única', 'Pack x3', 'Pack x6', 'Docena'],
    defaultSelected: ['Única'],
  },
] as const;

export function inferSizePresetForCategory(category?: string | null): SizePresetId {
  const key = (category || '').trim().toLowerCase();
  if (/jean|pantal|short|bermuda|falda/.test(key)) return 'pants';
  if (/niñ|nino|infantil|beb/.test(key)) return 'kids';
  if (/brasier|sosten|lencer|ropa interior|interior/.test(key)) return 'bra';
  if (/accesorio|gorra|jockey|yoque|media|calcet|cartera|mochila|pack/.test(key)) return 'unit';
  return 'letters';
}

export function detectSizePresetFromSizes(sizes: readonly string[]): SizePresetId {
  if (!sizes || sizes.length === 0) return 'letters';
  const normalized = sizes.map((s) => s.trim());
  for (const preset of SIZE_PRESETS) {
    if (normalized.some((s) => preset.sizes.includes(s))) {
      return preset.id;
    }
  }
  return 'letters';
}

export function compareGarmentSizes(a: string, b: string): number {
  const order = new Map<string, number>(AVAILABLE_SIZES.map((s, idx) => [s, idx]));
  const rankA = order.get(a) ?? 99;
  const rankB = order.get(b) ?? 99;
  if (rankA !== rankB) return rankA - rankB;
  return a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
}

export const AVAILABLE_COLORS = [
  'Negro',
  'Blanco',
  'Crudo',
  'Beige',
  'Camel',
  'Madera',
  'Chocolate',
  'Musgo',
  'Old Green',
  'Oliva',
  'Salvia',
  'Grafito',
  'Acero',
  'Sky',
  'Denim',
  'Marino',
  'Vino',
  'Terracota',
  'Palo Rosa',
  'Mostaza',
] as const;

const GARMENT_COLOR_SWATCHES: Record<string, string> = {
  negro: '#18181b',
  carbon: '#27272a',
  carbón: '#27272a',
  grafito: '#3f3f46',
  plomo: '#52525b',
  gris: '#71717a',
  acero: '#64748b',
  plata: '#a1a1aa',
  perla: '#e4e4e7',
  blanco: '#fafafa',
  hueso: '#f5f2eb',
  crudo: '#f0eadc',
  crema: '#f5ecd7',
  marfil: '#f6f0de',
  arena: '#d9c7a8',
  beige: '#d6c7a9',
  taupe: '#9e8f80',
  khaki: '#b8a98a',
  caqui: '#b8a98a',
  camel: '#c19a6b',
  caramelo: '#b57b45',
  madera: '#9c6644',
  cedro: '#8b5a3c',
  canela: '#a6633c',
  cobre: '#b86b43',
  bronce: '#8c6239',
  cafe: '#6f4528',
  café: '#6f4528',
  marron: '#78350f',
  marrón: '#78350f',
  chocolate: '#4e2e1d',
  sky: '#7dd3fc',
  celeste: '#38bdf8',
  cielo: '#7dd3fc',
  bebe: '#93c5fd',
  bebé: '#93c5fd',
  denim: '#3b6ea5',
  azul: '#2563eb',
  electrico: '#1d4ed8',
  eléctrico: '#1d4ed8',
  marino: '#1e3a8a',
  'azul marino': '#1e3a8a',
  navy: '#1e3a8a',
  petroleo: '#0f4c5c',
  petróleo: '#0f4c5c',
  turquesa: '#14b8a6',
  aqua: '#2dd4bf',
  menta: '#6ee7b7',
  salvia: '#8fa893',
  jade: '#10b981',
  verde: '#16a34a',
  esmeralda: '#059669',
  botella: '#14532d',
  oliva: '#556b2f',
  militar: '#4b5320',
  musgo: '#4d7c0f',
  amarillo: '#eab308',
  mostaza: '#ca8a04',
  dorado: '#d4af37',
  naranja: '#f97316',
  durazno: '#fb923c',
  coral: '#fb7185',
  terracota: '#c2593f',
  oxido: '#a8432a',
  óxido: '#a8432a',
  rojo: '#dc2626',
  carmesi: '#be123c',
  carmesí: '#be123c',
  vino: '#722f37',
  burdeos: '#6b1d2f',
  guinda: '#7f1d1d',
  'palo rosa': '#d49a9a',
  rosa: '#f472b6',
  rosado: '#f472b6',
  fucsia: '#db2777',
  magenta: '#c026d3',
  lila: '#c084fc',
  lavanda: '#a78bfa',
  // English & boutique pants/garment shades
  black: '#18181b',
  charcoal: '#2e3136',
  ash: '#8d9298',
  slate: '#53606e',
  marengo: '#43464b',
  humo: '#6f7378',
  smoke: '#6f7378',
  pizarra: '#4a5568',
  niebla: '#cbd5e1',
  grey: '#71717a',
  gray: '#71717a',
  'dark grey': '#3f3f46',
  'dark gray': '#3f3f46',
  'light grey': '#b4b8be',
  'light gray': '#b4b8be',
  white: '#fafafa',
  'off white': '#f4f1ea',
  ivory: '#f6f0de',
  ecru: '#eae2d0',
  cream: '#f5ecd7',
  oat: '#dfd6c5',
  oatmeal: '#d8ceb9',
  stone: '#b8b2a6',
  sand: '#d4c3a3',
  kaki: '#b8a98a',
  tan: '#c29b6f',
  habano: '#9c7853',
  tostado: '#8c6239',
  avellana: '#9e7552',
  nuez: '#7f5a3c',
  moca: '#6b4c3b',
  mocha: '#6b4c3b',
  coffee: '#5c3d2e',
  espresso: '#3e2723',
  cocoa: '#5a3a29',
  brown: '#6f4528',
  vison: '#a39182',
  visón: '#a39182',
  'old green': '#4f6246',
  'army green': '#4b5320',
  'forest green': '#264d36',
  'dark green': '#1f402d',
  'olive green': '#556b2f',
  'sage green': '#8fa893',
  'moss green': '#4d6b38',
  'verde musgo': '#4d6b38',
  'verde seco': '#5c6b4f',
  'verde militar': '#4b5320',
  'verde oliva': '#556b2f',
  'verde olivo': '#556b2f',
  'verde botella': '#14532d',
  'verde agua': '#78b8a8',
  'verde pino': '#1e4d3b',
  green: '#2f7d4a',
  olive: '#556b2f',
  olivo: '#556b2f',
  moss: '#4d6b38',
  sage: '#8fa893',
  forest: '#264d36',
  pistacho: '#93c572',
  pistachio: '#93c572',
  mint: '#6ee7b7',
  teal: '#0f766e',
  blue: '#2563eb',
  'light blue': '#7db9e8',
  'ice blue': '#bfdbfe',
  'dark blue': '#1e3a5f',
  'azul acero': '#4a6b8a',
  'celeste hielo': '#c5e2f5',
  hielo: '#dbeafe',
  raw: '#2b3e5a',
  indigo: '#312e81',
  índigo: '#312e81',
  cobalt: '#1d4ed8',
  rust: '#a8432a',
  clay: '#b86b52',
  burgundy: '#6b1d2f',
  maroon: '#6d1f2a',
  wine: '#722f37',
  red: '#dc2626',
  pink: '#f472b6',
  rose: '#d98c97',
  'dusty pink': '#d49a9a',
  blush: '#e8b4b8',
  yellow: '#eab308',
  mustard: '#ca8a04',
  orange: '#f97316',
  purple: '#7c3aed',
  lavender: '#a78bfa',
  lilac: '#c084fc',
  morado: '#7c3aed',
  uva: '#581c87',
};

const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

function stripDiacritics(raw: string): string {
  return raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Resolves a garment color name to an accurate textile swatch.
 * Supports exact matches, partial fashion names (e.g. "Azul Sky", "Madera Oscuro"),
 * and a deterministic muted HSL fallback so custom provider colors stay visually distinct.
 */
export function resolveColorSwatch(colorName?: string): string {
  const key = (colorName || '').trim().toLowerCase();
  if (!key) return 'var(--md-sys-color-primary)';

  const exact = GARMENT_COLOR_SWATCHES[key];
  if (exact) return exact;

  const normalized = stripDiacritics(key);
  const normalizedExact = GARMENT_COLOR_SWATCHES[normalized];
  if (normalizedExact) return normalizedExact;

  // Match multi-word fashion phrases inside longer names (e.g. "Cargo Old Green", "Jean Verde Musgo")
  const tokens = normalized.split(/[\s/-]+/).filter((t) => t.length >= 2);
  for (let len = Math.min(3, tokens.length); len >= 2; len--) {
    for (let i = tokens.length - len; i >= 0; i--) {
      const phrase = tokens.slice(i, i + len).join(' ');
      const match = GARMENT_COLOR_SWATCHES[phrase];
      if (match) return match;
    }
  }

  for (let i = tokens.length - 1; i >= 0; i--) {
    if (tokens[i].length < 3) continue;
    const match = GARMENT_COLOR_SWATCHES[tokens[i]];
    if (match) return match;
  }

  // Deterministic garment-friendly muted HSL fallback for novel provider shades
  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0;
  }
  const hue = hash % 360;
  return `hsl(${hue} 42% 52%)`;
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

export function hasValidProductImage(image?: string | null): boolean {
  const url = (image || '').trim();
  return url.length > 0 && !url.includes('placeholder-product');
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
  let marginCount = 0;

  for (const p of products) {
    const stock = p.stock || 0;
    const cost = p.cost || 0;
    const price = p.price || 0;

    totalVariants += p.variants?.length || 1;
    totalUnits += stock;
    costValue += stock * cost;
    retailValue += stock * price;
    if (cost > 0 && price > 0) {
      marginSum += calculateMarginPercent(price, cost);
      marginCount++;
    }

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
    averageMarginPercent: marginCount > 0 ? round2(marginSum / marginCount) : 0,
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
 * Prunes phantom 0-stock matrix combinations generated when buying assorted color/size packs.
 * Preserves all variants with stock > 0 plus any previously persisted variant IDs (so sold-out
 * variants remain intact for returns/restocking). If every variant is new and 0-stock (catalog
 * draft), keeps the matrix intact to satisfy the non-empty variant invariant.
 */
export function pruneEmptyMatrixVariants(
  variants: readonly ProductVariant[],
  persistedIds: ReadonlySet<string> = new Set()
): ProductVariant[] {
  const active = variants.filter((v) => v.stock > 0 || persistedIds.has(v.id));
  return active.length > 0 ? active : [...variants];
}

/**
 * Groups product variants by size in canonical garment order (XS -> XXL) with per-size subtotals.
 */
export function groupVariantsBySize(variants?: readonly ProductVariant[]): SizeVariantGroup[] {
  if (!variants || variants.length === 0) return [];
  const buckets = new Map<string, ProductVariant[]>();

  for (const variant of variants) {
    const key = (variant.size || 'Única').trim();
    const list = buckets.get(key) ?? [];
    list.push(variant);
    buckets.set(key, list);
  }

  return Array.from(buckets.entries())
    .sort(([a], [b]) => compareGarmentSizes(a, b))
    .map(([size, items]) => {
      const sortedItems = [...items].sort((a, b) => a.color.localeCompare(b.color, 'es'));
      const totalStock = sortedItems.reduce((sum, v) => sum + (v.stock || 0), 0);
      return { size, totalStock, variants: sortedItems };
    });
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
    Poleras: 'apparel',
    Jeans: 'style',
    Accesorios: 'diamond',
    Calzado: 'steps',
  };
  return icons[category] || 'category';
}
