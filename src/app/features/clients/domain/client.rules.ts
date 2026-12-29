import { Client, Sale } from '../../../core/models';

export type ClientTier = 'nuevo' | 'silver' | 'gold';
export type ClientTierFilter = 'all' | ClientTier | 'atRisk';
export type ClientSortField = 'ltv' | 'recent' | 'name';

export interface EnrichedClient extends Client {
  readonly resolvedTier: ClientTier;
  readonly effectiveSpent: number;
  readonly validSalesCount: number;
  readonly averageTicket: number;
  readonly effectiveLastPurchaseDate: Date | null;
  readonly daysSinceLastPurchase: number | null;
  readonly isAtRisk: boolean;
  readonly inferredTopSize: string | null;
  readonly favoriteProduct: string | null;
  readonly recentSales: readonly Sale[];
}

export interface ClientsSummary {
  readonly total: number;
  readonly vip: number;
  readonly recurrent: number;
  readonly nuevo: number;
  readonly atRisk: number;
  readonly totalLtv: number;
  readonly averageLtv: number;
}

export interface PaginatedClients {
  readonly items: readonly EnrichedClient[];
  readonly page: number;
  readonly totalPages: number;
  readonly rangeLabel: string;
}

export const CLIENT_TOP_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'] as const;
export const CLIENT_BOTTOM_SIZES = ['26', '28', '30', '32', '34', '36', '38'] as const;
export const CLIENT_STYLES = ['Casual', 'Elegante', 'Urbano', 'Deportivo', 'Formal', 'Minimalista'] as const;

export type ClientTopSize = (typeof CLIENT_TOP_SIZES)[number];

export interface DecodedClientPreferences {
  readonly sizeTop?: string;
  readonly sizeBottom?: string;
  readonly stylePreference?: string;
  readonly notes?: string;
}

/**
 * Encodes structured boutique preferences into Spring Boot's `List<String> preferences` DTO.
 */
export function encodeClientPreferences(data: {
  sizeTop?: string;
  sizeBottom?: string;
  stylePreference?: string;
  notes?: string;
}): string[] {
  const result: string[] = [];
  if (data.sizeTop?.trim()) result.push(`Top:${data.sizeTop.trim()}`);
  if (data.sizeBottom?.trim()) result.push(`Bottom:${data.sizeBottom.trim()}`);
  if (data.stylePreference?.trim()) result.push(`Estilo:${data.stylePreference.trim()}`);
  if (data.notes?.trim()) result.push(`Nota:${data.notes.trim()}`);
  return result;
}

/**
 * Decodes Spring Boot's `List<String> preferences` back into structured fashion profile fields.
 */
export function decodeClientPreferences(preferences: unknown): DecodedClientPreferences {
  if (!Array.isArray(preferences)) return {};

  let sizeTop: string | undefined;
  let sizeBottom: string | undefined;
  let stylePreference: string | undefined;
  let notes: string | undefined;

  for (const entry of preferences) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (!trimmed) continue;

    if (trimmed.startsWith('Top:')) {
      const val = trimmed.slice(4).trim().toUpperCase();
      if (val) sizeTop = val;
    } else if (trimmed.startsWith('Bottom:')) {
      const val = trimmed.slice(7).trim();
      if (val) sizeBottom = val;
    } else if (trimmed.startsWith('Estilo:')) {
      const val = trimmed.slice(7).trim();
      if (val) stylePreference = val;
    } else if (trimmed.startsWith('Nota:')) {
      const val = trimmed.slice(5).trim();
      if (val) notes = val;
    }
  }

  return { sizeTop, sizeBottom, stylePreference, notes };
}

export interface ClientTierProgress {
  readonly currentTier: ClientTier;
  readonly nextTierLabel: string;
  readonly remainingAmount: number;
  readonly progressPercent: number;
  readonly isMaxTier: boolean;
}

const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

export const CLIENT_RECURRENT_THRESHOLD = 500;
export const CLIENT_VIP_THRESHOLD = 2000;

export function resolveClientTier(totalSpent: number): ClientTier {
  if (totalSpent >= CLIENT_VIP_THRESHOLD) return 'gold';
  if (totalSpent >= CLIENT_RECURRENT_THRESHOLD) return 'silver';
  return 'nuevo';
}

/**
 * Computes loyalty progression toward the next retail tier (Nuevo -> Recurrente >= S/ 500 -> VIP >= S/ 2,000).
 * Aligned 1:1 with Spring Boot `Cliente.actualizarTier()`.
 */
