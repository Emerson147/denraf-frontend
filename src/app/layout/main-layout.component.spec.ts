import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthResponse, BackendAuthService } from '../core/services/backend-auth.service';
import { NotificationEngineService } from '../core/services/notification-engine.service';
import { SearchService } from '../core/services/search.service';
import { MainLayoutComponent } from './main-layout.component';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('MainLayoutComponent (Detached M3 Expressive Navigation Shell)', () => {
  let currentUserSignal: ReturnType<typeof signal<AuthResponse | null>>;
  let searchOpenSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    currentUserSignal = signal<AuthResponse | null>({
      token: 'tok',
      id: 'u-1',
      email: 'admin@denraf.pe',
      nombre: 'Emerson Admin',
      rol: 'ADMIN',
      expiresIn: 3600,
    });
    searchOpenSpy = vi.fn();

    TestBed.configureTestingModule({
      imports: [MainLayoutComponent],
      providers: [
        provideRouter([]),
        {
          provide: BackendAuthService,
          useValue: {
            currentUser: currentUserSignal,
            logout: vi.fn(),
            isAuthenticated: () => true,
            isAdmin: () => currentUserSignal()?.rol === 'ADMIN',
          },
        },
        {
          provide: SearchService,
          useValue: {
            open: searchOpenSpy,
            isOpen: signal(false),
            isTransitioning: signal(false),
            openSource: signal('keyboard'),
          },
        },
        { provide: NotificationEngineService, useValue: { init: vi.fn() } },
      ],
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('points Dashboard and mobile Home links directly to /dashboard so routerLinkActive lights up', () => {
    const fixture = TestBed.createComponent(MainLayoutComponent);
    const component = fixture.componentInstance;

    const dashboardItem = component.visibleSections()[0]?.items[0];
    expect(dashboardItem?.route).toBe('/dashboard');
    expect(component.visibleBottomTabs()[0]?.route).toBe('/dashboard');
  });

  it('filters desktop sections (3 streamlined groups) and mobile tabs strictly by ADMIN vs VENDEDOR role', () => {
    const fixture = TestBed.createComponent(MainLayoutComponent);
    const component = fixture.componentInstance;

    expect(component.visibleSections().length).toBe(3);

    currentUserSignal.set({
      token: 'tok-v',
      id: 'u-2',
      email: 'vendedor@denraf.pe',
      nombre: 'Lucía Ventas',
      rol: 'VENDEDOR',
      expiresIn: 3600,
    });

    const visibleRoutes = component
      .visibleSections()
      .flatMap((s) => s.items.flatMap((i) => (i.children ? i.children.map((c) => c.route) : [i.route])));

    expect(visibleRoutes).toEqual(['/pos', '/inventario/productos', '/clients']);
    expect(component.visibleBottomTabs().map((t) => t.route)).toEqual([
      '/pos',
      '/inventario/productos',
      '/clients',
    ]);
  });

  it('opens Command Palette via SearchService, morphs brand seal, and closes submenu when collapsing rail', () => {
    const fixture = TestBed.createComponent(MainLayoutComponent);
    const component = fixture.componentInstance;

    component.openSearch();
    expect(searchOpenSpy).toHaveBeenCalledWith('trigger');

    const initialPath = component.activeBrandPath();
    component.cycleBrandShape();
    expect(component.activeBrandPath()).not.toBe(initialPath);

    component.inventorySubmenuOpen.set(true);
    component.toggleSidebar();
    expect(component.sidebarCollapsed()).toBe(true);
    expect(component.inventorySubmenuOpen()).toBe(false);
  });

  it('opens anchored Profile card in place with submenu navigation and Escape step-back without recessing stage', () => {
    const fixture = TestBed.createComponent(MainLayoutComponent);
    const component = fixture.componentInstance;

    expect(component.profileDialogOpen()).toBe(false);

    component.openProfileDialog();
    expect(component.profileDialogOpen()).toBe(true);
    expect(component.profileDialogView()).toBe('root');
    expect(component.stageOverlay.isOverlayOpen()).toBe(false);

    component.navigateProfileView('appearance');
    expect(component.profileDialogView()).toBe('appearance');

    // First Escape returns from submenu to root menu
    component.onEscapeKey();
    expect(component.profileDialogView()).toBe('root');
    expect(component.profileDialogOpen()).toBe(true);

    component.navigateProfileView('motion');
    expect(component.profileDialogView()).toBe('motion');

    component.onMotionSelection(['standard']);
    expect(component.themeService.motionScheme()).toBe('standard');

    component.onContrastSelection(['high']);
    expect(component.themeService.contrastLevel()).toBe('high');

    // Escape from submenu -> root, second Escape -> closes card
    component.onEscapeKey();
    expect(component.profileDialogView()).toBe('root');
    component.onEscapeKey();
    expect(component.profileDialogOpen()).toBe(false);
  });
});
