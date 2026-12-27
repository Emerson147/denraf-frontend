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
  const rawTotal = typeof raw.total === 'number' && Number.isFinite(raw.total) ? raw.total : 0;
  const hasPersistedTax = typeof raw.tax === 'number' && Number.isFinite(raw.tax);
  const breakdown = hasPersistedTax
    ? {
        total: Math.round(rawTotal * 100) / 100,
        tax: Math.round(raw.tax! * 100) / 100,
        subtotal: Math.max(0, Math.round((rawTotal - raw.tax!) * 100) / 100),
      }
    : calculateTaxBreakdown(rawTotal, taxRate);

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