export function computeClientTierProgress(totalSpent: number): ClientTierProgress {
  const safeSpent = Math.max(0, Number.isFinite(totalSpent) ? totalSpent : 0);
  if (safeSpent >= CLIENT_VIP_THRESHOLD) {
    return {
      currentTier: 'gold',
      nextTierLabel: 'VIP',
      remainingAmount: 0,
      progressPercent: 100,
      isMaxTier: true,
    };
  }
  if (safeSpent >= CLIENT_RECURRENT_THRESHOLD) {
    const remaining = round2(Math.max(0, CLIENT_VIP_THRESHOLD - safeSpent));
    const percent = Math.min(
      99,
      Math.max(5, Math.round(((safeSpent - CLIENT_RECURRENT_THRESHOLD) / (CLIENT_VIP_THRESHOLD - CLIENT_RECURRENT_THRESHOLD)) * 100))
    );
    return {
      currentTier: 'silver',
      nextTierLabel: 'VIP',
      remainingAmount: remaining,
      progressPercent: percent,
      isMaxTier: false,
    };
  }
  const remaining = round2(Math.max(0, CLIENT_RECURRENT_THRESHOLD - safeSpent));
  const percent = Math.min(99, Math.round((safeSpent / CLIENT_RECURRENT_THRESHOLD) * 100));
  return {
    currentTier: 'nuevo',
    nextTierLabel: 'Recurrente',
    remainingAmount: remaining,
    progressPercent: percent,
    isMaxTier: false,
  };
}

/**
 * Safely parses timestamps from Date, ISO string, or Spring Boot LocalDateTime array.
 */
