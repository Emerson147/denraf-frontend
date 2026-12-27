import { Sale } from '../../../core/models';
import { SalesSummary, SaleStatusBadge } from './sales.models';

export type SaleStatusFilter = 'all' | 'completed' | 'cancelled';
export type SalePaymentFilter = 'all' | 'cash' | 'yape' | 'plin' | 'card';
export type SaleChannelFilter = 'all' | 'tienda' | 'feria' | 'envio';
export type NormalizedPaymentKey = Exclude<SalePaymentFilter, 'all'> | 'other';
export type SaleSortField = 'date' | 'saleNumber' | 'total' | 'status';
export type SaleSortDirection = 'asc' | 'desc';

export interface SalesClientCriteria {
  readonly query?: string;
  readonly status?: SaleStatusFilter;
  readonly paymentMethod?: SalePaymentFilter;
  readonly channel?: SaleChannelFilter;
}

export interface SalesDistributionCounts {
  readonly total: number;
  readonly completed: number;
  readonly cancelled: number;
  readonly pending: number;
  readonly totalUnits: number;
  readonly byPayment: Record<Exclude<SalePaymentFilter, 'all'>, number>;
  readonly byChannel: Record<Exclude<SaleChannelFilter, 'all'>, number>;
}

export interface SalesAccountingSummary {
  readonly count: number;
  readonly cancelledCount: number;
  readonly cancelledTotal: number;
  readonly total: number;
  readonly subtotal: number;
  readonly tax: number;
  readonly discount: number;
  readonly average: number;
  readonly totalUnits: number;
  readonly cashTotal: number;
  readonly digitalTotal: number;
}

export interface ParsedSaleMetadata {
  readonly channelKey: Exclude<SaleChannelFilter, 'all'>;
  readonly channelLabel: string;
  readonly documentLabel?: string;
  readonly amountPaid?: number;
  readonly changeDue?: number;
  readonly cancellationReason?: string;
  readonly cleanNote: string;
}

const SPANISH_MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
] as const;

/**
 * Formats a date in concise Spanish (e.g., "24 dic 2026") without relying on Angular locale registration.
 */
export function formatSpanishDate(raw: Date | string): string {
  const date = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(date.getTime())) return '—';
  const day = String(date.getDate()).padStart(2, '0');
  const month = SPANISH_MONTHS[date.getMonth()];
  return `${day} ${month} ${date.getFullYear()}`;
}

/**
 * Formats a date in compact 24h time (e.g., "22:16").
 */
export function formatSpanishTime(raw: Date | string): string {
  const date = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(date.getTime())) return '';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Normalizes backend/legacy payment method strings into canonical filter keys.
 */
export function normalizePaymentMethodKey(method?: string): NormalizedPaymentKey {
  const normalized = (method || '').trim().toLowerCase();
  if (!normalized || normalized === 'cash' || normalized === 'efectivo') return 'cash';
  if (normalized === 'yape') return 'yape';
  if (normalized === 'plin') return 'plin';
  if (
    normalized === 'card' ||
    normalized === 'tarjeta' ||
    normalized === 'credito' ||
    normalized === 'debito'
  ) {
    return 'card';
  }
  return 'other';
}

/**
 * Checks whether a sale represents a voided/cancelled transaction.
 */
export function isSaleCancelled(status?: string): boolean {
  const normalized = (status || '').trim().toLowerCase();
  return normalized === 'cancelled' || normalized === 'anulada';
}

/**
 * Resolves the real channel and cash payment breakdown from Sale.saleType + POS structured notes.
 * Prevents mismatches when the backend omits saleType and persists "Canal: Feria · Pagó: S/..., Cambio: S/..." in notes.
 */
