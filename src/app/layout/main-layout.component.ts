import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { filter } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BackendAuthService } from '../core/services/backend-auth.service';
import {
  ContrastLevel,
  MotionScheme,
  ThemeOption,
  ThemeService,
} from '../core/theme/theme.service';
import { AdaptiveLayoutService } from '../core/layout/adaptive-layout.service';
import { StageOverlayService } from '../core/dialog/stage-overlay.service';
import { SearchService } from '../core/services/search.service';
import { NotificationEngineService } from '../core/services/notification-engine.service';
import { NotificationService } from '../core/services/notification.service';
import {
  M3_COOKIE4_PATH,
  M3_COOKIE9_PATH,
  M3_SOFT_BURST_PATH,
  M3_SUNNY_PATH,
} from '../shared/components/progress/loading-indicator.component';
import {
  M3ButtonGroupComponent,
  M3ButtonGroupOption,
} from '../shared/components/button/button-group.component';
import { UiToastComponent } from '../shared/ui/ui-toast/ui-toast.component';
import { UiNotificationCenterComponent } from '../shared/ui/ui-notification-center/ui-notification-center.component';
import { ConnectionStatusComponent } from '../shared/ui/connection-status/connection-status.component';
import { PwaInstallPromptComponent } from '../shared/ui/pwa-install-prompt/pwa-install-prompt.component';
import { UiErrorLoggerComponent } from '../shared/ui/ui-error-logger/ui-error-logger.component';
import { ClickOutsideDirective } from '../shared/directives/click-outside/click-outside.component';

export type ProfileDialogView = 'root' | 'appearance' | 'motion';

export interface NavItem {
  label: string;
  shortLabel?: string;
  icon: string;
  route: string;
  exact?: boolean;
  tooltip?: string;
  adminOnly?: boolean;
  children?: NavItem[];
}

export interface NavSection {
  title?: string;
  items: NavItem[];
}

export interface NavGliderState {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly visible: boolean;
  readonly animated: boolean;
}

const BRAND_MORPH_SHAPES: readonly string[] = [
  M3_SOFT_BURST_PATH,
  M3_COOKIE9_PATH,
  M3_SUNNY_PATH,
  M3_COOKIE4_PATH,
];

const DESKTOP_DRAWER_BREAKPOINT = 1024;