export function parseClientDate(dateInput: unknown): Date | null {
  if (!dateInput) return null;
  if (dateInput instanceof Date) {
    return Number.isNaN(dateInput.getTime()) ? null : dateInput;
  }
  if (Array.isArray(dateInput) && dateInput.length >= 3) {
    const parsed = new Date(
      Number(dateInput[0]),
      Number(dateInput[1]) - 1,
      Number(dateInput[2]),
      Number(dateInput[3] || 0),
      Number(dateInput[4] || 0),
      Number(dateInput[5] || 0)
    );
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(String(dateInput));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Compares local calendar dates (midnight-to-midnight) instead of raw 24h millisecond deltas.
 */
export function formatRelativeVisit(dateInput: unknown, now: Date = new Date()): string {
  const parsed = parseClientDate(dateInput);
  if (!parsed) return 'Sin compras';

  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const visitMidnight = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
  const diffDays = Math.round((todayMidnight - visitMidnight) / (1000 * 60 * 60 * 24));

  if (diffDays <= 0) return 'Hoy';
  if (diffDays === 1) return 'Ayer';
  if (diffDays < 7) return `Hace ${diffDays} días`;

  return parsed.toLocaleDateString('es-PE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatClientDate(dateInput: unknown): string {
  const parsed = parseClientDate(dateInput);
  if (!parsed) return 'Sin fecha';
  return parsed.toLocaleDateString('es-PE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export interface WhatsappMessageContext {
  readonly tier?: ClientTier;
  readonly isAtRisk?: boolean;
}

/**
 * Normalizes Peruvian/international phone numbers for WhatsApp without doubling country code 51.
 * Optionally adapts greeting copy to the client's loyalty tier or inactivity risk.
 */
export function buildWhatsappUrl(
  phone: string,
  clientName?: string,
  context?: WhatsappMessageContext
): string {
  const digits = (phone || '').replace(/[^0-9]/g, '');
  if (!digits) return 'https://wa.me/';

  const normalized =
    digits.length === 9 && digits.startsWith('9')
      ? `51${digits}`
      : digits.startsWith('51') && digits.length >= 11
        ? digits
        : digits.length <= 9
          ? `51${digits}`
          : digits;

  const base = `https://wa.me/${normalized}`;
  if (!clientName?.trim()) return base;

  const firstName = clientName.trim().split(/\s+/)[0];
  let message = `Hola ${firstName}, te saludamos de DenRaf.`;
  if (context?.isAtRisk) {
    message = `Hola ${firstName}, hace tiempo no te vemos por DenRaf. Tenemos novedades pensadas para tu estilo.`;
  } else if (context?.tier === 'gold') {
    message = `Hola ${firstName}, como cliente VIP de DenRaf queremos compartirte nuestras novedades exclusivas.`;
  } else if (context?.tier === 'silver') {
    message = `Hola ${firstName}, gracias por preferir DenRaf. Te escribimos para contarte lo nuevo de temporada.`;
  }

  return `${base}?text=${encodeURIComponent(message)}`;
}

export function isValidClientEmail(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function isValidClientPhone(phone: string): boolean {
  const digits = phone.replace(/[^0-9]/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

/**
 * Cross-references Client profiles with valid (non-cancelled) Sales to compute true CRM metrics,
 * inferred fashion preferences (most bought size/garment), and inactivity risk (>30d for returning clients).
 */
export function enrichClientsWithSales(
  clients: readonly Client[],
  allSales: readonly Sale[],
  now: Date = new Date()
): EnrichedClient[] {
  const salesByClientId = new Map<string, Sale[]>();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  for (const sale of allSales) {
    if (sale.status === 'cancelled') continue;
    const customerId = sale.customer?.id;
    if (!customerId) continue;

    const bucket = salesByClientId.get(customerId);
    if (bucket) {
      bucket.push(sale);
    } else {
      salesByClientId.set(customerId, [sale]);
    }
  }

  return clients.map((client) => {
    const clientSales = [...(salesByClientId.get(client.id) ?? [])].sort((a, b) => {
      const timeA = parseClientDate(a.date)?.getTime() ?? 0;
      const timeB = parseClientDate(b.date)?.getTime() ?? 0;
      return timeB - timeA;
    });

    const salesSum = round2(clientSales.reduce((sum, s) => sum + (s.total || 0), 0));
    const effectiveSpent = round2(Math.max(client.totalSpent || 0, salesSum));
    const validSalesCount = Math.max(client.totalPurchases || 0, clientSales.length);
    const averageTicket = validSalesCount > 0 ? round2(effectiveSpent / validSalesCount) : 0;
    const resolvedTier = resolveClientTier(effectiveSpent);

    const latestSaleDate = clientSales.length > 0 ? parseClientDate(clientSales[0].date) : null;
    const storedLastDate = effectiveSpent > 0 ? parseClientDate(client.lastPurchaseDate) : null;
    const effectiveLastPurchaseDate =
      latestSaleDate && storedLastDate
        ? latestSaleDate.getTime() >= storedLastDate.getTime()
          ? latestSaleDate
          : storedLastDate
        : latestSaleDate ?? storedLastDate;

    const daysSinceLastPurchase = effectiveLastPurchaseDate
      ? Math.max(
          0,
          Math.round(
            (todayMidnight -
              new Date(
                effectiveLastPurchaseDate.getFullYear(),
                effectiveLastPurchaseDate.getMonth(),
                effectiveLastPurchaseDate.getDate()
              ).getTime()) /
              (1000 * 60 * 60 * 24)
          )
        )
      : null;

    const isAtRisk =
      resolvedTier !== 'nuevo' && daysSinceLastPurchase !== null && daysSinceLastPurchase >= 30;

    // Infer most bought size & favorite garment from valid purchase items
    const sizeCounts = new Map<string, number>();
    const productCounts = new Map<string, number>();
    for (const sale of clientSales) {
      for (const item of sale.items ?? []) {
        const qty = Math.max(1, item.quantity || 1);
        if (item.size?.trim()) {
          const normalizedSize = item.size.trim().toUpperCase();
          sizeCounts.set(normalizedSize, (sizeCounts.get(normalizedSize) ?? 0) + qty);
        }
        if (item.productName?.trim()) {
          const name = item.productName.trim();
          productCounts.set(name, (productCounts.get(name) ?? 0) + qty);
        }
      }
    }

    const inferredTopSize = pickTopKey(sizeCounts);
    const favoriteProduct = pickTopKey(productCounts);

    return {
      ...client,
      resolvedTier,
      effectiveSpent,
      validSalesCount,
      averageTicket,
      effectiveLastPurchaseDate,
      daysSinceLastPurchase,
      isAtRisk,
      inferredTopSize,
      favoriteProduct,
      recentSales: clientSales.slice(0, 8),
    };
  });
}

function pickTopKey(counts: Map<string, number>): string | null {
  let bestKey: string | null = null;
  let bestVal = 0;
  for (const [key, val] of counts.entries()) {
    if (val > bestVal) {
      bestVal = val;
      bestKey = key;
    }
  }
  return bestKey;
}

export function computeClientsSummary(clients: readonly EnrichedClient[]): ClientsSummary {
  let vip = 0;
  let recurrent = 0;
  let nuevo = 0;
  let atRisk = 0;
  let totalLtv = 0;

  for (const c of clients) {
    totalLtv += c.effectiveSpent;
    if (c.isAtRisk) atRisk++;
    if (c.resolvedTier === 'gold') vip++;
    else if (c.resolvedTier === 'silver') recurrent++;
    else nuevo++;
  }

  const total = clients.length;
  return {
    total,
    vip,
    recurrent,
    nuevo,
    atRisk,
    totalLtv: round2(totalLtv),
    averageLtv: total > 0 ? round2(totalLtv / total) : 0,
  };
}

export function filterAndSortClients(
  clients: readonly EnrichedClient[],
  rawQuery: string,
  tierFilter: ClientTierFilter,
  sortField: ClientSortField
): EnrichedClient[] {
  const query = rawQuery.trim().toLowerCase();

  const filtered = clients.filter((c) => {
    if (tierFilter === 'atRisk') {
      if (!c.isAtRisk) return false;
    } else if (tierFilter !== 'all' && c.resolvedTier !== tierFilter) {
      return false;
    }
    if (!query) return true;
    return (
      c.name.toLowerCase().includes(query) ||
      (c.phone || '').toLowerCase().includes(query) ||
      (c.email || '').toLowerCase().includes(query) ||
      (c.address || '').toLowerCase().includes(query) ||
      (c.stylePreference || '').toLowerCase().includes(query) ||
      (c.sizeTop || '').toLowerCase().includes(query) ||
      (c.sizeBottom || '').toLowerCase().includes(query) ||
      (c.notes || '').toLowerCase().includes(query)
    );
  });

  return filtered.sort((a, b) => {
    if (sortField === 'ltv') {
      if (b.effectiveSpent !== a.effectiveSpent) return b.effectiveSpent - a.effectiveSpent;
      return a.name.localeCompare(b.name, 'es');
    }
    if (sortField === 'recent') {
      const timeA = a.effectiveLastPurchaseDate?.getTime() ?? 0;
      const timeB = b.effectiveLastPurchaseDate?.getTime() ?? 0;
      if (timeB !== timeA) return timeB - timeA;
      return b.effectiveSpent - a.effectiveSpent;
    }
    return a.name.localeCompare(b.name, 'es');
  });
}

export function paginateClients(
  clients: readonly EnrichedClient[],
  page: number,
  pageSize: number
): PaginatedClients {
  const safeSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(clients.length / safeSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * safeSize;
  const end = Math.min(clients.length, start + safeSize);

  return {
    items: clients.slice(start, end),
    page: safePage,
    totalPages,
    rangeLabel: clients.length === 0 ? '0 de 0' : `${start + 1}–${end} de ${clients.length}`,
  };
}

export function buildClientsExportSections(
  clients: readonly EnrichedClient[]
): Record<string, Record<string, unknown>[]> {
  const summary = computeClientsSummary(clients);

  const resumen = [
    { Métrica: 'Total Clientes', Valor: summary.total },
    { Métrica: 'Clientes VIP (>= S/ 2,000)', Valor: summary.vip },
    { Métrica: 'Clientes Recurrentes (S/ 500–1,999)', Valor: summary.recurrent },
    { Métrica: 'Clientes Nuevos (< S/ 500)', Valor: summary.nuevo },
    { Métrica: 'Clientes por Reactivar (+30 días)', Valor: summary.atRisk },
    { Métrica: 'LTV Acumulado (S/)', Valor: summary.totalLtv },
    { Métrica: 'LTV Promedio (S/)', Valor: summary.averageLtv },
  ];

  const directorio = clients.map((c) => ({
    Nombre: c.name,
    Segmento: c.resolvedTier === 'gold' ? 'VIP' : c.resolvedTier === 'silver' ? 'Recurrente' : 'Nuevo',
    Teléfono: c.phone || '-',
    Email: c.email || '-',
    Dirección: c.address || '-',
    'Talla Top': c.sizeTop || '-',
    'Talla Bottom': c.sizeBottom || '-',
    Estilo: c.stylePreference || '-',
    'Compras Válidas': c.validSalesCount,
    'LTV Acumulado (S/)': c.effectiveSpent,
    'Ticket Promedio (S/)': c.averageTicket,
    'Última Visita': formatClientDate(c.effectiveLastPurchaseDate),
    Notas: c.notes || '-',
  }));

  return {
    'Resumen CRM': resumen,
    'Directorio Clientes': directorio,
  };
}
