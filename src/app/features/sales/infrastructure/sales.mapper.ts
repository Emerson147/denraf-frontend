import { Client, Sale } from '../../../core/models';
import { calculateTaxBreakdown } from '../../../core/domain/money.rules';
import { SaleDto } from '../domain/sales.models';

/**
 * Maps a raw Spring Boot SaleDto into the frontend Sale domain entity.
 */
export function mapSaleDtoToDomain(
  raw: SaleDto,
  taxRate: number,
  resolveClient: (id: string) => Client | undefined
): Sale {
  const breakdown = calculateTaxBreakdown(raw.total ?? 0, taxRate);

  return {
    id: raw.id,
    saleNumber: raw.saleNumber,
    date: (raw.createdAt || new Date().toISOString()) as unknown as Date,
    total: breakdown.total,
    subtotal: breakdown.subtotal,
    discount: raw.discount ?? 0,
    tax: breakdown.tax,
    paymentMethod: (raw.paymentMethod || 'Efectivo') as Sale['paymentMethod'],
    items: (raw.items || []).map((i) => ({
      productId: i.productId,
      productName: i.productName,
      quantity: i.quantity,
      unitPrice: i.unitPrice ?? 0,
      subtotal: i.subtotal ?? 0,
      size: i.size || '',
      color: i.color,
      variantId: i.variantId ?? i.varianteId,
    })),
    customer: raw.customerId
      ? ((resolveClient(raw.customerId) || {
          id: raw.customerId,
          name: 'Cliente Registrado',
          phone: '',
          totalPurchases: 0,
          tier: 'nuevo',
        }) as Sale['customer'])
      : undefined,
    vendedorId: raw.vendedorId,
    createdBy: raw.createdBy || 'Sistema',
    status: (raw.status || 'completed') as Sale['status'],
    saleType: raw.saleType || 'tienda',
    notes: raw.notes || '',
  };
}
