import { ReporteVentas } from '../../../core/services/report.service';
import { UserDTO } from '../../../core/services/backend-auth.service';
import { Product, Sale } from '../../../core/models';

export type TopProductSortKey = 'revenue' | 'margin' | 'units';

export interface BestSalesDay {
  readonly day: string;
  readonly revenue: number;
}

export interface NextFairSchedule {
  readonly dayLabel: 'Jueves' | 'Domingo';
  readonly fairName: string;
  readonly daysUntil: number;
  readonly countdownLabel: string;
  readonly nextDate: Date;
  readonly formattedDateEs: string;
  readonly estimatedRevenue: number;
  readonly hasHistoricalData: boolean;
  readonly referenceFairName: string;
  readonly referenceFairAverage: number;
  readonly trend: string;
  readonly confidence: string;
  readonly suggestedUnits: number;
}

export interface VendorRankingItem {
  readonly name: string;
  readonly initials: string;
  readonly revenue: number;
  readonly count: number;
  readonly avgTicket: number;
  readonly percentage: number;
}

export interface TopProductEnriched {
  readonly name: string;
  readonly category: string;
  readonly image: string | null;
  readonly sold: number;
  readonly revenue: number;
  readonly profit: number;
  readonly margin: number;
  readonly sharePercent: number;
}

export interface BreakdownSlice {
  readonly key: string;
  readonly label: string;
  readonly amount: number;
  readonly share: number;
  readonly count?: number;
}

export interface AbcProductRow {
  readonly name: string;
  readonly category: string;
  readonly class: 'A' | 'B' | 'C';
  readonly revenue: number;
  readonly quantity: number;
  readonly percentageOfTotal: number;
}

export interface AbcSummary {
  readonly A: { readonly count: number; readonly revenue: number; readonly share: number };
  readonly B: { readonly count: number; readonly revenue: number; readonly share: number };
  readonly C: { readonly count: number; readonly revenue: number; readonly share: number };
}

export interface HeatmapPoint {
  readonly x: string;
  readonly y: number;
}

export interface HeatmapSeriesRow {
  readonly name: string;
  readonly data: HeatmapPoint[];
}

export interface HeatmapSummary {
  readonly series: HeatmapSeriesRow[];
  readonly maxValue: number;
  readonly peakDay: string | null;
  readonly peakHour: string | null;
  readonly peakRevenue: number;
  readonly peakWindowLabel: string | null;
}

export interface OperationalMetrics {
  readonly totalDiscounts: number;
  readonly cancelledCount: number;
  readonly cancelledAmount: number;
}

const WEEKDAYS_CANONICAL = [
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
  'Domingo',
] as const;

const JS_DAY_TO_CANONICAL = [6, 0, 1, 2, 3, 4, 5] as const; // JS 0=Sun -> index 6

const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

