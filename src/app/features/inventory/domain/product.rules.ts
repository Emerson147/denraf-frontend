import { Product, ProductVariant } from '../../../core/models';

export interface ProductFormDraft {
  name: string;
  costPrice: number;
  salePrice: number;
  variants: readonly ProductVariant[];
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
  'Rosa',
] as const;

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
 * Filters products by category, optional gender keyword, and free-text query.
 */
export function filterProducts(
  products: readonly Product[],
  category: string | null,
  gender: string | null,
  rawQuery: string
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

  const query = rawQuery.toLowerCase().trim();
  if (query) {
    result = result.filter(
      (p) => p.name.toLowerCase().includes(query) || p.category.toLowerCase().includes(query)
    );
  }

  return [...result];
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
