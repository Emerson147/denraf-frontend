import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  ViewChild,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import {
  Notification,
  NotificationService,
} from '../../../core/services/notification.service';
import { BackendAuthService } from '../../../core/services/backend-auth.service';
import { StageOverlayService } from '../../../core/dialog/stage-overlay.service';
import {
  computeNotificationCounts,
  formatRelativeNotificationTime,
} from '../../../features/notifications/domain/notifications.rules';

interface PopoverCoords {
  bottom: string;
  left: string;
  maxHeight: string;
}

@Component({
  selector: 'app-ui-notification-center',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './ui-notification-center.component.html',
  styleUrl: './ui-notification-center.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UiNotificationCenterComponent {
  readonly notificationService = inject(NotificationService);
  private readonly authService = inject(BackendAuthService);
  private readonly router = inject(Router);
  private readonly hostRef = inject(ElementRef<HTMLElement>);
  private readonly stageOverlay = inject(StageOverlayService);
  private readonly appRef = inject(ApplicationRef);

  @ViewChild('bellBtn') bellBtn?: ElementRef<HTMLButtonElement>;

  /** Emits when mobile bell opens /notifications or user navigates so parent sheets close cleanly */
  readonly navigated = output<void>();

  readonly panelOpen = signal<boolean>(false);
  readonly popoverTransitioning = signal<boolean>(false);
  readonly popoverCoords = signal<PopoverCoords>({
    bottom: '16px',
    left: '256px',
    maxHeight: 'min(560px, calc(100dvh - 32px))',
  });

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

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.panelOpen()) {
      this.closePanel();
    }
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.panelOpen()) return;
    const target = event.target as Node | null;
    if (target && !this.hostRef.nativeElement.contains(target)) {
      this.closePanel();
    }
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    if (!this.panelOpen()) return;
    if (this.isMobileViewport()) {
      this.panelOpen.set(false);
      return;
    }
    this.updateAnchorPosition();
  }

  togglePanel(): void {
    // Mobile (< 768px): YouTube Mobile pattern — close "Más" sheet & route cleanly with View Transitions
    if (this.isMobileViewport()) {
      this.panelOpen.set(false);
      this.navigated.emit();
      void this.router.navigate(['/notifications']);
      return;
    }

    if (this.panelOpen()) {
      this.closePanel();
    } else {
      this.openPanel();
    }
  }

  openPanel(): void {
    if (this.panelOpen()) return;
    this.updateAnchorPosition();
    this.popoverTransitioning.set(true);
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.panelOpen.set(true),
      () => this.popoverTransitioning.set(false),
      { rootClass: 'vt-notif-popover' }
    );
  }

  closePanel(): void {
    if (!this.panelOpen()) return;
    this.popoverTransitioning.set(true);
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.panelOpen.set(false),
      () => this.popoverTransitioning.set(false),
      { rootClass: 'vt-notif-popover', isExiting: true }
    );
  }

  handleNotificationClick(notification: Notification): void {
    if (!notification.read) {
      this.notificationService.markAsRead(notification.id);
    }
    if (notification.actionRoute) {
      this.panelOpen.set(false);
      this.navigated.emit();
      void this.router.navigate([notification.actionRoute]);
    }
  }

  toggleRead(notification: Notification, event: Event): void {
    event.stopPropagation();
    this.notificationService.toggleRead(notification.id);
  }

  deleteNotification(id: string, event: Event): void {
    event.stopPropagation();
    this.notificationService.remove(id);
  }

  markAllAsRead(): void {
    this.notificationService.markAllAsRead();
  }

  clearRead(): void {
    this.notificationService.clearRead();
  }

  clearAll(): void {
    this.notificationService.clearAll();
  }

  openAlertSettings(): void {
    this.panelOpen.set(false);
    this.navigated.emit();
    void this.router.navigate(['/settings']);
  }

  formatTime(timestamp: Date): string {
    return formatRelativeNotificationTime(timestamp).toLowerCase();
  }

  private isMobileViewport(): boolean {
    return typeof window !== 'undefined' && window.innerWidth < 768;
  }

  private updateAnchorPosition(): void {
    const btn = this.bellBtn?.nativeElement;
    if (!btn || typeof window === 'undefined') return;

    const sidebar = btn.closest('aside');
    const sideRect = sidebar ? sidebar.getBoundingClientRect() : btn.getBoundingClientRect();
    const left = Math.max(12, Math.round(sideRect.right + 12));

    this.popoverCoords.set({
      bottom: '16px',
      left: `${left}px`,
      maxHeight: 'min(560px, calc(100dvh - 32px))',
    });
  }
}
