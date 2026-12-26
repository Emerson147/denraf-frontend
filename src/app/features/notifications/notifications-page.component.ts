import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { Router } from '@angular/router';
import { Notification, NotificationService } from '../../core/services/notification.service';
import { BackendAuthService } from '../../core/services/backend-auth.service';
import {
  computeNotificationCounts,
  formatRelativeNotificationTime,
} from './domain/notifications.rules';

/**
 * Full-screen Notifications View (/notifications) — YouTube Mobile pattern.
 * Zero stacked overlays on mobile; shares the exact calm hierarchy of the Desktop popover.
 */
@Component({
  selector: 'app-notifications-page',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="w-full max-w-2xl mx-auto p-3.5 sm:p-6 pb-24 md:pb-8 space-y-4">
      <!-- Clean Single-Line Header -->
      <header class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <button
            type="button"
            (click)="goBack()"
            aria-label="Volver"
            class="h-10 w-10 rounded-full grid place-items-center text-muted hover:text-main hover:bg-surface-high state-layer focus-ring-m3 cursor-pointer shrink-0"
          >
            <span class="material-symbols-rounded text-[22px]" aria-hidden="true">arrow_back</span>
          </button>

          <div class="flex items-center gap-2 min-w-0">
            <h1 class="text-lg sm:text-xl font-display font-bold text-main truncate">
              Notificaciones
            </h1>
            @if (counts().unread > 0) {
              <span class="px-2 py-0.5 rounded-full text-xs font-bold bg-primary-box text-on-primary-box tabular-nums">
                {{ counts().unread }}
              </span>
            }
          </div>
        </div>

        <div class="flex items-center gap-1 shrink-0">
          @if (counts().unread > 0) {
            <button
              type="button"
              (click)="notificationService.markAllAsRead()"
              aria-label="Marcar todas como leídas"
              title="Marcar todas como leídas"
              class="h-10 w-10 rounded-full grid place-items-center text-muted hover:text-main hover:bg-surface-high state-layer focus-ring-m3 cursor-pointer"
            >
              <span class="material-symbols-rounded text-[20px]" aria-hidden="true">done_all</span>
            </button>
          }

          @if (isAdmin()) {
            <button
              type="button"
              (click)="openSettings()"
              aria-label="Ajustes de alertas"
              title="Ajustes de alertas"
              class="h-10 w-10 rounded-full grid place-items-center text-muted hover:text-main hover:bg-surface-high state-layer focus-ring-m3 cursor-pointer"
            >
              <span class="material-symbols-rounded text-[20px]" aria-hidden="true">settings</span>
            </button>
          }
        </div>
      </header>

      <!-- Clean Tonal Container (same language as Desktop YouTube-style popover) -->
      <section class="rounded-[24px] bg-surface-low overflow-hidden">
        @if (counts().total === 0) {
          <div class="flex flex-col items-center justify-center text-center py-14 px-6">
            <span class="material-symbols-rounded text-[40px] text-muted/55" aria-hidden="true">
              notifications_none
            </span>
            <p class="text-sm font-semibold text-main mt-2.5">Sin notificaciones</p>
            <p class="text-xs text-muted mt-1 max-w-[260px]">
              Aquí llegarán en vivo las ventas, anulaciones, alertas de stock y metas cumplidas.
            </p>
          </div>
        } @else {
          <!-- Importante -->
          @if (importantNotifications().length > 0) {
            <div class="py-1.5">
              <p class="px-4 pt-2 pb-1.5 text-xs font-semibold text-muted">Importante</p>

              @for (n of importantNotifications(); track n.id) {
                <div
                  role="button"
                  tabindex="0"
                  (click)="openNotification(n)"
                  (keydown.enter)="openNotification(n)"
                  class="flex items-start gap-3 px-3.5 py-3 hover:bg-surface-high/65 transition-colors cursor-pointer"
                >
                  <span
                    class="w-1.5 h-1.5 rounded-full mt-4 shrink-0"
                    [class.opacity-0]="n.read"
                    [class.bg-error]="n.type === 'error'"
                    [class.bg-warning]="n.type === 'warning'"
                    [class.bg-primary]="n.type !== 'error' && n.type !== 'warning'"
                    aria-hidden="true"
                  ></span>

                  <span
                    class="w-10 h-10 rounded-full grid place-items-center shrink-0"
                    [class]="avatarClass(n)"
                    aria-hidden="true"
                  >
                    <span class="material-symbols-rounded text-[19px]">{{ n.icon || 'notifications' }}</span>
                  </span>

                  <div class="flex-1 min-w-0">
                    <p class="text-[13px] font-semibold text-main leading-snug">{{ n.title }}</p>
                    <p class="text-xs text-muted mt-0.5 leading-snug">{{ n.message }}</p>
                    <span class="block text-[11px] text-muted/80 mt-1 tabular-nums">
                      {{ formatTime(n.timestamp) }}
                    </span>
                  </div>

                  <div class="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      (click)="toggleRead(n, $event)"
                      [attr.aria-label]="n.read ? 'Marcar como no leída' : 'Marcar como leída'"
                      class="h-8 w-8 rounded-full grid place-items-center text-muted hover:text-main hover:bg-surface cursor-pointer"
                    >
                      <span class="material-symbols-rounded text-[16px]" aria-hidden="true">
                        {{ n.read ? 'mark_email_unread' : 'done' }}
                      </span>
                    </button>
                    <button
                      type="button"
                      (click)="removeNotification(n.id, $event)"
                      aria-label="Eliminar notificación"
                      class="h-8 w-8 rounded-full grid place-items-center text-muted hover:text-error hover:bg-surface cursor-pointer"
                    >
                      <span class="material-symbols-rounded text-[16px]" aria-hidden="true">close</span>
                    </button>
                  </div>
                </div>
              }
            </div>
          }

          <!-- Más notificaciones -->
          @if (moreNotifications().length > 0) {
            <div
              class="py-1.5"
              [class.border-t]="importantNotifications().length > 0"
              [class.border-outline-sub/35]="importantNotifications().length > 0"
            >
              <p class="px-4 pt-2 pb-1.5 text-xs font-semibold text-muted">Más notificaciones</p>

              @for (n of moreNotifications(); track n.id) {
                <div
                  role="button"
                  tabindex="0"
                  (click)="openNotification(n)"
                  (keydown.enter)="openNotification(n)"
                  class="flex items-start gap-3 px-3.5 py-3 opacity-85 hover:opacity-100 hover:bg-surface-high/65 transition-colors cursor-pointer"
                >
                  <span class="w-1.5 h-1.5 rounded-full mt-4 shrink-0 opacity-0" aria-hidden="true"></span>

                  <span
                    class="w-10 h-10 rounded-full grid place-items-center shrink-0"
                    [class]="avatarClass(n)"
                    aria-hidden="true"
                  >
                    <span class="material-symbols-rounded text-[19px]">{{ n.icon || 'notifications' }}</span>
                  </span>

                  <div class="flex-1 min-w-0">
                    <p class="text-[13px] font-medium text-main leading-snug">{{ n.title }}</p>
                    <p class="text-xs text-muted mt-0.5 leading-snug">{{ n.message }}</p>
                    <span class="block text-[11px] text-muted/80 mt-1 tabular-nums">
                      {{ formatTime(n.timestamp) }}
                    </span>
                  </div>

                  <div class="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      (click)="toggleRead(n, $event)"
                      aria-label="Marcar como no leída"
                      class="h-8 w-8 rounded-full grid place-items-center text-muted hover:text-main hover:bg-surface cursor-pointer"
                    >
                      <span class="material-symbols-rounded text-[16px]" aria-hidden="true">
                        mark_email_unread
                      </span>
                    </button>
                    <button
                      type="button"
                      (click)="removeNotification(n.id, $event)"
                      aria-label="Eliminar notificación"
                      class="h-8 w-8 rounded-full grid place-items-center text-muted hover:text-error hover:bg-surface cursor-pointer"
                    >
                      <span class="material-symbols-rounded text-[16px]" aria-hidden="true">close</span>
                    </button>
                  </div>
                </div>
              }
            </div>
          }

          <!-- Compact Footer -->
          <footer class="flex items-center justify-between px-4 py-3 border-t border-outline-sub/35">
            @if (counts().read > 0) {
              <button
                type="button"
                (click)="notificationService.clearRead()"
                class="text-xs font-bold text-muted hover:text-main cursor-pointer"
              >
                Limpiar leídas
              </button>
            } @else {
              <span></span>
            }
            <button
              type="button"
              (click)="notificationService.clearAll()"
              class="text-xs font-bold text-muted hover:text-error cursor-pointer"
            >
              Vaciar todo
            </button>
          </footer>
        }
      </section>
    </div>
  `,
})
export class NotificationsPageComponent {
  readonly notificationService = inject(NotificationService);
  private readonly authService = inject(BackendAuthService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  readonly isAdmin = computed(
    () => (this.authService.currentUser()?.rol || '').toUpperCase() === 'ADMIN'
  );

  readonly counts = computed(() =>
    computeNotificationCounts(this.notificationService.allNotifications())
  );

  readonly importantNotifications = computed(() =>
    this.notificationService
      .allNotifications()
      .filter((n) => !n.read || n.priority === 'critical' || n.priority === 'important')
  );

  readonly moreNotifications = computed(() => {
    const importantIds = new Set(this.importantNotifications().map((n) => n.id));
    return this.notificationService
      .allNotifications()
      .filter((n) => !importantIds.has(n.id));
  });

  goBack(): void {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      this.location.back();
      return;
    }
    void this.router.navigate([this.isAdmin() ? '/dashboard' : '/pos']);
  }

  openSettings(): void {
    void this.router.navigate(['/settings']);
  }

  openNotification(n: Notification): void {
    if (!n.read) this.notificationService.markAsRead(n.id);
    if (n.actionRoute) void this.router.navigate([n.actionRoute]);
  }

  toggleRead(n: Notification, event: Event): void {
    event.stopPropagation();
    this.notificationService.toggleRead(n.id);
  }

  removeNotification(id: string, event: Event): void {
    event.stopPropagation();
    this.notificationService.remove(id);
  }

  avatarClass(n: Notification): string {
    switch (n.type) {
      case 'error':
        return 'bg-error/15 text-error';
      case 'warning':
        return 'bg-warning/15 text-warning';
      case 'success':
        return 'bg-success/15 text-success';
      default:
        return 'bg-primary-box text-on-primary-box';
    }
  }

  formatTime(timestamp: Date): string {
    return formatRelativeNotificationTime(timestamp).toLowerCase();
  }
}
