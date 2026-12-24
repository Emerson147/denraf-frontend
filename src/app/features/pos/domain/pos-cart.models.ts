import { Product, ProductVariant, Sale } from '../../../core/models';

export interface CartItem {
  product: Product;
  quantity: number;
  variant?: ProductVariant;
}

export type SaleType = Sale['saleType'];

export interface PosCartActionResult {
  readonly cart: CartItem[];
  readonly ok: boolean;
  readonly reason?: 'out_of_stock' | 'max_stock_reached' | 'min_quantity';
  readonly addedNew?: boolean;
}

export interface BarcodeMatch {
  readonly product: Product;
  readonly variant?: ProductVariant;
}
