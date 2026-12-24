/**
 * Timezone-safe local date formatting utilities.
 * Prevents UTC midnight drift (e.g., Peru UTC-5 shifting early-morning sales to the previous day).
 */

export type DatePeriod = 'today' | 'week' | 'month' | 'all';

export interface LocalDateRange {
  desde?: string;
  hasta?: string;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/**
 * Formats a Date as local YYYY-MM-DD without UTC conversion.
 */
export function toLocalDateString(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * Formats a Date as local YYYY-MM-DDTHH:mm:ss without UTC conversion.
 */
export function toLocalISOString(date: Date): string {
  return `${toLocalDateString(date)}T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

/**
 * Computes inclusive local ISO bounds (`desde` / `hasta`) for standard reporting periods.
 * Week starts on Monday (ISO week convention).
 */
export function getPeriodDateRange(period: DatePeriod, now: Date = new Date()): LocalDateRange {
  if (period === 'all') {
    return {};
  }

  if (period === 'today') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return { desde: toLocalISOString(start), hasta: toLocalISOString(end) };
  }

  if (period === 'week') {
    const start = new Date(now);
    const offsetToMonday = now.getDay() === 0 ? -6 : 1 - now.getDay();
    start.setDate(now.getDate() + offsetToMonday);
    start.setHours(0, 0, 0, 0);

    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);
    return { desde: toLocalISOString(start), hasta: toLocalISOString(end) };
  }

  // month
  const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  return { desde: toLocalISOString(start), hasta: toLocalISOString(end) };
}
