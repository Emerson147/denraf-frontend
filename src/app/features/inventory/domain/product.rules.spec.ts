import { Product } from '../../../core/models';
import {
  calculateProductStock,
  extractUniqueSizesAndColors,
  filterProducts,
  isProductFormValid,
  paginateProducts,
} from './product.rules';
import { mapProductDtoToDomain } from '../infrastructure/product.mapper';

describe('product.rules & product.mapper', () => {
  it('sums variant stock over base stock when variants exist', () => {
    expect(
      calculateProductStock({
        stock: 99,
        variants: [{ stock: 4 }, { stock: 6 }],
      })
    ).toBe(10);
    expect(calculateProductStock({ stock: 7, variants: [] })).toBe(7);
  });

  it('maps ProductDto cleanly with aggregated stock', () => {
    const product = mapProductDtoToDomain({
      id: 'p1',
      name: 'Polo Oversize',
      category: 'Polos',
      price: 80,
      cost: 35,
      stock: 0,
      variants: [
        { id: 'v1', size: 'S', color: 'Negro', stock: 3 },
        { id: 'v2', size: 'M', color: 'Blanco', stock: 5 },
      ],
    });
    expect(product.stock).toBe(8);
    expect(product.minStock).toBe(5);
  });

  it('validates product invariants (salePrice must exceed costPrice)', () => {
    const variants = [{ id: 'v1', size: 'S', color: 'Negro', stock: 2 }];
    expect(isProductFormValid({ name: 'Casaca', costPrice: 50, salePrice: 90, variants })).toBe(true);
    expect(isProductFormValid({ name: 'Casaca', costPrice: 90, salePrice: 50, variants })).toBe(false);
    expect(isProductFormValid({ name: '   ', costPrice: 50, salePrice: 90, variants })).toBe(false);
    expect(isProductFormValid({ name: 'Casaca', costPrice: 50, salePrice: 90, variants: [] })).toBe(false);
  });

  it('extracts unique sizes/colors, filters, and paginates products', () => {
    const { sizes, colors } = extractUniqueSizesAndColors([
      { id: '1', size: 'S', color: 'Negro', stock: 1 },
      { id: '2', size: 'S', color: 'Blanco', stock: 2 },
      { id: '3', size: 'M', color: 'Negro', stock: 3 },
    ]);
    expect(sizes).toEqual(['S', 'M']);
    expect(colors).toEqual(['Negro', 'Blanco']);

    const list: Product[] = Array.from({ length: 12 }, (_, idx) =>
      mapProductDtoToDomain({
        id: `p-${idx}`,
        name: idx === 11 ? 'Jean Especial' : `Polo ${idx}`,
        category: idx === 11 ? 'Jeans' : 'Polos',
        price: 70,
        cost: 30,
        stock: 5,
      })
    );

    expect(filterProducts(list, 'Jeans', null, 'especial')).toHaveLength(1);
    const page2 = paginateProducts(list, 2, 10);
    expect(page2.items).toHaveLength(2);
    expect(page2.totalPages).toBe(2);
  });
});
