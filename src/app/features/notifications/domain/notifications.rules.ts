import { Notification } from '../../../core/services/notification.service';

export type NotificationFilterTab = 'all' | 'unread' | 'critical' | 'stock' | 'sales' | 'goals';

export interface NotificationDateGroup {
  readonly label: string;
  readonly items: readonly Notification[];
}

export interface NotificationCounts {
  readonly total: number;
  readonly unread: number;
  readonly critical: number;
  readonly stock: number;
  readonly sales: number;
  readonly goals: number;
  readonly read: number;
}

/**
 * Purges duplicate notifications (by dedupeKey or by identical title+message for legacy items),
 * keeping the newest entry first. Cleans historical 99+ localStorage pileups on hydration.
 */
export function deduplicateNotifications(items: readonly Notification[]): Notification[] {
  const sorted = [...items].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  const seenKeys = new Set<string>();
  const seenSignatures = new Set<string>();
  const result: Notification[] = [];

  for (const item of sorted) {
    if (item.dedupeKey) {
      if (seenKeys.has(item.dedupeKey)) continue;
      seenKeys.add(item.dedupeKey);
    } else {
      const signature = `${item.category}|${item.title.trim().toLowerCase()}|${item.message.trim().toLowerCase()}`;
      if (seenSignatures.has(signature)) continue;
      seenSignatures.add(signature);
    }
    result.push(item);
    if (result.length >= 60) break;
  }

  return result;
}

export function computeNotificationCounts(items: readonly Notification[]): NotificationCounts {
  let unread = 0;
  let critical = 0;
  let stock = 0;
  let sales = 0;
  let goals = 0;

  for (const n of items) {
    if (!n.read) unread++;
    if (n.priority === 'critical' || n.priority === 'important') critical++;
    if (n.category === 'stock') stock++;
    else if (n.category === 'sales') sales++;
    else if (n.category === 'goals') goals++;
  }

  return {
    total: items.length,
    unread,
    critical,
    stock,
    sales,
    goals,
    read: items.length - unread,
  };
}

export function filterNotifications(
  items: readonly Notification[],
  tab: NotificationFilterTab,
  query = ''
): Notification[] {
  const cleanQuery = query
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  return items.filter((n) => {
    if (tab === 'unread' && n.read) return false;
    if (tab === 'critical' && n.priority !== 'critical' && n.priority !== 'important') return false;
    if (tab === 'stock' && n.category !== 'stock') return false;
    if (tab === 'sales' && n.category !== 'sales') return false;
    if (tab === 'goals' && n.category !== 'goals') return false;

    if (!cleanQuery) return true;

    const haystack = `${n.title} ${n.message} ${n.actionLabel || ''}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return haystack.includes(cleanQuery);
  });
}

export function groupNotificationsByDate(
  items: readonly Notification[],
  now: Date = new Date()
): NotificationDateGroup[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const weekAgo = new Date(today);
  weekAgo.setDate(today.getDate() - 7);

  const todayItems: Notification[] = [];
  const yesterdayItems: Notification[] = [];
  const weekItems: Notification[] = [];
  const olderItems: Notification[] = [];

  for (const n of items) {
    const ts = n.timestamp instanceof Date ? n.timestamp : new Date(n.timestamp);
    if (ts >= today) todayItems.push(n);
    else if (ts >= yesterday) yesterdayItems.push(n);
    else if (ts >= weekAgo) weekItems.push(n);
    else olderItems.push(n);
  }

  const groups: NotificationDateGroup[] = [];
  if (todayItems.length) groups.push({ label: 'Hoy', items: todayItems });
  if (yesterdayItems.length) groups.push({ label: 'Ayer', items: yesterdayItems });
  if (weekItems.length) groups.push({ label: 'Esta semana', items: weekItems });
  if (olderItems.length) groups.push({ label: 'Anteriores', items: olderItems });
  return groups;
}

export function formatRelativeNotificationTime(timestamp: Date | string, now: Date = new Date()): string {
  const ts = timestamp instanceof Date ? timestamp : new Date(timestamp);
  if (Number.isNaN(ts.getTime())) return '';

  const diffMs = Math.max(0, now.getTime() - ts.getTime());
  const minutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(diffMs / 3_600_000);
  const days = Math.floor(diffMs / 86_400_000);

  if (minutes < 1) return 'Ahora';
  if (minutes < 60) return `Hace ${minutes}m`;
  if (hours < 24) return `Hace ${hours}h`;
  if (days < 7) return `Hace ${days}d`;

  return ts.toLocaleDateString('es-PE', { day: 'numeric', month: 'short' });
}
