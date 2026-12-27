import { Product, ProductVariant, Sale } from '../../../core/models';

export interface CartItem {
  product: Product;
  quantity: number;
  variant?: ProductVariant;
  note?: string;
}

export type SaleType = Sale['saleType'];
export type ReceiptDocumentType = 'nota' | 'boleta';

export interface CompletedSaleReceipt {
  readonly saleNumber: string;
  readonly createdAt: Date;
  readonly documentType: ReceiptDocumentType;
  readonly channelLabel: string;
  readonly cashierName?: string;
  readonly clientName: string;
  readonly clientPhone: string;
  readonly items: readonly CartItem[];
  readonly grossTotal: number;
  readonly discountPercent: number;
  readonly discountAmount: number;
  readonly subtotal: number;
  readonly tax: number;
  readonly total: number;
  readonly paymentLabel: string;
  readonly amountPaid: number;
  readonly changeDue: number;
}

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