@Component({
  selector: 'app-main-layout',
  standalone: true,
  imports: [
    CommonModule,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    M3ButtonGroupComponent,
    UiToastComponent,
    UiNotificationCenterComponent,
    ConnectionStatusComponent,
    PwaInstallPromptComponent,
    UiErrorLoggerComponent,
    ClickOutsideDirective,
  ],
  host: {
    '(document:keydown.escape)': 'onEscapeKey()',
  },
  templateUrl: './main-layout.component.html',
  styleUrl: './main-layout.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MainLayoutComponent {
  readonly authService = inject(BackendAuthService);
  private readonly router = inject(Router);
  readonly themeService = inject(ThemeService);
  readonly adaptiveLayout = inject(AdaptiveLayoutService);
  readonly stageOverlay = inject(StageOverlayService);
  readonly searchService = inject(SearchService);
  private readonly appRef = inject(ApplicationRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly notificationEngine = inject(NotificationEngineService);
  readonly notificationService = inject(NotificationService);

  private readonly desktopNav = viewChild<ElementRef<HTMLElement>>('desktopNav');
  private navResizeObserver: ResizeObserver | null = null;
  private gliderRafId: number | null = null;
  private lastViewportCompactRail: boolean | null = null;

  // Shell & Responsive Navigation State (Medium tablet defaults to 78px M3 Rail)
  readonly sidebarCollapsed = signal(
    this.adaptiveLayout.windowWidth() < DESKTOP_DRAWER_BREAKPOINT
  );
  readonly moreSheetOpen = signal(false);
  readonly inventorySubmenuOpen = signal(false);

  // In-Place Anchored Profile Container Transform + Submenu Drill-down
  readonly profileDialogOpen = signal(false);
  readonly profileDialogTransitioning = signal(false);
  readonly profileDialogView = signal<ProfileDialogView>('root');
  readonly profileSubviewTransitioning = signal(false);
  readonly profileMorphSection = signal<'appearance' | 'motion' | null>(null);

  readonly currentUrl = signal<string>(this.router.url);
  readonly brandShapeIndex = signal(0);
  readonly brandRotationDeg = signal(0);

  // Pure-DOM GPU Gliding Active Indicator (strictly at z-0 behind nav text)
  readonly glider = signal<NavGliderState>({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    radius: 24,
    visible: false,
    animated: false,
  });

  readonly isMobileViewport = computed(() => this.adaptiveLayout.windowWidth() < 768);

  readonly canMorphProfileTitles = computed(
    () => !this.isMobileViewport() && !this.sidebarCollapsed()
  );

  readonly activeBrandPath = computed(
    () => BRAND_MORPH_SHAPES[this.brandShapeIndex() % BRAND_MORPH_SHAPES.length]
  );

  readonly brandShapeTransform = computed(() => `rotate(${this.brandRotationDeg()}deg)`);

  readonly isInventoryRoute = computed(() => this.currentUrl().startsWith('/inventario'));

  readonly isMoreRouteActive = computed(() => {
    const url = this.currentUrl();
    if (url === '/notifications' || url.startsWith('/notifications/')) {
      return true;
    }
    return this.moreSheetItems().some(
      (item) => url === item.route || url.startsWith(`${item.route}/`)
    );
  });

  readonly activePreset = computed(
    () => this.themeService.themes.find((t) => this.isActivePreset(t)) ?? this.themeService.themes[0]
  );

  readonly activePresetName = computed(() => this.activePreset()?.name ?? 'Personalizado');

  readonly appearanceSummary = computed(
    () => `${this.activePresetName()} · ${this.themeService.darkMode() ? 'Oscuro' : 'Claro'}`
  );

  readonly motionSummary = computed(() => {
    const motion = this.themeService.motionScheme() === 'expressive' ? 'Expresivo' : 'Estándar';
    const contrastMap: Record<ContrastLevel, string> = {
      standard: 'Normal',
      medium: 'Medio',
      high: 'Alto',
    };
    return `${motion} · Contraste ${contrastMap[this.themeService.contrastLevel()]}`;
  });

  readonly motionShortLabel = computed(() =>
    this.themeService.motionScheme() === 'expressive' ? 'Expresivo' : 'Estándar'
  );

  readonly motionOptions: M3ButtonGroupOption[] = [
    { id: 'expressive', label: 'Expresivo', icon: 'auto_awesome' },
    { id: 'standard', label: 'Estándar', icon: 'tune' },
  ];

  readonly contrastOptions: M3ButtonGroupOption[] = [
    { id: 'standard', label: 'Normal' },
    { id: 'medium', label: 'Medio' },
    { id: 'high', label: 'Alto' },
  ];

  constructor() {
    this.notificationEngine.init();
    this.stageOverlay.registerHost();

    this.destroyRef.onDestroy(() => {
      this.stageOverlay.unregisterHost();
      this.navResizeObserver?.disconnect();
      if (this.gliderRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this.gliderRafId);
      }
    });

    if (this.isInventoryRoute() && !this.sidebarCollapsed()) {
      this.inventorySubmenuOpen.set(true);
    }

    // Automatically switch between Tablet Rail (< 1024px) and Desktop Drawer (>= 1024px)
    // only when crossing the breakpoint boundary so manual user toggles stay intact
    effect(() => {
      const shouldUseRail = this.adaptiveLayout.windowWidth() < DESKTOP_DRAWER_BREAKPOINT;
      if (this.lastViewportCompactRail === null) {
        this.lastViewportCompactRail = shouldUseRail;
        return;
      }
      if (shouldUseRail !== this.lastViewportCompactRail) {
        this.lastViewportCompactRail = shouldUseRail;
        this.sidebarCollapsed.set(shouldUseRail);
        if (shouldUseRail) {
          this.inventorySubmenuOpen.set(false);
        } else if (this.isInventoryRoute()) {
          this.inventorySubmenuOpen.set(true);
        }
        this.scheduleGliderSync(true);
      }
    });

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((event) => {
        const url = event.urlAfterRedirects || event.url;
        this.currentUrl.set(url);
        if (url.startsWith('/inventario') && !this.sidebarCollapsed()) {
          this.inventorySubmenuOpen.set(true);
        }
        this.scheduleGliderSync(true);
      });

    afterNextRender(() => {
      this.measureNavGlider(false);
      this.setupNavObserver();
    });
  }

  // Streamlined 3-Group Google Workspace Information Architecture
  readonly navSections: NavSection[] = [
    {
      title: 'Operación',
      items: [
        {
          label: 'Dashboard',
          shortLabel: 'Inicio',
          icon: 'dashboard',
          route: '/dashboard',
          exact: true,
          tooltip: 'Dashboard',
          adminOnly: true,
        },
        {
          label: 'Punto de Venta',
          shortLabel: 'POS',
          icon: 'point_of_sale',
          route: '/pos',
          tooltip: 'Punto de Venta',
        },
        {
          label: 'Historial',
          shortLabel: 'Ventas',
          icon: 'receipt_long',
          route: '/sales',
          tooltip: 'Historial de Ventas',
          adminOnly: true,
        },
      ],
    },
    {
      title: 'Gestión',
      items: [
        {
          label: 'Inventario',
          shortLabel: 'Stock',
          icon: 'checkroom',
          route: '/inventario',
          tooltip: 'Inventario',
          children: [
            { label: 'Productos', icon: 'inventory_2', route: '/inventario/productos' },
            { label: 'Análisis', icon: 'analytics', route: '/inventario/analisis', adminOnly: true },
            {
              label: 'Compras',
              icon: 'shopping_cart',
              route: '/inventario/compras',
              tooltip: 'Compras de Inventario',
              adminOnly: true,
            },
          ],
        },
        {
          label: 'Clientes',
          shortLabel: 'Clientes',
          icon: 'person_search',
          route: '/clients',
          tooltip: 'Clientes',
        },
      ],
    },
    {
      title: 'Administración',
      items: [
        {
          label: 'Reportes',
          shortLabel: 'Reportes',
          icon: 'bar_chart',
          route: '/reports',
          tooltip: 'Reportes',
          adminOnly: true,
        },
        {
          label: 'Metas',
          shortLabel: 'Metas',
          icon: 'emoji_events',
          route: '/goals',
          tooltip: 'Metas y Logros',
          adminOnly: true,
        },
        {
          label: 'Usuarios',
          shortLabel: 'Equipo',
          icon: 'manage_accounts',
          route: '/users',
          tooltip: 'Gestión de Usuarios',
          adminOnly: true,
        },
        {
          label: 'Ajustes',
          shortLabel: 'Ajustes',
          icon: 'settings',
          route: '/settings',
          tooltip: 'Configuración',
          adminOnly: true,
        },
      ],
    },
  ];

  // Mobile Bottom Tab Bar (filtered by role)
  private readonly bottomTabsConfig: NavItem[] = [
    { label: 'Inicio', icon: 'dashboard', route: '/dashboard', exact: true, adminOnly: true },
    { label: 'POS', icon: 'point_of_sale', route: '/pos' },
    { label: 'Stock', icon: 'checkroom', route: '/inventario/productos' },
    { label: 'Clientes', icon: 'person_search', route: '/clients' },
    { label: 'Reportes', icon: 'bar_chart', route: '/reports', adminOnly: true },
  ];

  readonly isAdmin = computed(() => this.authService.currentUser()?.rol === 'ADMIN');

  readonly visibleBottomTabs = computed(() => {
    const isAdmin = this.isAdmin();
    if (isAdmin) {
      return this.bottomTabsConfig.filter((t) => t.route !== '/clients');
    }
    return this.bottomTabsConfig.filter((t) => !t.adminOnly);
  });

  readonly moreSheetItems = computed(() => {
    const isAdmin = this.isAdmin();
    const items: NavItem[] = [
      { label: 'Clientes', icon: 'person_search', route: '/clients', adminOnly: true },
      { label: 'Historial de Ventas', icon: 'receipt_long', route: '/sales', adminOnly: true },
      { label: 'Análisis Inventario', icon: 'analytics', route: '/inventario/analisis', adminOnly: true },
      { label: 'Compras', icon: 'shopping_cart', route: '/inventario/compras', adminOnly: true },
      { label: 'Metas y Logros', icon: 'emoji_events', route: '/goals', adminOnly: true },
      { label: 'Usuarios', icon: 'manage_accounts', route: '/users', adminOnly: true },
      { label: 'Ajustes', icon: 'settings', route: '/settings', adminOnly: true },
    ];
    return items.filter((item) => !item.adminOnly || isAdmin);
  });

  readonly visibleSections = computed(() => {
    const isAdmin = this.isAdmin();
    return this.navSections
      .map((section) => ({
        ...section,
        items: section.items
          .filter((item) => !item.adminOnly || isAdmin)
          .map((item) =>
            item.children
              ? { ...item, children: item.children.filter((child) => !child.adminOnly || isAdmin) }
              : item
          )
          .filter((item) => !item.children || item.children.length > 0),
      }))
      .filter((section) => section.items.length > 0);
  });

  readonly userInitials = computed(() => {
    const user = this.authService.currentUser();
    if (!user || !user.nombre) return 'DR';
    const parts = user.nombre.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return user.nombre.substring(0, 2).toUpperCase();
  });

  // Actions
  openSearch(): void {
    this.searchService.open('trigger');
  }

  cycleBrandShape(): void {
    this.brandShapeIndex.update((i) => (i + 1) % BRAND_MORPH_SHAPES.length);
    this.brandRotationDeg.update((deg) => deg + 45);
  }

  selectThemePreset(preset: ThemeOption): void {
    this.themeService.applyThemePreset(preset);
    this.cycleBrandShape();
  }

  onMotionSelection(ids: string[]): void {
    const scheme = ids[0] as MotionScheme | undefined;
    if (scheme === 'expressive' || scheme === 'standard') {
      this.themeService.setMotionScheme(scheme);
    }
  }

  onContrastSelection(ids: string[]): void {
    const level = ids[0] as ContrastLevel | undefined;
    if (level === 'standard' || level === 'medium' || level === 'high') {
      this.themeService.setContrastLevel(level);
    }
  }

  isActivePreset(preset: ThemeOption): boolean {
    return (
      this.themeService.currentHue() === preset.hue &&
      Math.abs(this.themeService.seedChroma() - preset.chroma) < 0.005
    );
  }

  toggleSidebar(): void {
    const nextCollapsed = !this.sidebarCollapsed();
    this.sidebarCollapsed.set(nextCollapsed);
    if (nextCollapsed) {
      this.inventorySubmenuOpen.set(false);
    } else if (this.isInventoryRoute()) {
      this.inventorySubmenuOpen.set(true);
    }
    this.scheduleGliderSync(true);
  }

  toggleMoreSheet(): void {
    this.moreSheetOpen.update((val) => !val);
  }

  closeMoreSheet(): void {
    this.moreSheetOpen.set(false);
  }

  navigateFromMore(route: string): void {
    this.closeMoreSheet();
    this.router.navigate([route]);
  }

  toggleInventorySubmenu(): void {
    this.inventorySubmenuOpen.update((val) => !val);
    this.scheduleGliderSync(true);
  }

  /** Anchored Container Transform: expands right from the bottom-left pill (or mobile top-right avatar) */
  openProfileDialog(): void {
    if (this.profileDialogOpen()) return;
    this.closeMoreSheet();
    this.profileDialogView.set('root');
    this.profileMorphSection.set(null);
    this.profileSubviewTransitioning.set(false);
    this.profileDialogTransitioning.set(true);
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.profileDialogOpen.set(true),
      () => this.profileDialogTransitioning.set(false),
      { rootClass: 'vt-profile-card' }
    );
  }

  closeProfileDialog(): void {
    if (!this.profileDialogOpen()) return;
    this.profileSubviewTransitioning.set(false);
    this.profileMorphSection.set(null);
    this.profileDialogTransitioning.set(true);
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.profileDialogOpen.set(false),
      () => {
        this.profileDialogTransitioning.set(false);
        this.profileDialogView.set('root');
      },
      { rootClass: 'vt-profile-card', isExiting: true }
    );
  }

  /** In-place Container Transform inside the anchored Profile Card carrying option title, icon & card */
  navigateProfileView(target: ProfileDialogView): void {
    const current = this.profileDialogView();
    if (current === target) return;

    const section = target !== 'root' ? target : current !== 'root' ? current : null;
    const isReturning = target === 'root';

    this.profileMorphSection.set(section);
    this.profileSubviewTransitioning.set(true);
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.profileDialogView.set(target),
      () => {
        this.profileSubviewTransitioning.set(false);
        this.profileMorphSection.set(null);
      },
      { rootClass: 'vt-profile-subview', isExiting: isReturning }
    );
  }

  onEscapeKey(): void {
    if (this.moreSheetOpen()) {
      this.closeMoreSheet();
      return;
    }
    if (!this.profileDialogOpen()) return;
    if (this.profileDialogView() !== 'root') {
      this.navigateProfileView('root');
    } else {
      this.closeProfileDialog();
    }
  }

  scheduleGliderSync(animate = true): void {
    if (typeof requestAnimationFrame !== 'function') {
      this.measureNavGlider(animate);
      return;
    }
    if (this.gliderRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.gliderRafId);
    }
    this.gliderRafId = requestAnimationFrame(() => {
      this.gliderRafId = null;
      this.measureNavGlider(animate);
    });
  }

  onLayoutTransitionEnd(event: TransitionEvent): void {
    if (event.propertyName === 'width' || event.propertyName === 'grid-template-rows') {
      this.scheduleGliderSync(true);
    }
  }

  logout(): void {
    this.closeMoreSheet();
    this.profileDialogOpen.set(false);
    this.profileDialogTransitioning.set(false);
    this.profileSubviewTransitioning.set(false);
    this.profileDialogView.set('root');
    this.authService.logout();
    this.router.navigate(['/login']);
  }

  private setupNavObserver(): void {
    const nav = this.desktopNav()?.nativeElement;
    if (!nav || typeof ResizeObserver === 'undefined') return;
    this.navResizeObserver?.disconnect();
    this.navResizeObserver = new ResizeObserver(() => this.scheduleGliderSync(true));
    this.navResizeObserver.observe(nav);
  }

  private measureNavGlider(animate: boolean): void {
    const nav = this.desktopNav()?.nativeElement;
    if (!nav) return;

    const activeEl = nav.querySelector<HTMLElement>('[data-nav-active]');
    if (!activeEl) {
      if (this.glider().visible) {
        this.glider.update((state) => ({ ...state, visible: false }));
      }
      return;
    }

    const navRect = nav.getBoundingClientRect();
    const targetRect = activeEl.getBoundingClientRect();
    if (targetRect.width <= 0 || targetRect.height <= 0) return;

    const x = Math.round((targetRect.left - navRect.left + nav.scrollLeft) * 10) / 10;
    const y = Math.round((targetRect.top - navRect.top + nav.scrollTop) * 10) / 10;
    const width = Math.round(targetRect.width * 10) / 10;
    const height = Math.round(targetRect.height * 10) / 10;
    const radius = activeEl.dataset['navActive'] === 'rail' ? 16 : 24;

    const wasVisible = this.glider().visible;
    this.glider.set({
      x,
      y,
      width,
      height,
      radius,
      visible: true,
      animated: animate && wasVisible,
    });
  }
}
