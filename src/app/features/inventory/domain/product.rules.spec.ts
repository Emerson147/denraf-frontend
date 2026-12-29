import { Product } from '../../../core/models';
import {
  buildInventoryExportSections,
  calculateProductStock,
  computeInventorySummary,
  computeStockStatusCounts,
  extractUniqueSizesAndColors,
  filterProducts,
  getProductMarginPercent,
  groupVariantsBySize,
  isProductFormValid,
  paginateProducts,
  pruneEmptyMatrixVariants,
  resolveColorSwatch,
  resolveProductStockStatus,
  sortProducts,
} from './product.rules';
import {
  mapProductDomainToRequest,
  mapProductDtoToDomain,
} from '../infrastructure/product.mapper';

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

  it('extracts unique sizes/colors, filters by brand/barcode/stockStatus, and paginates', () => {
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
        brand: idx === 11 ? 'VOLCAT' : 'DENRAF',
        barcode: idx === 11 ? 'BAR-999888' : `BAR-000${idx}`,
        price: 70,
        cost: 30,
        stock: idx === 0 ? 0 : idx === 1 ? 3 : 12,
        minStock: 5,
      })
    );

    expect(filterProducts(list, 'Jeans', null, 'especial')).toHaveLength(1);
    expect(filterProducts(list, null, null, 'BAR-999888')).toHaveLength(1);
    expect(filterProducts(list, null, null, 'volcat')).toHaveLength(1);
    expect(filterProducts(list, null, null, '', 'out')).toHaveLength(1);
    expect(filterProducts(list, null, null, '', 'low')).toHaveLength(1);
    expect(filterProducts(list, null, null, '', 'healthy')).toHaveLength(10);

    const page2 = paginateProducts(list, 2, 10);
    expect(page2.items).toHaveLength(2);
    expect(page2.totalPages).toBe(2);
  });

  it('computes real-time inventory KPIs, status counts, sorting, swatches, and export sections', () => {
    const products: Product[] = [
      mapProductDtoToDomain({
        id: 'p1',
        name: 'Casaca Bomber',
        category: 'General',
        price: 100,
        cost: 60,
        stock: 0,
        minStock: 5,
        variants: [{ id: 'v1', size: 'S', color: 'Negro', stock: 0 }],
      }),
      mapProductDtoToDomain({
        id: 'p2',
        name: 'Pantalon Cargo',
        category: 'Pantalones',
        price: 120,
        cost: 60,
        stock: 0,
        minStock: 5,
        variants: [
          { id: 'v2', size: 'M', color: 'Azul', stock: 3 },
          { id: 'v3', size: 'L', color: 'Verde', stock: 7 },
        ],
      }),
      mapProductDtoToDomain({
        id: 'p3',
        name: 'Abrigo Lino',
        category: 'Casacas',
        price: 200,
        cost: 100,
        stock: 4,
        minStock: 5,
        variants: [{ id: 'v4', size: 'M', color: 'Beige', stock: 4 }],
      }),
    ];

    expect(resolveProductStockStatus(products[0])).toBe('out');
    expect(resolveProductStockStatus(products[1])).toBe('healthy');
    expect(resolveProductStockStatus(products[2])).toBe('low');
    expect(getProductMarginPercent(products[0])).toBe(40);
    expect(resolveColorSwatch('Negro')).toBe('#18181b');
    expect(resolveColorSwatch('Madera')).toBe('#9c6644');
    expect(resolveColorSwatch('Sky')).toBe('#7dd3fc');
    expect(resolveColorSwatch('Azul Sky')).toBe('#7dd3fc');
    expect(resolveColorSwatch('Palo Rosa')).toBe('#d49a9a');
    expect(resolveColorSwatch('Old Green')).toBe('#4f6246');
    expect(resolveColorSwatch('Cargo Old Green')).toBe('#4f6246');
    expect(resolveColorSwatch('Musgo')).toBe('#4d7c0f');
    expect(resolveColorSwatch('Verde Musgo')).toBe('#4d6b38');
    expect(resolveColorSwatch('Camel')).toBe('#c19a6b');
    expect(resolveColorSwatch('TonoExotico99')).toMatch(/^hsl\(\d+ 42% 52%\)$/);
    expect(resolveColorSwatch('')).toBe('var(--md-sys-color-primary)');

    const summary = computeInventorySummary(products);
    expect(summary.totalSkus).toBe(3);
    expect(summary.totalVariants).toBe(4);
    expect(summary.totalUnits).toBe(14);
    expect(summary.healthyCount).toBe(1);
    expect(summary.lowCount).toBe(1);
    expect(summary.outCount).toBe(1);
    expect(summary.costValue).toBe(1000);
    expect(summary.retailValue).toBe(2000);
    expect(summary.projectedProfit).toBe(1000);

    const counts = computeStockStatusCounts(products);
    expect(counts).toEqual({ all: 3, healthy: 1, low: 1, out: 1 });

    expect(sortProducts(products, 'stock', 'desc')[0].id).toBe('p2');
    expect(sortProducts(products, 'price', 'desc')[0].id).toBe('p3');
    expect(sortProducts(products, 'value', 'desc')[0].id).toBe('p2');

    const sections = buildInventoryExportSections(products);
    expect(sections['Resumen Ejecutivo']).toHaveLength(10);
    expect(sections['Catálogo Productos']).toHaveLength(3);
    expect(sections['Matriz Variantes']).toHaveLength(4);
    expect(sections['Catálogo Productos'][0]['Estado']).toBe('Agotado');
    expect(typeof sections['Catálogo Productos'][1]['Valor Costo (S/)']).toBe('number');
  });

  it('prunes phantom 0-stock assortment variants while preserving persisted variants', () => {
    const matrix = [
      { id: 'v1', size: 'S', color: 'Negro', stock: 1 },
      { id: 'v2', size: 'S', color: 'Madera', stock: 1 },
      { id: 'v3', size: 'M', color: 'Negro', stock: 1 },
      { id: 'v4', size: 'M', color: 'Madera', stock: 0 },
      { id: 'v-sold', size: 'L', color: 'Sky', stock: 0 },
    ];

    // New assorted pack: drops 0-stock phantom combinations
    const newPack = pruneEmptyMatrixVariants(matrix);
    expect(newPack.map((v) => v.id)).toEqual(['v1', 'v2', 'v3']);

    // Edit mode: preserves previously persisted sold-out variant v-sold
    const editedPack = pruneEmptyMatrixVariants(matrix, new Set(['v-sold']));
    expect(editedPack.map((v) => v.id)).toEqual(['v1', 'v2', 'v3', 'v-sold']);

    // All-zero draft: preserves matrix instead of emptying it
    const draft = [
      { id: 'd1', size: 'S', color: 'Negro', stock: 0 },
      { id: 'd2', size: 'M', color: 'Negro', stock: 0 },
    ];
    expect(pruneEmptyMatrixVariants(draft)).toHaveLength(2);
  });

  it('groups variants canonically by size with sorted colors and subtotals', () => {
    const groups = groupVariantsBySize([
      { id: '1', size: 'XXL', color: 'Negro', stock: 3 },
      { id: '2', size: 'S', color: 'Negro', stock: 1 },
      { id: '3', size: 'M', color: 'Negro', stock: 2 },
      { id: '4', size: 'S', color: 'Blanco', stock: 4 },
    ]);

    expect(groups.map((g) => g.size)).toEqual(['S', 'M', 'XXL']);
    expect(groups[0].totalStock).toBe(5);
    expect(groups[0].variants.map((v) => v.color)).toEqual(['Blanco', 'Negro']);
    expect(groups[1].totalStock).toBe(2);
    expect(groups[2].totalStock).toBe(3);
  });

  it('maps backend inactive status to archived and strips placeholder image + empty variant IDs on write', () => {
    const archived = mapProductDtoToDomain({
      id: 'p-arch',
      name: 'Prenda Historica',
      category: 'Poleras',
      price: 80,
      cost: 0,
      stock: 1,
      status: 'inactive',
      variants: [{ id: 'v1', size: 'S', color: 'Negro', stock: 1 }],
    });
    expect(archived.status).toBe('archived');

    const payload = mapProductDomainToRequest({
      ...archived,
      image: '/images/placeholder-product.svg',
      variants: [
        { id: 'v1', size: 'S', color: 'Negro', stock: 1 },
        { id: undefined as unknown as string, size: 'M', color: 'Blanco', stock: 2 },
      ],
    });
    expect(payload.status).toBe('inactive');
    expect(payload.image).toBeNull();
    expect(payload.variants[0].id).toBe('v1');
    expect('id' in payload.variants[1]).toBe(false);

    // Zero-cost hot-sale product does not artificially inflate averageMarginPercent to 100%
    const summaryWithHotSale = computeInventorySummary([
      archived,
      mapProductDtoToDomain({
        id: 'p-cost',
        name: 'Casaca',
        category: 'Casacas',
        price: 100,
        cost: 50,
        stock: 2,
      }),
    ]);
    expect(summaryWithHotSale.averageMarginPercent).toBe(50);
  });
});
