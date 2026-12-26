import { Injectable, Injector, effect, inject, runInInjectionContext, untracked } from '@angular/core';
import { BackendAuthService } from './backend-auth.service';
import { NotificationService } from './notification.service';

/**
 * Realtime Notification Coordinator
 *
 * Connects NotificationService to the backend SSE stream and REST persistence
 * for the authenticated user. Emits zero synthetic or reload-generated noise:
 * every notification originates from real backend business events.
 */
@Injectable({
  providedIn: 'root',
})
export class NotificationEngineService {
  private readonly authService = inject(BackendAuthService);
  private readonly notifications = inject(NotificationService);
  private readonly injector = inject(Injector);

  private initialized = false;

  /** Call once from MainLayout to bind realtime notifications to auth lifecycle */
  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    runInInjectionContext(this.injector, () => {
      effect(() => {
        const user = this.authService.currentUser();
        const token = user?.token || this.authService.getToken();

        untracked(() => {
          if (user?.id && token) {
            this.notifications.connectRealtime(user.id, token);
          } else {
            this.notifications.disconnectRealtime();
          }
        });
      });
    });
  }
}
