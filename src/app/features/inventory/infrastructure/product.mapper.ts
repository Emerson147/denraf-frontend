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
  status?: 'active' | 'inactive' | 'archived';
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface ProductWritePayload {
  name: string;
  category: string;
  brand?: string;
  price: number;
  cost: number;
  stock: number;
  minStock: number;
  sizes: string[];
  colors: string[];
  image: string | null;
  barcode?: string;
  status: 'active' | 'inactive';
  variants: Array<{
    id?: string;
    size: string;
    color: string;
    stock: number;
    barcode?: string;
  }>;
}

export function mapProductDtoToDomain(raw: ProductDto): Product {
  const normalizedStatus: 'active' | 'archived' =
    raw.status === 'inactive' || raw.status === 'archived' ? 'archived' : 'active';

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
    status: normalizedStatus,
    createdAt: (raw.createdAt ?? new Date()) as Date,
    updatedAt: (raw.updatedAt ?? new Date()) as Date,
  };
}

export function mapProductDomainToRequest(product: Product): ProductWritePayload {
  const cleanImage =
    product.image && !product.image.includes('placeholder-product') ? product.image : null;

  return {
    name: product.name,
    category: product.category,
    brand: product.brand,
    price: product.price,
    cost: product.cost,
    stock: product.stock,
    minStock: product.minStock ?? 5,
    sizes: product.sizes ?? [],
    colors: product.colors ?? [],
    image: cleanImage,
    barcode: product.barcode,
    status: product.status === 'archived' ? 'inactive' : 'active',
    variants: (product.variants ?? []).map((v) => ({
      ...(v.id ? { id: v.id } : {}),
      size: v.size,
      color: v.color,
      stock: v.stock,
      barcode: v.barcode,
    })),
  };
}