export function parseReportTimestamp(raw: unknown): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;
  if (Array.isArray(raw) && raw.length >= 3) {
    const [y, m, d, h = 0, min = 0, s = 0] = raw.map(Number);
    const dt = new Date(y, m - 1, d, h, min, s);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  if (typeof raw === 'string') {
    const dt = new Date(raw);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  return null;
}

export function isSaleCancelled(sale: Sale): boolean {
  const status = (sale.status || '').toLowerCase();
  return status === 'cancelled' || status === 'anulada' || status === 'cancelada';
}

/**
 * Filters cached backend sales to the exact [desde, hasta] window returned by GET /api/reportes.
 */
export function filterSalesByReportWindow(
  allSales: readonly Sale[],
  report: ReporteVentas | null
): Sale[] {
  if (!allSales.length) return [];
  const start = parseReportTimestamp(report?.desde);
  const end = parseReportTimestamp(report?.hasta);
  if (!start || !end) return [...allSales];

  const startMs = start.getTime();
  const endMs = end.getTime();
  return allSales.filter((sale) => {
    const dt = parseReportTimestamp(sale.date);
    if (!dt) return false;
    const ms = dt.getTime();
    return ms >= startMs && ms <= endMs;
  });
}

/**
 * Scales daily revenue points using the real net margin ratio of the active report period
 * instead of a hardcoded 30% assumption.
 */
export function computeRealProfitSeries(
  revenues: readonly number[],
  totalRevenue: number,
  totalProfit: number
): number[] {
  const ratio =
    totalRevenue > 0 && Number.isFinite(totalProfit)
      ? Math.max(0, Math.min(1, totalProfit / totalRevenue))
      : 0;
  return revenues.map((rev) => round2(Math.max(0, rev || 0) * ratio));
}

/**
 * Normalizes backend payment method keys into clean Spanish labels.
 */
export function normalizePaymentMethodLabel(raw: string): string {
  const key = (raw || '').trim().toLowerCase();
  switch (key) {
    case 'cash':
    case 'efectivo':
      return 'Efectivo';
    case 'card':
    case 'tarjeta':
      return 'Tarjeta';
    case 'transfer':
    case 'transferencia':
      return 'Transferencia';
    case 'yape':
      return 'Yape';
    case 'plin':
      return 'Plin';
    default:
      return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'Otros';
  }
}

/**
 * Formats a Date into crisp Spanish label, e.g. "Domingo, 27 dic. 2026".
 */
export function formatSpanishDate(date: Date): string {
  const raw = new Intl.DateTimeFormat('es-PE', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : '';
}

/**
 * Resolves operational metrics (discounts, cancelled sales count & amount) using backend fields first
 * and falling back to period-filtered real sales if an older backend build omits them.
 */
export function resolveOperationalMetrics(
  report: ReporteVentas | null,
  periodSales: readonly Sale[]
): OperationalMetrics {
  const validSales = periodSales.filter((s) => !isSaleCancelled(s));
  const cancelledSales = periodSales.filter((s) => isSaleCancelled(s));

  const fallbackDiscounts = round2(
    validSales.reduce((sum, s) => sum + Math.max(0, Number(s.discount || 0)), 0)
  );
  const fallbackCancelledCount = cancelledSales.length;
  const fallbackCancelledAmount = round2(
    cancelledSales.reduce((sum, s) => sum + Math.max(0, Number(s.total || 0)), 0)
  );

  const totalDiscounts =
    typeof report?.totalDescuentos === 'number' ? round2(report.totalDescuentos) : fallbackDiscounts;
  const cancelledCount =
    typeof report?.ventasAnuladas === 'number' ? report.ventasAnuladas : fallbackCancelledCount;
  const cancelledAmount =
    typeof report?.montoAnuladas === 'number'
      ? round2(report.montoAnuladas)
      : fallbackCancelledAmount;

  return { totalDiscounts, cancelledCount, cancelledAmount };
}

/**
 * Builds ranked category breakdown from backend ventasPorCategoria.
 */
export function buildCategoryBreakdown(report: ReporteVentas | null): BreakdownSlice[] {
  const map = report?.ventasPorCategoria || {};
  const entries = Object.entries(map)
    .map(([key, val]) => ({ key, amount: round2(Number(val || 0)) }))
    .filter((item) => item.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  const total = entries.reduce((sum, item) => sum + item.amount, 0);
  if (total <= 0) return [];

  return entries.map((item) => ({
    key: item.key,
    label: item.key,
    amount: item.amount,
    share: round2((item.amount / total) * 100),
  }));
}

/**
 * Builds ranked payment method breakdown, preferring backend ventasPorMetodoPago and falling back
 * to real period sales from SalesService if backend returns empty.
 */
export function buildPaymentBreakdown(
  report: ReporteVentas | null,
  periodSales: readonly Sale[]
): BreakdownSlice[] {
  const validSales = periodSales.filter((s) => !isSaleCancelled(s));
  const countsByLabel = new Map<string, number>();
  const salesTotalsByLabel = new Map<string, number>();

  for (const sale of validSales) {
    const label = normalizePaymentMethodLabel(sale.paymentMethod || 'otros');
    countsByLabel.set(label, (countsByLabel.get(label) ?? 0) + 1);
    salesTotalsByLabel.set(label, round2((salesTotalsByLabel.get(label) ?? 0) + Number(sale.total || 0)));
  }

  const backendMap = report?.ventasPorMetodoPago || {};
  const backendTotalsByLabel = new Map<string, number>();
  for (const [rawKey, rawVal] of Object.entries(backendMap)) {
    const amount = round2(Number(rawVal || 0));
    if (amount <= 0) continue;
    const label = normalizePaymentMethodLabel(rawKey);
    backendTotalsByLabel.set(label, round2((backendTotalsByLabel.get(label) ?? 0) + amount));
  }

  const sourceMap = backendTotalsByLabel.size > 0 ? backendTotalsByLabel : salesTotalsByLabel;
  const entries = Array.from(sourceMap.entries())
    .map(([label, amount]) => ({
      key: label.toLowerCase(),
      label,
      amount: round2(amount),
      count: countsByLabel.get(label),
    }))
    .filter((item) => item.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  const total = entries.reduce((sum, item) => sum + item.amount, 0);
  if (total <= 0) return [];

  return entries.map((item) => ({
    ...item,
    share: round2((item.amount / total) * 100),
  }));
}

/**
 * Normalizes known fair city names so Spanish accents are consistent regardless of backend string.
 */
export function normalizeFairCityName(raw: string | undefined, fallback: string): string {
  const clean = (raw || '').trim();
  if (!clean) return fallback;
  if (clean.toLowerCase() === 'paucara') return 'Paucará';
  return clean;
}

/**
 * Finds the highest-revenue day in ventasPorDia for the executive trend callout.
 */
export function findBestSalesDay(
  ventasPorDia: Record<string, number> | undefined
): BestSalesDay | null {
  if (!ventasPorDia) return null;
  let bestDay: string | null = null;
  let bestRevenue = 0;
  for (const [day, rawVal] of Object.entries(ventasPorDia)) {
    const rev = round2(Number(rawVal || 0));
    if (rev > bestRevenue) {
      bestRevenue = rev;
      bestDay = day;
    }
  }
  return bestDay && bestRevenue > 0 ? { day: bestDay, revenue: bestRevenue } : null;
}

/**
 * Sorts enriched top products by revenue, net margin %, or units sold.
 */
export function sortTopProducts(
  items: readonly TopProductEnriched[],
  sortBy: TopProductSortKey
): TopProductEnriched[] {
  const copy = [...items];
  switch (sortBy) {
    case 'margin':
      return copy.sort((a, b) => b.margin - a.margin || b.revenue - a.revenue);
    case 'units':
      return copy.sort((a, b) => b.sold - a.sold || b.revenue - a.revenue);
    case 'revenue':
    default:
      return copy.sort((a, b) => b.revenue - a.revenue);
  }
}

/**
 * Enriches backend topProductos with real catalog thumbnails from ProductService and real S/ profit.
 */
export function enrichTopProducts(
  report: ReporteVentas | null,
  products: readonly Product[]
): TopProductEnriched[] {
  const list = report?.topProductos || [];
  if (!list.length) return [];

  const imageByName = new Map<string, string>();
  for (const p of products) {
    const key = (p.name || '').trim().toLowerCase();
    const img = p.image;
    if (key && img) {
      imageByName.set(key, img);
    }
  }

  const maxRev = Math.max(...list.map((p) => Number(p.ingresos || 0)), 1);
  return list.slice(0, 7).map((p) => {
    const revenue = round2(Number(p.ingresos || 0));
    const margin = round2(Number(p.margen || 0));
    const profit = round2((revenue * Math.max(0, Math.min(100, margin))) / 100);
    const image = imageByName.get((p.nombre || '').trim().toLowerCase()) ?? null;

    return {
      name: p.nombre,
      category: p.categoria || 'General',
      image,
      sold: p.unidadesVendidas || 0,
      revenue,
      profit,
      margin,
      sharePercent: Math.round((revenue / maxRev) * 100),
    };
  });
}

/**
 * Computes real calendar days and exact Spanish date until the next Thursday (Acobamba) or Sunday (Paucara) fair.
 */
export function computeNextFairSchedule(
  report: ReporteVentas | null,
  now: Date = new Date()
): NextFairSchedule {
  const rawName = (report?.proximaFeria || '').trim();
  const lower = rawName.toLowerCase();
  const isThursday =
    lower.includes('acobamba') || lower.includes('jueves') || lower.includes('thursday');
  const isSunday =
    lower.includes('paucara') ||
    lower.includes('paucará') ||
    lower.includes('domingo') ||
    lower.includes('sunday');

  const todayDow = now.getDay(); // 0=Sun, 4=Thu
  let targetDow: number;
  if (isThursday) {
    targetDow = 4;
  } else if (isSunday) {
    targetDow = 0;
  } else {
    const diffThu = (4 - todayDow + 7) % 7;
    const diffSun = (0 - todayDow + 7) % 7;
    targetDow = diffThu <= diffSun ? 4 : 0;
  }

  const daysUntil = (targetDow - todayDow + 7) % 7;
  const nextDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysUntil);
  const dayLabel: 'Jueves' | 'Domingo' = targetDow === 4 ? 'Jueves' : 'Domingo';
  const fairCity =
    dayLabel === 'Jueves'
      ? normalizeFairCityName(report?.nombreFeriaJueves, 'Acobamba')
      : normalizeFairCityName(report?.nombreFeriaDomingo, 'Paucará');
  const fairName = `Feria ${fairCity}`;

  const countdownLabel =
    daysUntil === 0 ? 'Hoy' : daysUntil === 1 ? 'Mañana' : `En ${daysUntil} días`;

  const estimatedRevenue = round2(report?.prediccionProximaFeria || 0);
  const hasHistoricalData = estimatedRevenue > 0;
  const otherAvg =
    dayLabel === 'Jueves'
      ? round2(report?.promedioMovilDomingo || 0)
      : round2(report?.promedioMovilJueves || 0);
  const otherCity =
    dayLabel === 'Jueves'
      ? `Domingo · ${normalizeFairCityName(report?.nombreFeriaDomingo, 'Paucará')}`
      : `Jueves · ${normalizeFairCityName(report?.nombreFeriaJueves, 'Acobamba')}`;

  const avgUnitPrice =
    report && report.productosVendidos > 0 && report.ingresosTotales > 0
      ? report.ingresosTotales / report.productosVendidos
      : 65;
  const suggestedUnits =
    estimatedRevenue > 0 ? Math.max(1, Math.round(estimatedRevenue / Math.max(15, avgUnitPrice))) : 0;

  return {
    dayLabel,
    fairName,
    daysUntil,
    countdownLabel,
    nextDate,
    formattedDateEs: formatSpanishDate(nextDate),
    estimatedRevenue,
    hasHistoricalData,
    referenceFairName: otherCity,
    referenceFairAverage: otherAvg,
    trend: report?.tendenciaProximaFeria || 'Estable',
    confidence: report?.confianzaProximaFeria || 'Baja',
    suggestedUnits,
  };
}

/**
 * Maps weekday strings in Spanish/English (with or without accents/case) to 0 (Monday) .. 6 (Sunday).
 */
export function normalizeWeekdayIndex(raw: string): number {
  const clean = (raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (clean.startsWith('lun') || clean.startsWith('mon')) return 0;
  if (clean.startsWith('mar') || clean.startsWith('tue')) return 1;
  if (clean.startsWith('mie') || clean.startsWith('wed')) return 2;
  if (clean.startsWith('jue') || clean.startsWith('thu')) return 3;
  if (clean.startsWith('vie') || clean.startsWith('fri')) return 4;
  if (clean.startsWith('sab') || clean.startsWith('sat')) return 5;
  if (clean.startsWith('dom') || clean.startsWith('sun')) return 6;
  return -1;
}

/**
 * Builds a normalized weekday-by-hour matrix using backend ventasPorHora (or real period sales fallback),
 * expanding the hour span automatically so evening/early sales are never dropped.
 */
export function buildHeatmapMatrix(
  ventasPorHora: readonly { diaSemana: string; hora: number; cantidadVentas: number; ingresos: number }[] = [],
  periodSales: readonly Sale[] = []
): HeatmapSummary {
  const revenueGrid = new Map<string, number>();
  let minHour = 8;
  let maxHour = 20;

  if (ventasPorHora.length > 0) {
    for (const entry of ventasPorHora) {
      const dayIdx = normalizeWeekdayIndex(entry.diaSemana);
      if (dayIdx < 0 || !Number.isFinite(entry.hora)) continue;
      const hour = Math.max(0, Math.min(23, Math.trunc(entry.hora)));
      const amount = Number(entry.ingresos || 0);
      if (amount > 0) {
        minHour = Math.min(minHour, hour);
        maxHour = Math.max(maxHour, hour);
      }
      const key = `${dayIdx}-${hour}`;
      revenueGrid.set(key, round2((revenueGrid.get(key) ?? 0) + amount));
    }
  } else {
    const validSales = periodSales.filter((s) => !isSaleCancelled(s));
    for (const sale of validSales) {
      const dt = parseReportTimestamp(sale.date);
      if (!dt) continue;
      const dayIdx = JS_DAY_TO_CANONICAL[dt.getDay()];
      const hour = dt.getHours();
      const amount = Number(sale.total || 0);
      if (amount > 0) {
        minHour = Math.min(minHour, hour);
        maxHour = Math.max(maxHour, hour);
      }
      const key = `${dayIdx}-${hour}`;
      revenueGrid.set(key, round2((revenueGrid.get(key) ?? 0) + amount));
    }
  }

  const hours: number[] = [];
  for (let h = minHour; h <= maxHour; h++) {
    hours.push(h);
  }

  let maxValue = 0;
  let peakDay: string | null = null;
  let peakHour: string | null = null;

  let morningRev = 0;
  let afternoonRev = 0;
  let eveningRev = 0;

  const series: HeatmapSeriesRow[] = WEEKDAYS_CANONICAL.map((dayName, dayIdx) => {
    const data: HeatmapPoint[] = hours.map((hour) => {
      const value = revenueGrid.get(`${dayIdx}-${hour}`) ?? 0;
      const hourLabel = `${String(hour).padStart(2, '0')}:00`;
      if (value > 0) {
        if (hour < 12) morningRev += value;
        else if (hour < 18) afternoonRev += value;
        else eveningRev += value;
      }
      if (value > maxValue) {
        maxValue = value;
        peakDay = dayName;
        peakHour = hourLabel;
      }
      return { x: hourLabel, y: value };
    });
    return { name: dayName, data };
  });

  let peakWindowLabel: string | null = null;
  const maxWindow = Math.max(morningRev, afternoonRev, eveningRev);
  if (maxWindow > 0) {
    if (maxWindow === morningRev) peakWindowLabel = 'Mañana (08:00–12:00)';
    else if (maxWindow === afternoonRev) peakWindowLabel = 'Tarde (12:00–18:00)';
    else peakWindowLabel = 'Noche (18:00+)';
  }

  return {
    series,
    maxValue: round2(maxValue),
    peakDay,
    peakHour,
    peakRevenue: round2(maxValue),
    peakWindowLabel,
  };
}

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'DR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

/**
 * Combines period-accurate backend vendor metrics with active system users so zero-sale teammates
 * still appear without breaking today/custom period boundaries or counting cancelled sales.
 */
export function mergeVendorsPerformance(
  backendVendors: readonly {
    nombre: string;
    totalVentas: number;
    totalIngresos: number;
    ticketPromedio: number;
    participacion: number;
  }[] = [],
  systemUsers: readonly UserDTO[] = []
): VendorRankingItem[] {
  const byKey = new Map<string, VendorRankingItem>();
  const totalRevenue = backendVendors.reduce((sum, v) => sum + (v.totalIngresos || 0), 0);

  for (const v of backendVendors) {
    const name = (v.nombre || 'Sistema').trim();
    const key = name.toLowerCase();
    const revenue = round2(v.totalIngresos || 0);
    const count = v.totalVentas || 0;
    const avgTicket = count > 0 ? round2(v.ticketPromedio || revenue / count) : 0;
    const percentage =
      totalRevenue > 0 ? round2(v.participacion || (revenue / totalRevenue) * 100) : 0;

    byKey.set(key, { name, initials: getInitials(name), revenue, count, avgTicket, percentage });
  }

  for (const user of systemUsers) {
    const name = (user.nombre || user.email || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (!byKey.has(key)) {
      byKey.set(key, {
        name,
        initials: getInitials(name),
        revenue: 0,
        count: 0,
        avgTicket: 0,
        percentage: 0,
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    if (b.revenue !== a.revenue) return b.revenue - a.revenue;
    return a.name.localeCompare(b.name, 'es');
  });
}

/**
 * Builds unified Pareto ABC rows and class totals from the backend report.
 */
export function buildAbcBreakdown(report: ReporteVentas | null): {
  readonly rows: AbcProductRow[];
  readonly summary: AbcSummary;
} {
  if (!report) {
    return {
      rows: [],
      summary: {
        A: { count: 0, revenue: 0, share: 0 },
        B: { count: 0, revenue: 0, share: 0 },
        C: { count: 0, revenue: 0, share: 0 },
      },
    };
  }

  const mapClass = (
    list: ReporteVentas['productosA'] | undefined,
    cls: 'A' | 'B' | 'C'
  ): AbcProductRow[] =>
    (list || []).map((p) => ({
      name: p.nombre,
      category: p.categoria || 'General',
      class: cls,
      revenue: round2(p.ingresos || 0),
      quantity: p.unidades || 0,
      percentageOfTotal: round2(p.porcentajeDelTotal || 0),
    }));

  const rowsA = mapClass(report.productosA, 'A');
  const rowsB = mapClass(report.productosB, 'B');
  const rowsC = mapClass(report.productosC, 'C');

  const revA = round2(rowsA.reduce((s, r) => s + r.revenue, 0));
  const revB = round2(rowsB.reduce((s, r) => s + r.revenue, 0));
  const revC = round2(rowsC.reduce((s, r) => s + r.revenue, 0));
  const totalRev = Math.max(report.ingresosTotales || 0, revA + revB + revC);

  return {
    rows: [...rowsA, ...rowsB, ...rowsC].sort((a, b) => b.revenue - a.revenue),
    summary: {
      A: { count: rowsA.length, revenue: revA, share: totalRev > 0 ? round2((revA / totalRev) * 100) : 0 },
      B: { count: rowsB.length, revenue: revB, share: totalRev > 0 ? round2((revB / totalRev) * 100) : 0 },
      C: { count: rowsC.length, revenue: revC, share: totalRev > 0 ? round2((revC / totalRev) * 100) : 0 },
    },
  };
}

/**
 * Builds accounting-ready numeric Excel/CSV/PDF datasets (true numeric cells for SUM/formulas).
 */
export function buildReportsExportSections(
  report: ReporteVentas | null,
  vendors: readonly VendorRankingItem[],
  payments: readonly BreakdownSlice[] = [],
  operational: OperationalMetrics = { totalDiscounts: 0, cancelledCount: 0, cancelledAmount: 0 },
  now: Date = new Date()
): Record<string, Record<string, unknown>[]> {
  if (!report) return {};

  const marginPercent =
    report.ingresosTotales > 0
      ? round2((report.gananciaNeta / report.ingresosTotales) * 100)
      : 0;
  const costOfGoods = round2(Math.max(0, (report.ingresosTotales || 0) - (report.gananciaNeta || 0)));
  const abc = buildAbcBreakdown(report);
  const fair = computeNextFairSchedule(report, now);

  const resumenEjecutivo = [
    { Métrica: 'Ingresos Totales (S/)', Valor: round2(report.ingresosTotales || 0) },
    { Métrica: 'Costo Mercadería (S/)', Valor: costOfGoods },
    { Métrica: 'Ganancia Neta (S/)', Valor: round2(report.gananciaNeta || 0) },
    { Métrica: 'Margen Neto (%)', Valor: marginPercent },
    { Métrica: 'Ticket Promedio (S/)', Valor: round2(report.ticketPromedio || 0) },
    { Métrica: 'Total Ventas Válidas', Valor: report.totalVentas || 0 },
    { Métrica: 'Unidades Vendidas', Valor: report.productosVendidos || 0 },
    { Métrica: 'Descuentos Otorgados (S/)', Valor: operational.totalDiscounts },
    { Métrica: 'Ventas Anuladas', Valor: operational.cancelledCount },
    { Métrica: 'Crecimiento Semanal (%)', Valor: round2(report.crecimientoSemanal || 0) },
  ];

  const canales = [
    {
      Canal: 'Ferias',
      'Ingresos (S/)': round2(report.ventasFerias || 0),
      'Ganancia (S/)': round2(report.gananciaFerias || 0),
    },
    {
      Canal: 'Tienda',
      'Ingresos (S/)': round2(report.ventasTienda || 0),
      'Ganancia (S/)': round2(report.gananciaTienda || 0),
    },
  ];

  const metodosPago = payments.map((p) => ({
    Método: p.label,
    'Ingresos (S/)': p.amount,
    'Participación (%)': p.share,
    Operaciones: p.count ?? 0,
  }));

  const topProductos = (report.topProductos || []).map((p, idx) => ({
    '#': idx + 1,
    Producto: p.nombre,
    Categoría: p.categoria || 'General',
    Unidades: p.unidadesVendidas || 0,
    'Ingresos (S/)': round2(p.ingresos || 0),
    'Margen (%)': round2(p.margen || 0),
  }));

  const analisisABC = abc.rows.map((p) => ({
    Producto: p.name,
    Categoría: p.category,
    Clase: p.class,
    Unidades: p.quantity,
    'Ingresos (S/)': p.revenue,
    'Participación (%)': p.percentageOfTotal,
  }));

  const equipoVendedores = vendors.map((v, idx) => ({
    '#': idx + 1,
    Vendedor: v.name,
    Ventas: v.count,
    'Ingresos (S/)': v.revenue,
    'Ticket Prom. (S/)': v.avgTicket,
    'Participación (%)': v.percentage,
  }));

  const prediccion = [
    {
      'Próxima Feria': fair.fairName,
      Día: fair.dayLabel,
      CuentaRegresiva: fair.countdownLabel,
      Fecha: fair.formattedDateEs,
      'Ingreso Estimado (S/)': fair.estimatedRevenue,
      Tendencia: fair.trend,
      'Unidades Sugeridas': fair.suggestedUnits,
      Confianza: fair.confidence,
    },
  ];

  return {
    'Resumen Ejecutivo': resumenEjecutivo,
    'Ferias vs Tienda': canales,
    'Métodos de Pago': metodosPago,
    'Top Productos': topProductos,
    'Análisis ABC': analisisABC,
    Vendedores: equipoVendedores,
    'Predicción Feria': prediccion,
  };
}
