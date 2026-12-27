import { Sale } from '../../../core/models';

export interface SalesFilter {
  status?: string;
  desde?: string;
  hasta?: string;
}

export interface SalesSummary {
  readonly count: number;
  readonly total: number;
  readonly average: number;
}

export interface SaleStatusBadge {
  readonly label: string;
  readonly class: string;
}

export interface SaleItemDto {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice?: number;
  subtotal?: number;
  size?: string;
  color?: string;
  variantId?: string;
  varianteId?: string;
}

export interface SaleDto {
  id: string;
  saleNumber: string;
  createdAt?: string;
  subtotal?: number;
  tax?: number;
  total?: number;
  discount?: number;
  paymentMethod?: string;
  items?: SaleItemDto[];
  customerId?: string;
  vendedorId?: string;
  createdBy?: string;
  status?: string;
  saleType?: Sale['saleType'];
  notes?: string;
}
