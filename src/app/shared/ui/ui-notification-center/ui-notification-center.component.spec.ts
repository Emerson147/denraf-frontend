import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { UiNotificationCenterComponent } from './ui-notification-center.component';
import { Notification, NotificationService } from '../../../core/services/notification.service';
import { BackendAuthService } from '../../../core/services/backend-auth.service';

describe('UiNotificationCenterComponent', () => {
  let fixture: ComponentFixture<UiNotificationCenterComponent>;
  let component: UiNotificationCenterComponent;

  const sampleList = signal<Notification[]>([
    {
      id: 'n1',
      type: 'error',
      priority: 'critical',
      category: 'stock',
      title: 'Productos sin stock',
      message: '1 prenda agotada: Casaca',
      timestamp: new Date(),
      read: false,
      icon: 'error',
      actionLabel: 'Ver catálogo',
      actionRoute: '/inventario/productos',
      dedupeKey: 'live-out-of-stock',
    },
    {
      id: 'n2',
      type: 'success',
      priority: 'info',
      category: 'goals',
      title: 'Meta alcanzada',
      message: 'Meta Semanal completada',
      timestamp: new Date(),
      read: true,
      icon: 'check_circle',
      actionLabel: 'Ver metas',
      actionRoute: '/goals',
      dedupeKey: 'goal-completed-g1',
    },
  ]);

  let notifMock: {
    allNotifications: ReturnType<typeof signal<Notification[]>>;
    unreadCount: ReturnType<typeof vi.fn>;
    markAsRead: ReturnType<typeof vi.fn>;
    toggleRead: ReturnType<typeof vi.fn>;
    markAllAsRead: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
    clearRead: ReturnType<typeof vi.fn>;
    clearAll: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    notifMock = {
      allNotifications: sampleList,
      unreadCount: vi.fn(() => sampleList().filter((n) => !n.read).length),
      markAsRead: vi.fn(),
      toggleRead: vi.fn(),
      markAllAsRead: vi.fn(),
      remove: vi.fn(),
      clearRead: vi.fn(),
      clearAll: vi.fn(),
    };

    const authMock = {
      currentUser: signal({ id: 'u1', nombre: 'Admin', email: 'admin@denraf.pe', rol: 'ADMIN' }),
    };

    await TestBed.configureTestingModule({
      imports: [UiNotificationCenterComponent],
      providers: [
        provideRouter([]),
        { provide: NotificationService, useValue: notifMock },
        { provide: BackendAuthService, useValue: authMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(UiNotificationCenterComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('opens the YouTube-style anchored popover, splits Importante vs Más notificaciones, and closes on Escape', () => {
    expect(component.panelOpen()).toBe(false);
    component.togglePanel();
    fixture.detectChanges();

    const dialog = fixture.nativeElement.querySelector('.notif-popover[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(component.importantNotifications().map((n) => n.id)).toEqual(['n1']);
    expect(component.moreNotifications().map((n) => n.id)).toEqual(['n2']);

    component.onEscape();
    expect(component.panelOpen()).toBe(false);
  });

  it('delegates clearRead and markAllAsRead cleanly', () => {
    component.markAllAsRead();
    component.clearRead();
    expect(notifMock.markAllAsRead).toHaveBeenCalled();
    expect(notifMock.clearRead).toHaveBeenCalled();
  });

  it('on mobile viewports (< 768px) navigates to /notifications and emits navigated instead of stacking a popover', () => {
    const originalWidth = window.innerWidth;
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const emittedSpy = vi.fn();
    component.navigated.subscribe(emittedSpy);

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 400 });
    try {
      component.togglePanel();
      expect(component.panelOpen()).toBe(false);
      expect(emittedSpy).toHaveBeenCalledTimes(1);
      expect(navSpy).toHaveBeenCalledWith(['/notifications']);
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
    }
  });
});
