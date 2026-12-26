import { describe, it, expect } from 'vitest';
import { Notification } from '../../../core/services/notification.service';
import {
  computeNotificationCounts,
  deduplicateNotifications,
  filterNotifications,
  formatRelativeNotificationTime,
  groupNotificationsByDate,
} from './notifications.rules';

const now = new Date('2026-12-25T18:00:00');

const makeNotif = (overrides: Partial<Notification>): Notification => ({
  id: 'n1',
  type: 'info',
  priority: 'info',
  category: 'system',
  title: 'Alerta',
  message: 'Detalle',
  timestamp: now,
  read: false,
  ...overrides,
});

describe('notifications.rules', () => {
  it('purges duplicate legacy and keyed notifications keeping the newest entry', () => {
    const items: Notification[] = [
      makeNotif({ id: 'old-key', dedupeKey: 'live-low-stock', message: '3 prendas', timestamp: new Date('2026-12-25T10:00:00') }),
      makeNotif({ id: 'new-key', dedupeKey: 'live-low-stock', message: '4 prendas', timestamp: new Date('2026-12-25T15:00:00') }),
      makeNotif({ id: 'old-leg', category: 'stock', title: 'Stock bajo', message: 'Polo M', timestamp: new Date('2026-12-24T09:00:00') }),
      makeNotif({ id: 'new-leg', category: 'stock', title: 'Stock bajo', message: 'Polo M', timestamp: new Date('2026-12-25T12:00:00') }),
    ];

    const cleaned = deduplicateNotifications(items);
    expect(cleaned.map((n) => n.id)).toEqual(['new-key', 'new-leg']);
  });

  it('computes category, unread, and critical counts accurately', () => {
    const list = [
      makeNotif({ id: '1', category: 'stock', priority: 'critical', read: false }),
      makeNotif({ id: '2', category: 'sales', priority: 'info', read: true }),
      makeNotif({ id: '3', category: 'goals', priority: 'important', read: false }),
    ];

    const counts = computeNotificationCounts(list);
    expect(counts).toEqual({
      total: 3,
      unread: 2,
      critical: 2,
      stock: 1,
      sales: 1,
      goals: 1,
      read: 1,
    });
  });

  it('filters by tab and accent-insensitive query and groups by date buckets', () => {
    const list = [
      makeNotif({ id: 'today', category: 'stock', title: 'Pantalón agotado', timestamp: new Date('2026-12-25T17:30:00') }),
      makeNotif({ id: 'yest', category: 'goals', title: 'Meta alcanzada', read: true, timestamp: new Date('2026-12-24T12:00:00') }),
    ];

    expect(filterNotifications(list, 'stock', 'pantalon').map((n) => n.id)).toEqual(['today']);
    expect(filterNotifications(list, 'unread').map((n) => n.id)).toEqual(['today']);
    expect(groupNotificationsByDate(list, now).map((g) => g.label)).toEqual(['Hoy', 'Ayer']);
    expect(formatRelativeNotificationTime(new Date('2026-12-25T17:55:00'), now)).toBe('Hace 5m');
  });
});
