import { Sale } from '../../../core/models';
import { SalesSummary, SaleStatusBadge } from './sales.models';

/**
 * Filters sales by sale number, customer name, or any sold item product name.
 */
export function filterSalesByQuery(sales: readonly Sale[], rawQuery: string): Sale[] {
  const query = rawQuery.toLowerCase().trim();
  if (!query) return [...sales];

  return sales.filter(
    (s) =>
      s.saleNumber.toLowerCase().includes(query) ||
      (s.customer?.name || '').toLowerCase().includes(query) ||
      s.items.some((item) => item.productName.toLowerCase().includes(query))
  );
}

/**
 * Computes executive summary excluding cancelled/voided sales.
 */
export function computeSalesSummary(sales: readonly Sale[]): SalesSummary {
  const valid = sales.filter(
    (s) => s.status !== 'cancelled' && (s.status as string) !== 'anulada'
  );
  const count = valid.length;
  const total = valid.reduce((sum, s) => sum + (s.total || 0), 0);
  return {
    count,
    total,
    average: count > 0 ? total / count : 0,
  };
}

/**
 * Slices an array into a 0-indexed page with safe bounds.
 */
export function paginateSales(
  sales: readonly Sale[],
  page: number,
  pageSize: number
): { items: Sale[]; totalPages: number; safePage: number } {
  const size = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(sales.length / size));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const start = safePage * size;
  return {
    items: sales.slice(start, start + size),
    totalPages,
    safePage,
  };
}

/**
 * Extracts trailing numeric ticket identifier from sale number (e.g., "VENTA-0042" -> 42).
 */
export function extractTicketNumber(saleNumber: string): number {
  const match = saleNumber.match(/(\d+)$/);
  return match ? parseInt(match[1], 10) : 0;
}

export function formatPaymentMethodLabel(method: string): string {
  if (!method) return 'Efectivo';
  return method.charAt(0).toUpperCase() + method.slice(1);
}

export function resolveSaleStatusBadge(status: string): SaleStatusBadge {
  switch (status) {
    case 'completed':
      return {
        label: 'Completada',
        class: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30',
      };
    case 'pending':
      return {
        label: 'Pendiente',
        class: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30',
      };
    case 'cancelled':
      return {
        label: 'Anulada',
        class: 'bg-red-100 text-red-700 dark:bg-red-900/30',
      };
    default:
      return { label: status, class: 'bg-stone-100' };
  }
}