export function parseSaleNotesMetadata(
  sale: Pick<Sale, 'saleType' | 'notes'>
): ParsedSaleMetadata {
  const rawNotes = (sale.notes || '').trim();
  const segments = rawNotes
    ? rawNotes
        .split(/\s*[·|]\s*/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  let parsedChannelLabel: string | null = null;
  let documentLabel: string | undefined;
  let amountPaid: number | undefined;
  let changeDue: number | undefined;
  let cancellationReason: string | undefined;
  const remainingNotes: string[] = [];

  for (const seg of segments) {
    const cancelMatch = /^anulaci[oó]n\s*:\s*(.+)$/i.exec(seg);
    if (cancelMatch) {
      cancellationReason = cancelMatch[1].trim();
      continue;
    }

    const channelMatch = /^canal\s*:\s*(.+)$/i.exec(seg);
    if (channelMatch) {
      parsedChannelLabel = channelMatch[1].trim();
      continue;
    }

    const docMatch = /^comprobante\s*:\s*(.+)$/i.exec(seg);
    if (docMatch) {
      const rawDoc = docMatch[1].trim();
      documentLabel = rawDoc.toLowerCase().includes('boleta')
        ? 'Boleta'
        : rawDoc.toLowerCase().includes('nota')
          ? 'Nota de Venta'
          : rawDoc;
      continue;
    }

    const paidMatch = /pag[oó]\s*:\s*s\/?\s*([0-9]+(?:\.[0-9]+)?)/i.exec(seg);
    const changeMatch = /(?:cambio|vuelto)\s*:\s*s\/?\s*([0-9]+(?:\.[0-9]+)?)/i.exec(seg);
    if (paidMatch || changeMatch) {
      if (paidMatch) {
        const val = Number.parseFloat(paidMatch[1]);
        if (Number.isFinite(val)) amountPaid = val;
      }
      if (changeMatch) {
        const val = Number.parseFloat(changeMatch[1]);
        if (Number.isFinite(val)) changeDue = val;
      }
      continue;
    }

    remainingNotes.push(seg);
  }

  const effectiveChannelSource = (parsedChannelLabel || sale.saleType || 'tienda')
    .trim()
    .toLowerCase();

  let channelKey: Exclude<SaleChannelFilter, 'all'> = 'tienda';
  if (effectiveChannelSource.includes('feria')) {
    channelKey = 'feria';
  } else if (
    effectiveChannelSource.includes('envio') ||
    effectiveChannelSource.includes('envío') ||
    effectiveChannelSource.includes('delivery')
  ) {
    channelKey = 'envio';
  }

  const channelLabel = parsedChannelLabel
    ? formatSaleChannelLabel(parsedChannelLabel)
    : formatSaleChannelLabel(sale.saleType);

  return {
    channelKey,
    channelLabel,
    documentLabel,
    amountPaid,
    changeDue,
    cancellationReason,
    cleanNote: remainingNotes.join(' · '),
  };
}

/**
 * Formats a complete accounting-ready clipboard summary for WhatsApp, spreadsheets, or audit logs.
 */
export function formatSaleAuditClipboard(
  sale: Sale,
  vendorName: string,
  taxPercent: number
): string {
  const meta = parseSaleNotesMetadata(sale);
  const status = resolveSaleStatusBadge(sale.status).label;
  const dateStr = `${formatSpanishDate(sale.date)} ${formatSpanishTime(sale.date)}`;
  const docTag = meta.documentLabel ? ` (${meta.documentLabel})` : '';
  const clientName = sale.customer?.name || 'Clientes Varios';
  const clientPhone = sale.customer?.phone ? ` · ${sale.customer.phone}` : '';

  const lines: string[] = [
    `${sale.saleNumber}${docTag} · ${status}`,
    `Fecha: ${dateStr} · Canal: ${meta.channelLabel}`,
    `Cliente: ${clientName}${clientPhone}`,
    'Detalle:',
  ];

  for (const item of sale.items) {
    const variant = [item.size, item.color].filter(Boolean).join(' · ');
    const lineTotal = (item.subtotal || item.unitPrice * item.quantity).toFixed(2);
    lines.push(`- ${item.quantity}x ${item.productName}${variant ? ` (${variant})` : ''} — S/ ${lineTotal}`);
  }

  if (sale.discount > 0) {
    lines.push(`Descuento: -S/ ${sale.discount.toFixed(2)}`);
  }
  lines.push(
    `Op. Gravada: S/ ${sale.subtotal.toFixed(2)} | IGV (${taxPercent}%): S/ ${sale.tax.toFixed(2)} | Total: S/ ${sale.total.toFixed(2)}`
  );

  const paymentParts = [`Pago: ${formatPaymentMethodLabel(sale.paymentMethod)}`];
  if (meta.amountPaid !== undefined) {
    paymentParts.push(`Recibido: S/ ${meta.amountPaid.toFixed(2)}`);
  }
  if (meta.changeDue && meta.changeDue > 0) {
    paymentParts.push(`Vuelto: S/ ${meta.changeDue.toFixed(2)}`);
  }
  paymentParts.push(`Cajero: ${vendorName}`);
  lines.push(paymentParts.join(' · '));

  if (meta.cleanNote) {
    lines.push(`Nota: ${meta.cleanNote}`);
  }

  return lines.join('\n');
}

/**
 * Filters sales by sale number, customer name, phone, or any sold item product name.
 */
export function filterSalesByQuery(sales: readonly Sale[], rawQuery: string): Sale[] {
  const query = rawQuery.toLowerCase().trim();
  if (!query) return [...sales];

  return sales.filter(
    (s) =>
      s.saleNumber.toLowerCase().includes(query) ||
      (s.customer?.name || '').toLowerCase().includes(query) ||
      (s.customer?.phone || '').toLowerCase().includes(query) ||
      s.items.some((item) => item.productName.toLowerCase().includes(query))
  );
}

/**
 * Composes text query, status, payment method, and channel filters without mutating input.
 */
export function filterSales(sales: readonly Sale[], criteria: SalesClientCriteria): Sale[] {
  let result = filterSalesByQuery(sales, criteria.query || '');

  if (criteria.status && criteria.status !== 'all') {
    result = result.filter((s) =>
      criteria.status === 'cancelled' ? isSaleCancelled(s.status) : !isSaleCancelled(s.status)
    );
  }

  if (criteria.paymentMethod && criteria.paymentMethod !== 'all') {
    result = result.filter(
      (s) => normalizePaymentMethodKey(s.paymentMethod) === criteria.paymentMethod
    );
  }

  if (criteria.channel && criteria.channel !== 'all') {
    result = result.filter(
      (s) => parseSaleNotesMetadata(s).channelKey === criteria.channel
    );
  }

  return result;
}

/**
 * Sorts sales deterministically by column before pagination.
 */
export function sortSales(
  sales: readonly Sale[],
  field: SaleSortField,
  direction: SaleSortDirection
): Sale[] {
  const factor = direction === 'asc' ? 1 : -1;
  return [...sales].sort((a, b) => {
    let cmp = 0;
    switch (field) {
      case 'saleNumber': {
        const numDiff = extractTicketNumber(a.saleNumber) - extractTicketNumber(b.saleNumber);
        cmp = numDiff !== 0 ? numDiff : a.saleNumber.localeCompare(b.saleNumber);
        break;
      }
      case 'total':
        cmp = (a.total || 0) - (b.total || 0);
        break;
      case 'status':
        cmp = (a.status || '').localeCompare(b.status || '');
        break;
      case 'date':
      default: {
        const timeA = new Date(a.date).getTime() || 0;
        const timeB = new Date(b.date).getTime() || 0;
        cmp = timeA - timeB;
        break;
      }
    }
    return cmp * factor;
  });
}

/**
 * Computes executive summary excluding cancelled/voided sales.
 */
export function computeSalesSummary(sales: readonly Sale[]): SalesSummary {
  const valid = sales.filter((s) => !isSaleCancelled(s.status));
  const count = valid.length;
  const total = valid.reduce((sum, s) => sum + (s.total || 0), 0);
  return {
    count,
    total,
    average: count > 0 ? total / count : 0,
  };
}

/**
 * Computes accounting-grade KPI metrics (net sales, taxable base, IGV, discounts, cash vs digital, voided total).
 */
export function computeAccountingSummary(sales: readonly Sale[]): SalesAccountingSummary {
  let count = 0;
  let cancelledCount = 0;
  let cancelledTotal = 0;
  let total = 0;
  let subtotal = 0;
  let tax = 0;
  let discount = 0;
  let totalUnits = 0;
  let cashTotal = 0;
  let digitalTotal = 0;

  for (const sale of sales) {
    if (isSaleCancelled(sale.status)) {
      cancelledCount++;
      cancelledTotal += sale.total || 0;
      continue;
    }

    count++;
    total += sale.total || 0;
    subtotal += sale.subtotal || 0;
    tax += sale.tax || 0;
    discount += sale.discount || 0;

    for (const item of sale.items) {
      totalUnits += item.quantity || 0;
    }

    if (normalizePaymentMethodKey(sale.paymentMethod) === 'cash') {
      cashTotal += sale.total || 0;
    } else {
      digitalTotal += sale.total || 0;
    }
  }

  return {
    count,
    cancelledCount,
    cancelledTotal,
    total,
    subtotal,
    tax,
    discount,
    average: count > 0 ? total / count : 0,
    totalUnits,
    cashTotal,
    digitalTotal,
  };
}

/**
 * Computes live distribution counts for filter chips and KPI subtitles.
 */
export function computeSalesCounts(sales: readonly Sale[]): SalesDistributionCounts {
  let completed = 0;
  let cancelled = 0;
  let pending = 0;
  let totalUnits = 0;
  const byPayment: Record<Exclude<SalePaymentFilter, 'all'>, number> = {
    cash: 0,
    yape: 0,
    plin: 0,
    card: 0,
  };
  const byChannel: Record<Exclude<SaleChannelFilter, 'all'>, number> = {
    tienda: 0,
    feria: 0,
    envio: 0,
  };

  for (const sale of sales) {
    if (isSaleCancelled(sale.status)) {
      cancelled++;
    } else if (sale.status === 'pending') {
      pending++;
    } else {
      completed++;
    }

    if (!isSaleCancelled(sale.status)) {
      for (const item of sale.items) {
        totalUnits += item.quantity || 0;
      }
    }

    const key = normalizePaymentMethodKey(sale.paymentMethod);
    if (key !== 'other') {
      byPayment[key]++;
    }

    const meta = parseSaleNotesMetadata(sale);
    byChannel[meta.channelKey]++;
  }

  return {
    total: sales.length,
    completed,
    cancelled,
    pending,
    totalUnits,
    byPayment,
    byChannel,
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
  const key = normalizePaymentMethodKey(method);
  switch (key) {
    case 'cash':
      return 'Efectivo';
    case 'yape':
      return 'Yape';
    case 'plin':
      return 'Plin';
    case 'card':
      return 'Tarjeta';
    default: {
      const trimmed = (method || '').trim();
      if (!trimmed) return 'Efectivo';
      if (trimmed.toLowerCase() === 'transfer' || trimmed.toLowerCase() === 'transferencia') {
        return 'Transferencia';
      }
      return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
    }
  }
}

export function getPaymentMethodIcon(method: string): string {
  const key = normalizePaymentMethodKey(method);
  switch (key) {
    case 'cash':
      return 'payments';
    case 'yape':
      return 'qr_code_2';
    case 'plin':
      return 'qr_code';
    case 'card':
      return 'credit_card';
    default:
      return 'account_balance';
  }
}

export function formatSaleChannelLabel(saleType?: string): string {
  const normalized = (saleType || '').trim().toLowerCase();
  if (normalized === 'feria-acobamba') return 'Feria Acobamba';
  if (normalized === 'feria-paucara') return 'Feria Paucará';
  if (normalized.includes('feria')) return 'Feria';
  if (normalized.includes('envio') || normalized.includes('envío')) return 'Envío';
  return 'Tienda';
}

export function resolveSaleStatusBadge(status: string): SaleStatusBadge {
  if (isSaleCancelled(status)) {
    return {
      label: 'Anulada',
      class: 'bg-error-box/80 text-on-error-box',
    };
  }
  switch (status) {
    case 'completed':
      return {
        label: 'Completada',
        class: 'bg-success-box/80 text-on-success-box',
      };
    case 'pending':
      return {
        label: 'Pendiente',
        class: 'bg-warning-box/80 text-on-warning-box',
      };
    default:
      return {
        label: status,
        class: 'bg-surface-high text-muted',
      };
  }
}
