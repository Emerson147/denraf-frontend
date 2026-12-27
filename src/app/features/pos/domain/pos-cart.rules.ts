import { Product, ProductVariant, Sale } from '../../../core/models';
import { calculateTaxBreakdown, TaxBreakdown } from '../../../core/domain/money.rules';
import { BarcodeMatch, CartItem, PosCartActionResult, SaleType } from './pos-cart.models';

function matchesCartLine(item: CartItem, productId: string, variantId?: string): boolean {
  if (item.product.id !== productId) return false;
  if (!variantId && !item.variant) return true;
  return item.variant?.id === variantId;
}

/**
 * Adds one unit of a product (optionally a specific variant) to the cart, enforcing stock limits.
 */
export function addCartItem(
  cart: readonly CartItem[],
  product: Product,
  variant?: ProductVariant
): PosCartActionResult {
  const availableStock = variant ? variant.stock : product.stock;
  if (availableStock <= 0) {
    return { cart: [...cart], ok: false, reason: 'out_of_stock' };
  }

  const existing = cart.find((item) => matchesCartLine(item, product.id, variant?.id));
  if (existing) {
    if (existing.quantity >= availableStock) {
      return { cart: [...cart], ok: false, reason: 'max_stock_reached' };
    }
    return {
      cart: cart.map((item) =>
        matchesCartLine(item, product.id, variant?.id)
          ? { ...item, quantity: item.quantity + 1 }
          : item
      ),
      ok: true,
      addedNew: false,
    };
  }

  return {
    cart: [...cart, { product, quantity: 1, variant }],
    ok: true,
    addedNew: true,
  };
}

/**
 * Adjusts quantity of a specific cart line while enforcing [1..availableStock].
 */
export function updateCartItemQuantity(
  cart: readonly CartItem[],
  productId: string,
  variantId: string | undefined,
  delta: number
): PosCartActionResult {
  let ok = true;
  let reason: PosCartActionResult['reason'];

  const updated = cart.map((item) => {
    if (!matchesCartLine(item, productId, variantId)) return item;

    const nextQuantity = item.quantity + delta;
    if (nextQuantity <= 0) {
      ok = false;
      reason = 'min_quantity';
      return item;
    }

    const maxStock = item.variant ? item.variant.stock : item.product.stock;
    if (nextQuantity > maxStock) {
      ok = false;
      reason = 'max_stock_reached';
      return item;
    }

    return { ...item, quantity: nextQuantity };
  });

  return { cart: updated, ok, reason };
}

/**
 * Removes a product/variant line from the cart.
 */
export function removeCartItem(
  cart: readonly CartItem[],
  productId: string,
  variantId?: string
): CartItem[] {
  return cart.filter((item) => !matchesCartLine(item, productId, variantId));
}

/**
 * Computes IGV-inclusive totals from cart lines and configured tax rate.
 */
export function calculateCartTotals(cart: readonly CartItem[], taxRate: number): TaxBreakdown {
  const total = cart.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
  return calculateTaxBreakdown(total, taxRate);
}

/**
 * Auto-detects fair vs store sale type based on local day of week.
 * Thursday (4) -> feria-acobamba, Sunday (0) -> feria-paucara, other days -> tienda.
 */
export function detectSaleTypeByDay(date: Date = new Date()): SaleType {
  const day = date.getDay();
  if (day === 4) return 'feria-acobamba';
  if (day === 0) return 'feria-paucara';
  return 'tienda';
}

/**
 * Maps UI payment labels into canonical backend payment method tokens.
 */
export function resolvePaymentMethodType(label: string): Sale['paymentMethod'] {
  const normalized = label.toLowerCase();
  if (normalized.includes('efectivo')) return 'cash';
  if (normalized.includes('tarjeta')) return 'card';
  if (normalized.includes('yape')) return 'yape';
  if (normalized.includes('plin')) return 'plin';
  if (normalized.includes('transfer')) return 'transfer';
  return 'cash';
}

export function isSellableProduct(product: Product): boolean {
  return product.status !== 'archived';
}

/**
 * Finds a product (and matching variant if applicable) by scanned barcode or exact product ID.
 */
export function findProductByBarcode(
  products: readonly Product[],
  rawCode: string
): BarcodeMatch | null {
  const code = rawCode.trim().toLowerCase();
  if (!code) return null;

  for (const product of products) {
    if (!isSellableProduct(product)) continue;
    const matchedVariant = product.variants?.find(
      (v) => v.barcode?.trim().toLowerCase() === code
    );
    if (matchedVariant) {
      return { product, variant: matchedVariant };
    }
    if (
      product.barcode?.trim().toLowerCase() === code ||
      product.id.trim().toLowerCase() === code
    ) {
      return { product };
    }
  }
  return null;
}

/**
 * Filters POS catalog by active status, category, and search query (including product & variant barcodes),
 * ordering available garments ahead of sold-out items and capping unfiltered initial view for responsiveness.
 */
export function filterPosProducts(
  products: readonly Product[],
  category: string | null,
  rawQuery: string,
  initialCap: number = 50
): Product[] {
  let result = products.filter(isSellableProduct);

  if (category) {
    result = result.filter((p) => p.category === category);
  }

  const query = rawQuery.toLowerCase().trim();
  if (query) {
    result = result.filter(
      (p) =>
        p.name.toLowerCase().includes(query) ||
        p.category.toLowerCase().includes(query) ||
        p.brand?.toLowerCase().includes(query) ||
        p.barcode?.toLowerCase().includes(query) ||
        p.id.toLowerCase().includes(query) ||
        p.variants?.some((v) => v.barcode?.toLowerCase().includes(query))
    );
  }

  const sorted = [...result].sort((a, b) => {
    const aAvail = a.stock > 0 ? 0 : 1;
    const bAvail = b.stock > 0 ? 0 : 1;
    return aAvail - bAvail;
  });

  const hasFilters = Boolean(query || category);
  return hasFilters ? sorted : sorted.slice(0, initialCap);
}
