import { Product, ProductVariant } from '../../../core/models';
import { calculateProductStock } from '../domain/product.rules';

export interface ProductDto {
  id: string;
  name: string;
  category: string;
  brand?: string;
  price: number;
  cost: number;
  stock?: number;
  minStock?: number;
  sizes?: string[];
  colors?: string[];
  variants?: ProductVariant[];
  image?: string | null;
  barcode?: string;
  status?: 'active' | 'archived';
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export function mapProductDtoToDomain(raw: ProductDto): Product {
  return {
    id: raw.id,
    name: raw.name,
    category: raw.category,
    brand: raw.brand,
    price: raw.price,
    cost: raw.cost,
    stock: calculateProductStock(raw),
    minStock: raw.minStock ?? 5,
    sizes: raw.sizes ?? [],
    colors: raw.colors ?? [],
    variants: raw.variants ?? [],
    image: raw.image ?? null,
    barcode: raw.barcode,
    status: raw.status ?? 'active',
    createdAt: (raw.createdAt ?? new Date()) as Date,
    updatedAt: (raw.updatedAt ?? new Date()) as Date,
  };
}
