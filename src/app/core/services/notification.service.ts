import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiService } from './api.service';
import { LoggerService } from './logger.service';
import {
  deduplicateNotifications,
  groupNotificationsByDate,
} from '../../features/notifications/domain/notifications.rules';

export type NotificationType = 'info' | 'success' | 'warning' | 'error';
export type NotificationPriority = 'critical' | 'important' | 'info';
export type NotificationCategory = 'stock' | 'sales' | 'goals' | 'system';

export interface Notification {
  id: string;
  type: NotificationType;
  priority: NotificationPriority;
  category: NotificationCategory;
  title: string;
  message: string;
  timestamp: Date;
  read: boolean;
  icon?: string;
  actionLabel?: string;
  actionRoute?: string;
  /** Persistent key for upsert deduplication */
  dedupeKey?: string;
}

interface BackendNotificacionDto {
  id: string;
  type?: string;
  priority?: string;
  category?: string;
  title?: string;
  message?: string;
  icon?: string | null;
  actionLabel?: string | null;
  actionRoute?: string | null;
  dedupeKey?: string | null;
  read?: boolean;
  createdAt?: string | number[] | null;
}

const LEGACY_STORAGE_KEY = 'denraf-notifications';
const MAX_STORED_NOTIFICATIONS = 60;
const RECONNECT_DELAYS_MS = [3000, 6000, 15000, 30000];

