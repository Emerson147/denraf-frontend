import { Product, ProductVariant } from '../../../core/models';
import {
  addCartItem,
  calculateCartTotals,
  detectSaleTypeByDay,
  filterPosProducts,
  findProductByBarcode,
  removeCartItem,
  resolvePaymentMethodType,
  updateCartItemQuantity,
} from './pos-cart.rules';

const variantS: ProductVariant = {
  id: 'var-s',
  size: 'S',
  color: 'Negro',
  stock: 2,
  barcode: '775000111222',
};

const sampleProduct: Product = {
  id: 'prod-1',
  name: 'Casaca Bomber',
  category: 'Casacas',
  brand: 'DenRaf',
  price: 118,
  cost: 60,
  stock: 2,
  minStock: 1,
  sizes: ['S'],
  colors: ['Negro'],
  variants: [variantS],
  image: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('pos-cart.rules', () => {
  it('adds items and enforces variant stock limits', () => {
    const first = addCartItem([], sampleProduct, variantS);
    expect(first.ok).toBe(true);
    expect(first.addedNew).toBe(true);
    expect(first.cart[0].quantity).toBe(1);

    const second = addCartItem(first.cart, sampleProduct, variantS);
    expect(second.ok).toBe(true);
    expect(second.addedNew).toBe(false);
    expect(second.cart[0].quantity).toBe(2);

    const third = addCartItem(second.cart, sampleProduct, variantS);
    expect(third.ok).toBe(false);
    expect(third.reason).toBe('max_stock_reached');
    expect(third.cart[0].quantity).toBe(2);
  });

  it('rejects out-of-stock products', () => {
    const emptyVariant: ProductVariant = { ...variantS, stock: 0 };
    const result = addCartItem([], sampleProduct, emptyVariant);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('out_of_stock');
  });

  it('updates quantity within bounds and removes matching lines', () => {
    const { cart } = addCartItem([], sampleProduct, variantS);
    const inc = updateCartItemQuantity(cart, 'prod-1', 'var-s', 1);
    expect(inc.ok).toBe(true);
    expect(inc.cart[0].quantity).toBe(2);

    const decBelowOne = updateCartItemQuantity(cart, 'prod-1', 'var-s', -1);
    expect(decBelowOne.ok).toBe(false);
    expect(decBelowOne.reason).toBe('min_quantity');

    const emptied = removeCartItem(inc.cart, 'prod-1', 'var-s');
    expect(emptied).toEqual([]);
  });

  it('computes IGV-inclusive cart totals using configured tax rate', () => {
    const { cart } = addCartItem([], sampleProduct, variantS);
    const totals = calculateCartTotals(cart, 0.18);
    expect(totals.total).toBe(118);
    expect(totals.subtotal).toBeCloseTo(100, 4);
    expect(totals.tax).toBeCloseTo(18, 4);
  });

  it('detects sale type by day of week (Thu=Acobamba, Sun=Paucara, other=Tienda)', () => {
    expect(detectSaleTypeByDay(new Date(2026, 4, 14))).toBe('feria-acobamba'); // Thursday
    expect(detectSaleTypeByDay(new Date(2026, 4, 17))).toBe('feria-paucara'); // Sunday
    expect(detectSaleTypeByDay(new Date(2026, 4, 15))).toBe('tienda'); // Friday
  });

  it('resolves barcodes, payment methods, and catalog filters', () => {
    const withProductBarcode: Product = { ...sampleProduct, barcode: 'BAR-132536' };
    const inactiveProduct: Product = {
      ...sampleProduct,
      id: 'prod-archived',
      name: 'Prenda Archivada',
      barcode: 'BAR-ARCHIVED',
      status: 'archived',
    };
    const soldOutProduct: Product = {
      ...sampleProduct,
      id: 'prod-soldout',
      name: 'Agotada',
      stock: 0,
      variants: [],
    };

    const match = findProductByBarcode([withProductBarcode, inactiveProduct], '775000111222');
    expect(match?.product.id).toBe('prod-1');
    expect(match?.variant?.id).toBe('var-s');

    // Case-insensitive product barcode lookup & archived exclusion
    expect(findProductByBarcode([withProductBarcode, inactiveProduct], 'bar-132536')?.product.id).toBe('prod-1');
    expect(findProductByBarcode([withProductBarcode, inactiveProduct], 'BAR-ARCHIVED')).toBeNull();

    expect(resolvePaymentMethodType('Yape QR')).toBe('yape');
    expect(resolvePaymentMethodType('Tarjeta Crédito')).toBe('card');
    expect(resolvePaymentMethodType('Efectivo')).toBe('cash');

    // Search matches product.barcode, excludes inactive, and orders in-stock ahead of sold-out
    expect(filterPosProducts([withProductBarcode, inactiveProduct], null, 'bar-132536')).toHaveLength(1);
    expect(filterPosProducts([soldOutProduct, withProductBarcode, inactiveProduct], null, '')).toEqual([
      withProductBarcode,
      soldOutProduct,
    ]);
    expect(filterPosProducts([sampleProduct], 'Casacas', 'bomber')).toHaveLength(1);
    expect(filterPosProducts([sampleProduct], 'Polos', '')).toHaveLength(0);
  });
});