@Injectable({
  providedIn: 'root',
})
export class NotificationService {
  private readonly api = inject(ApiService, { optional: true });
  private readonly logger = inject(LoggerService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly notifications = signal<Notification[]>([]);
  private readonly streamConnected = signal<boolean>(false);
  private readonly latestEvent = signal<Notification | null>(null);

  private activeUserId: string | null = null;
  private activeToken: string | null = null;
  private streamAbort: AbortController | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;

  // ─── Computed signals ──────────────────────────────────────
  readonly allNotifications = computed(() => this.notifications());
  readonly unreadNotifications = computed(() => this.notifications().filter((n) => !n.read));
  readonly unreadCount = computed(() => this.unreadNotifications().length);
  readonly recentNotifications = computed(() => this.notifications().slice(0, 20));
  readonly groupedNotifications = computed(() => groupNotificationsByDate(this.notifications()));
  readonly criticalNotifications = computed(() =>
    this.notifications().filter((n) => n.priority === 'critical' || n.priority === 'important')
  );
  readonly isRealtimeConnected = this.streamConnected.asReadonly();
  /** Emits each incoming SSE event from backend so views like Dashboard stay live across devices */
  readonly latestRealtimeEvent = this.latestEvent.asReadonly();

  constructor() {
    this.destroyRef.onDestroy(() => this.disconnectRealtime());
  }

  /** Connects to backend REST + SSE push stream for the authenticated user */
  connectRealtime(userId: string, token: string): void {
    if (!userId || !token) {
      this.disconnectRealtime();
      return;
    }
    if (this.activeUserId === userId && this.activeToken === token && this.streamAbort) {
      return;
    }

    this.disconnectRealtime();
    this.purgeLegacyStorage(userId);

    this.activeUserId = userId;
    this.activeToken = token;
    this.reconnectAttempt = 0;

    void this.fetchFromBackend();
    this.openSseStream();
  }

  /** Disconnects active SSE stream and clears in-memory alerts on logout */
  disconnectRealtime(): void {
    this.activeUserId = null;
    this.activeToken = null;
    this.streamConnected.set(false);
    this.latestEvent.set(null);
    this.clearReconnectTimer();
    if (this.streamAbort) {
      this.streamAbort.abort();
      this.streamAbort = null;
    }
    this.notifications.set([]);
  }

  /** Backwards-compatible helper used when only userId scope changes */
  syncUserScope(userId: string | null): void {
    if (!userId) {
      this.disconnectRealtime();
    }
  }

  async refresh(): Promise<void> {
    if (!this.activeUserId) return;
    await this.fetchFromBackend();
  }

  getByCategory(category: NotificationCategory): Notification[] {
    return this.notifications().filter((n) => n.category === category);
  }

  // ─── Local / fallback add (used by persistent toasts) ──────
  add(notification: Omit<Notification, 'id' | 'timestamp' | 'read'>): string | null {
    const incoming: Notification = {
      ...notification,
      id: this.generateId(),
      timestamp: new Date(),
      read: false,
    };
    this.upsertIncoming(incoming);
    return incoming.id;
  }

  success(
    title: string,
    message: string,
    options?: {
      actionLabel?: string;
      actionRoute?: string;
      category?: NotificationCategory;
      dedupeKey?: string;
    }
  ) {
    return this.add({
      type: 'success',
      priority: 'info',
      category: options?.category || 'system',
      title,
      message,
      icon: 'check_circle',
      actionLabel: options?.actionLabel,
      actionRoute: options?.actionRoute,
      dedupeKey: options?.dedupeKey,
    });
  }

  info(
    title: string,
    message: string,
    options?: {
      actionLabel?: string;
      actionRoute?: string;
      category?: NotificationCategory;
      dedupeKey?: string;
    }
  ) {
    return this.add({
      type: 'info',
      priority: 'info',
      category: options?.category || 'system',
      title,
      message,
      icon: 'info',
      actionLabel: options?.actionLabel,
      actionRoute: options?.actionRoute,
      dedupeKey: options?.dedupeKey,
    });
  }

  warning(
    title: string,
    message: string,
    options?: {
      actionLabel?: string;
      actionRoute?: string;
      category?: NotificationCategory;
      priority?: NotificationPriority;
      dedupeKey?: string;
    }
  ) {
    return this.add({
      type: 'warning',
      priority: options?.priority || 'important',
      category: options?.category || 'system',
      title,
      message,
      icon: 'warning',
      actionLabel: options?.actionLabel,
      actionRoute: options?.actionRoute,
      dedupeKey: options?.dedupeKey,
    });
  }

  error(
    title: string,
    message: string,
    options?: {
      actionLabel?: string;
      actionRoute?: string;
      category?: NotificationCategory;
      dedupeKey?: string;
    }
  ) {
    return this.add({
      type: 'error',
      priority: 'critical',
      category: options?.category || 'system',
      title,
      message,
      icon: 'error',
      actionLabel: options?.actionLabel,
      actionRoute: options?.actionRoute,
      dedupeKey: options?.dedupeKey,
    });
  }

  // ─── Actions (optimistic UI + real backend persistence) ────
  markAsRead(id: string): void {
    this.notifications.update((current) =>
      current.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
    if (this.canPersistRemote(id)) {
      this.api!.patch(`notificaciones/${id}/read?read=true`, {}).subscribe({ error: () => {} });
    }
  }

  toggleRead(id: string): void {
    let nextRead = true;
    this.notifications.update((current) =>
      current.map((n) => {
        if (n.id !== id) return n;
        nextRead = !n.read;
        return { ...n, read: nextRead };
      })
    );
    if (this.canPersistRemote(id)) {
      this.api!.patch(`notificaciones/${id}/read?read=${nextRead}`, {}).subscribe({ error: () => {} });
    }
  }

  markAllAsRead(): void {
    this.notifications.update((current) => current.map((n) => ({ ...n, read: true })));
    if (this.api && this.activeUserId) {
      this.api.patch('notificaciones/read-all', {}).subscribe({ error: () => {} });
    }
  }

  remove(id: string): void {
    this.notifications.update((current) => current.filter((n) => n.id !== id));
    if (this.canPersistRemote(id)) {
      this.api!.delete(`notificaciones/${id}`).subscribe({ error: () => {} });
    }
  }

  clearRead(): void {
    this.notifications.update((current) => current.filter((n) => !n.read));
    if (this.api && this.activeUserId) {
      this.api.delete('notificaciones/read').subscribe({ error: () => {} });
    }
  }

  clearAll(): void {
    this.notifications.set([]);
    if (this.api && this.activeUserId) {
      this.api.delete('notificaciones').subscribe({ error: () => {} });
    }
  }

  // ─── Backend REST + Authenticated SSE Stream ───────────────
  private async fetchFromBackend(): Promise<void> {
    if (!this.api || !this.activeUserId) return;
    try {
      const dtos = await firstValueFrom(this.api.get<BackendNotificacionDto[]>('notificaciones'));
      if (!this.activeUserId) return; // Logged out while request was in flight
      const mapped = (Array.isArray(dtos) ? dtos : []).map((dto) => this.mapDto(dto));
      this.notifications.set(deduplicateNotifications(mapped).slice(0, MAX_STORED_NOTIFICATIONS));
    } catch (error) {
      this.logger.warn('No se pudieron cargar notificaciones del backend:', error);
    }
  }

  private openSseStream(): void {
    if (typeof fetch !== 'function' || !this.activeToken || !this.activeUserId) {
      return;
    }

    const controller = new AbortController();
    this.streamAbort = controller;
    const url = `${environment.apiUrl}/notificaciones/stream`;
    const token = this.activeToken;

    void (async () => {
      try {
        const response = await fetch(url, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'text/event-stream',
          },
          signal: controller.signal,
        });

        if (!response.ok || !response.body) {
          throw new Error(`SSE HTTP ${response.status}`);
        }

        this.streamConnected.set(true);
        this.reconnectAttempt = 0;

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!controller.signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split(/\r?\n\r?\n/);
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            this.handleSseFrame(frame);
          }
        }
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        this.logger.debug?.('SSE notificaciones desconectado, reintentando...', err);
      } finally {
        if (this.streamAbort === controller) {
          this.streamAbort = null;
          this.streamConnected.set(false);
          if (this.activeUserId && this.activeToken) {
            this.scheduleReconnect();
          }
        }
      }
    })();
  }

  private handleSseFrame(rawFrame: string): void {
    const lines = rawFrame.split(/\r?\n/);
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const line of lines) {
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (eventName !== 'notification' || dataLines.length === 0) {
      return;
    }

    try {
      const dto = JSON.parse(dataLines.join('\n')) as BackendNotificacionDto;
      const mapped = this.mapDto(dto);
      this.upsertIncoming(mapped);
      this.latestEvent.set(mapped);
    } catch (err) {
      this.logger.warn('Payload SSE invalido:', err);
    }
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    const delay =
      RECONNECT_DELAYS_MS[Math.min(this.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
    this.reconnectAttempt++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.activeUserId && this.activeToken) {
        void this.fetchFromBackend();
        this.openSseStream();
      }
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private upsertIncoming(incoming: Notification): void {
    this.notifications.update((current) => {
      const filtered = current.filter(
        (n) =>
          n.id !== incoming.id &&
          !(incoming.dedupeKey && n.dedupeKey && n.dedupeKey === incoming.dedupeKey)
      );
      return [incoming, ...filtered].slice(0, MAX_STORED_NOTIFICATIONS);
    });
  }

  private mapDto(dto: BackendNotificacionDto): Notification {
    return {
      id: String(dto.id || this.generateId()),
      type: this.normalizeType(dto.type),
      priority: this.normalizePriority(dto.priority),
      category: this.normalizeCategory(dto.category),
      title: dto.title || 'Notificación',
      message: dto.message || '',
      timestamp: this.parseDate(dto.createdAt),
      read: Boolean(dto.read),
      icon: dto.icon || undefined,
      actionLabel: dto.actionLabel || undefined,
      actionRoute: dto.actionRoute || undefined,
      dedupeKey: dto.dedupeKey || undefined,
    };
  }

  private parseDate(value: string | number[] | null | undefined): Date {
    if (!value) return new Date();
    if (Array.isArray(value) && value.length >= 3) {
      const [y, m, d, hh = 0, mm = 0, ss = 0] = value;
      return new Date(y, m - 1, d, hh, mm, ss);
    }
    const parsed = new Date(String(value));
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  }

  private normalizeType(value?: string): NotificationType {
    return value === 'success' || value === 'warning' || value === 'error' ? value : 'info';
  }

  private normalizePriority(value?: string): NotificationPriority {
    return value === 'critical' || value === 'important' ? value : 'info';
  }

  private normalizeCategory(value?: string): NotificationCategory {
    return value === 'stock' || value === 'sales' || value === 'goals' ? value : 'system';
  }

  private canPersistRemote(id: string): boolean {
    return Boolean(this.api && this.activeUserId && !id.startsWith('notif-'));
  }

  private purgeLegacyStorage(userId: string): void {
    if (typeof localStorage === 'undefined' || typeof localStorage.removeItem !== 'function') {
      return;
    }
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      localStorage.removeItem(`${LEGACY_STORAGE_KEY}-${userId}`);
    } catch {
      // ignore storage errors
    }
  }

  private generateId(): string {
    return `notif-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
  }
}
