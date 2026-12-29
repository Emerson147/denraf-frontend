import {
  ApplicationRef,
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, finalize, of } from 'rxjs';
import { NgApexchartsModule, ApexOptions } from 'ng-apexcharts';
import { InventoryService } from '../../../core/services/inventory.service';
import { ProductService } from '../../../core/services/product.service';
import { ApexChartConfigService } from '../../../core/services/apex-chart-config.service';
import {
  BackendLiquidacionService,
  LiquidacionResponse,
} from '../../../core/services/backend-liquidacion.service';
import { NotificationService } from '../../../core/services/notification.service';
import { ToastService } from '../../../core/services/toast.service';
import { StageOverlayService } from '../../../core/dialog/stage-overlay.service';
import { UiPageHeaderComponent } from '../../../shared/ui/ui-page-header/ui-page-header.component';
import { UiEmptyStateComponent } from '../../../shared/ui/ui-empty-state/ui-empty-state.component';
import { UiExportMenuComponent } from '../../../shared/ui/ui-export-menu/ui-export-menu.component';
import { ImageFallbackDirective } from '../../../shared/directives/image-fallback.directive';
import { M3CardComponent } from '../../../shared/components/card/card.component';
import {
  M3ButtonAnchorComponent,
  M3ButtonComponent,
} from '../../../shared/components/button/button.component';
import { M3TabsComponent, M3TabItem } from '../../../shared/components/tabs/tabs.component';
import { M3DialogComponent } from '../../../shared/components/dialog/dialog.component';
import { M3LoadingIndicatorComponent } from '../../../shared/components/progress/loading-indicator.component';
import {
  AbcClassFilter,
  FairRotationSegment,
  LiquidationPlanItem,
  LiquidationTierPercent,
  buildInventoryAbcItems,
  buildInventoryAnalyticsExportSections,
  buildLiquidationPlanItems,
  classifyFairRotation,
  computeCapitalHealth,
  computeFairSegmentCounts,
} from '../domain/inventory-analytics.rules';
import { hasValidProductImage } from '../domain/product.rules';

export type AnalysisTabId = 'ROTACION' | 'LIQUIDACION' | 'REPOSICION';
const SALES_SYNC_CHANNEL = 'denraf-sales-sync';
const ROTATION_PAGE_SIZE = 6;
const LIQUIDATION_PAGE_SIZE = 8;
const ABC_PAGE_SIZE = 8;

const SEGMENT_CHIP_OPTIONS: readonly {
  readonly id: FairRotationSegment;
  readonly label: string;
  readonly icon: string;
}[] = [
  { id: 'all', label: 'Todos', icon: 'apps' },
  { id: 'high', label: 'Alta Rotación', icon: 'trending_up' },
  { id: 'variety', label: 'Variedad', icon: 'category' },
  { id: 'frozen', label: 'Estancados', icon: 'ac_unit' },
];

const ABC_FILTER_OPTIONS: readonly {
  readonly id: AbcClassFilter;
  readonly label: string;
}[] = [
  { id: 'ALL', label: 'Todos' },
  { id: 'A', label: 'Clase A' },
  { id: 'B', label: 'Clase B' },
  { id: 'C', label: 'Clase C' },
];

function paginateSlice<T>(items: readonly T[], page: number, pageSize: number) {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  const end = Math.min(items.length, start + pageSize);
  return {
    items: items.slice(start, end),
    page: safePage,
    totalPages,
    rangeLabel: items.length === 0 ? '0 de 0' : `${start + 1}–${end} de ${items.length}`,
  };
}

/**
 * M3 Expressive Financial & Inventory Intelligence page (Fair, Liquidation & ABC Model).
 * Scales cleanly to 200+ SKUs via search + pagination, displays an adaptive OKLCH Hero
 * with focused orbs, Pareto ABC profitability matrix, Multi-RadialBar stock health, and
 * Sales 30d vs. Stock Capital comparative chart.
 */
@Component({
  selector: 'app-analisis-page',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    NgApexchartsModule,
    UiPageHeaderComponent,
    UiEmptyStateComponent,
    UiExportMenuComponent,
    ImageFallbackDirective,
    M3CardComponent,
    M3ButtonComponent,
    M3ButtonAnchorComponent,
    M3TabsComponent,
    M3DialogComponent,
    M3LoadingIndicatorComponent,
  ],
  templateUrl: './analisis-page.component.html',
  styleUrls: ['./analisis-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalisisPageComponent {
  private readonly inventoryService = inject(InventoryService);
  private readonly productService = inject(ProductService);
  private readonly apexConfigService = inject(ApexChartConfigService);
  private readonly backendLiquidacionService = inject(BackendLiquidacionService);
  private readonly notificationService = inject(NotificationService, { optional: true });
  private readonly toast = inject(ToastService);
  private readonly stageOverlay = inject(StageOverlayService);
  private readonly appRef = inject(ApplicationRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly segmentOptions = SEGMENT_CHIP_OPTIONS;
  readonly abcFilterOptions = ABC_FILTER_OPTIONS;
  readonly isFinite = Number.isFinite;

  // Backend liquidation stream state
  private readonly liquidacionResponse = signal<LiquidacionResponse | null>(null);
  readonly isLoadingLiquidacion = signal(true);
  readonly isSyncing = signal(false);
  readonly liquidacionError = signal<string | null>(null);

  // Interactive UI, search & pagination state (scales smoothly to 200+ SKUs)
  private userSelectedTab = false;
  readonly activeTab = signal<AnalysisTabId>('ROTACION');
  readonly tabDirection = signal<'initial' | 'forward' | 'backward'>('initial');
  readonly selectedSegment = signal<FairRotationSegment>('all');
  readonly rotationSearch = signal('');
  readonly rotationPage = signal(1);
  readonly liquidationPage = signal(1);
  readonly selectedAbcFilter = signal<AbcClassFilter>('ALL');
  readonly abcSearch = signal('');
  readonly abcPage = signal(1);

  // Liquidation Discount Dialog (Container Transform)
  readonly activeVt = signal<'analysis-discount-transform' | null>(null);
  readonly discountDialogOpen = signal(false);
  readonly discountTriggerId = signal<string | null>(null);
  readonly discountTarget = signal<LiquidationPlanItem | null>(null);
  readonly selectedDiscountTier = signal<LiquidationTierPercent>(20);
  readonly isApplyingDiscount = signal(false);

  // Core reactive metrics from InventoryService (excludes cancelled sales)
  readonly metrics = this.inventoryService.metrics;
  readonly stockAlerts = this.inventoryService.stockAlerts;
  readonly reorderSuggestions = this.inventoryService.reorderSuggestions;
  readonly productAnalytics = this.inventoryService.productAnalytics;

  private readonly productImageMap = computed(() => {
    const map = new Map<string, string | null>();
    for (const p of this.productService.products()) {
      map.set(p.id, hasValidProductImage(p.image) ? p.image! : null);
    }
    return map;
  });

  readonly redAlerts = computed(() =>
    this.stockAlerts().filter((a) => a.alertType === 'stockout' || a.alertType === 'critical')
  );

  // Domain computations
  readonly capitalHealth = computed(() =>
    computeCapitalHealth(
      this.liquidacionResponse()?.resumen,
      this.productService.products()
    )
  );

  readonly liquidationItems = computed(() =>
    buildLiquidationPlanItems(this.liquidacionResponse()?.productos ?? [])
  );

  readonly liquidationPageData = computed(() =>
    paginateSlice(this.liquidationItems(), this.liquidationPage(), LIQUIDATION_PAGE_SIZE)
  );

  readonly fairRotationItems = computed(() =>
    classifyFairRotation(this.liquidacionResponse()?.productos ?? [])
  );

  readonly maxFairRotation = computed(() => {
    const items = this.fairRotationItems();
    return Math.max(1, ...items.map((i) => i.rotationPerFair));
  });

  readonly segmentCounts = computed(() =>
    computeFairSegmentCounts(this.fairRotationItems())
  );

  readonly filteredRotationItems = computed(() => {
    const seg = this.selectedSegment();
    const query = this.rotationSearch().trim().toLowerCase();
    return this.fairRotationItems().filter((item) => {
      if (seg !== 'all' && item.segment !== seg) return false;
      if (query && !item.name.toLowerCase().includes(query) && !item.category.toLowerCase().includes(query)) {
        return false;
      }
      return true;
    });
  });

  readonly rotationPageData = computed(() =>
    paginateSlice(this.filteredRotationItems(), this.rotationPage(), ROTATION_PAGE_SIZE)
  );

  // Pareto ABC Sales 30d vs. Stock Capital Matrix
  readonly abcItems = computed(() => buildInventoryAbcItems(this.productAnalytics()));

  readonly abcCounts = computed(() => {
    const items = this.abcItems();
    return {
      ALL: items.length,
      A: items.filter((i) => i.abcClass === 'A').length,
      B: items.filter((i) => i.abcClass === 'B').length,
      C: items.filter((i) => i.abcClass === 'C').length,
    };
  });

  readonly filteredAbcItems = computed(() => {
    const filter = this.selectedAbcFilter();
    const query = this.abcSearch().trim().toLowerCase();
    return this.abcItems().filter((item) => {
      if (filter !== 'ALL' && item.abcClass !== filter) return false;
      if (query && !item.name.toLowerCase().includes(query) && !item.category.toLowerCase().includes(query)) {
        return false;
      }
      return true;
    });
  });

  readonly abcPageData = computed(() =>
    paginateSlice(this.filteredAbcItems(), this.abcPage(), ABC_PAGE_SIZE)
  );

  readonly totalSalesRevenue30d = computed(() =>
    this.abcItems().reduce((sum, i) => sum + i.revenue30d, 0)
  );

  readonly headerSubtitle = computed(() => {
    const m = this.metrics();
    return `${m.totalProducts} SKUs activos · Rotación media ${m.averageRotation.toFixed(2)} uds./día`;
  });

  readonly mainTabs = computed<M3TabItem[]>(() => [
    {
      id: 'ROTACION',
      label: 'Rotación Feria',
      icon: 'sync',
      badge: this.fairRotationItems().length,
    },
    {
      id: 'LIQUIDACION',
      label: 'Liquidación',
      icon: 'local_fire_department',
      badge: this.liquidationItems().length,
    },
    {
      id: 'REPOSICION',
      label: 'Reposición',
      icon: 'inventory',
      badge: this.redAlerts().length + this.reorderSuggestions().length,
    },
  ]);

  readonly tabMotionClass = computed(() => {
    const dir = this.tabDirection();
    if (dir === 'forward') return 'm3-anim-forward-in';
    if (dir === 'backward') return 'm3-anim-backward-in';
    return '';
  });

  readonly exportData = computed(() =>
    buildInventoryAnalyticsExportSections({
      capital: this.capitalHealth(),
      liquidation: this.liquidationItems(),
      rotation: this.fairRotationItems(),
      abcItems: this.abcItems(),
      reorders: this.reorderSuggestions(),
      alerts: this.stockAlerts(),
    })
  );

  readonly selectedTierOption = computed(() => {
    const target = this.discountTarget();
    if (!target) return null;
    const tier = this.selectedDiscountTier();
    if (tier === 30) return target.week2;
    if (tier === 40) return target.week3;
    return target.week1;
  });

  // Chart 1: Multi-RadialBar of Stock Health with fixed distinct semantic hues (Green / Amber / Red / Sky Blue)
  readonly inventoryHealthRadialOptions = computed<ApexOptions>(() => {
    const m = this.metrics();
    const palette = this.apexConfigService.getColors();
    const total = Math.max(1, m.totalProducts);
    const healthy = Math.max(
      0,
      m.totalProducts - m.criticalProducts - m.lowStockProducts - m.overstockedProducts
    );
    const pct = (count: number) => Math.round((count / total) * 100);

    return this.apexConfigService.getRadialBarChartConfig({
      series: [
        pct(healthy),
        pct(m.lowStockProducts),
        pct(m.criticalProducts),
        pct(m.overstockedProducts),
      ],
      labels: ['Saludable', 'Stock Bajo', 'Crítico', 'Sobrestock'],
      totalLabel: 'SKUs',
      totalValue: String(m.totalProducts),
      height: 265,
      colors: [palette.success, palette.warning, palette.danger, palette.info],
    });
  });

  // Chart 2: Grouped Column Chart — Sales 30d (S/) vs. Capital in Stock (S/) for Top 6 SKUs
  readonly topComparisonItems = computed(() =>
    this.abcItems()
      .filter((i) => i.revenue30d > 0 || i.costCapital > 0)
      .slice(0, 6)
  );

  readonly salesVsCapitalChartOptions = computed<ApexOptions>(() => {
    const top = this.topComparisonItems();
    const palette = this.apexConfigService.getColors();
    return this.apexConfigService.getBarChartConfig({
      series: [
        {
          name: 'Ventas 30d',
          data: top.map((i) => Number(i.revenue30d.toFixed(0))),
        },
        {
          name: 'Capital Stock',
          data: top.map((i) => Number(i.costCapital.toFixed(0))),
        },
      ],
      categories: top.map((i) => (i.name.length > 12 ? `${i.name.slice(0, 11)}…` : i.name)),
      height: 255,
      horizontal: false,
      formatType: 'currency',
      colors: [palette.primary, palette.info],
      showLegend: true,
    });
  });

  private syncChannel: BroadcastChannel | null = null;

  constructor() {
    this.fetchLiquidaciones(true);

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.syncChannel = new BroadcastChannel(SALES_SYNC_CHANNEL);
        this.syncChannel.onmessage = (event: MessageEvent<{ type?: string }>) => {
          if (event.data?.type === 'sales-changed') {
            this.fetchLiquidaciones(false);
          }
        };
        this.destroyRef.onDestroy(() => {
          this.syncChannel?.close();
          this.syncChannel = null;
        });
      } catch {
        this.syncChannel = null;
      }
    }

    // Multi-device live sync via SSE stream ('sales' or 'stock' notifications)
    if (this.notificationService?.latestRealtimeEvent) {
      effect(() => {
        const event = this.notificationService!.latestRealtimeEvent();
        if (!event) return;
        if (event.category === 'sales' || event.category === 'stock') {
          untracked(() => {
            if (!this.isSyncing() && !this.isLoadingLiquidacion()) {
              this.fetchLiquidaciones(false);
            }
          });
        }
      });
    }
  }

  private fetchLiquidaciones(initialLoad: boolean): void {
    if (initialLoad) this.isLoadingLiquidacion.set(true);
    else this.isSyncing.set(true);
    this.liquidacionError.set(null);

    this.backendLiquidacionService
      .getLiquidaciones()
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        catchError(() => {
          this.liquidacionError.set(
            'No se pudo sincronizar el modelo de ferias. Mostrando valoración local del catálogo.'
          );
          return of(null);
        }),
        finalize(() => {
          this.isLoadingLiquidacion.set(false);
          this.isSyncing.set(false);
        })
      )
      .subscribe((response) => {
        if (response) {
          this.liquidacionResponse.set(response);
          if (initialLoad && !this.userSelectedTab) {
            const hasFrozen = response.productos.some(
              (p) => p.estado === 'CONGELADO' && p.stock > 0
            );
            this.activeTab.set(hasFrozen ? 'LIQUIDACION' : 'ROTACION');
          }
        }
      });
  }

  syncAll(): void {
    this.fetchLiquidaciones(false);
    this.productService.forceSync().catch(() => {});
    this.toast.info('Actualizando análisis de inventario...');
  }

  onTabChange(nextId: string): void {
    const order: AnalysisTabId[] = ['ROTACION', 'LIQUIDACION', 'REPOSICION'];
    const currentIdx = order.indexOf(this.activeTab());
    const nextTab = nextId as AnalysisTabId;
    const nextIdx = order.indexOf(nextTab);
    if (nextIdx === -1 || nextIdx === currentIdx) return;

    this.userSelectedTab = true;
    this.tabDirection.set(nextIdx > currentIdx ? 'forward' : 'backward');
    this.activeTab.set(nextTab);
  }

  setSegmentFilter(segment: FairRotationSegment): void {
    this.selectedSegment.set(segment);
    this.rotationPage.set(1);
  }

  onRotationSearch(query: string): void {
    this.rotationSearch.set(query);
    this.rotationPage.set(1);
  }

  setAbcFilter(filter: AbcClassFilter): void {
    this.selectedAbcFilter.set(filter);
    this.abcPage.set(1);
  }

  onAbcSearch(query: string): void {
    this.abcSearch.set(query);
    this.abcPage.set(1);
  }

  jumpToLiquidation(): void {
    if (this.activeTab() !== 'LIQUIDACION') {
      this.onTabChange('LIQUIDACION');
    }
  }

  segmentCount(segment: FairRotationSegment): number {
    return this.segmentCounts()[segment];
  }

  abcCount(filter: AbcClassFilter): number {
    return this.abcCounts()[filter];
  }

  productImage(productId: string): string | null {
    return this.productImageMap().get(productId) ?? null;
  }

  hasProductImage(productIdOrUrl?: string | null): boolean {
    if (!productIdOrUrl) return false;
    return hasValidProductImage(this.productImageMap().get(productIdOrUrl) ?? productIdOrUrl);
  }

  validImageUrl(raw?: string | null): string | null {
    return hasValidProductImage(raw) ? raw! : null;
  }

  rotationBarPercent(rotationPerFair: number): number {
    const max = this.maxFairRotation();
    return Math.min(100, Math.round((rotationPerFair / max) * 100));
  }

  openDiscountDialog(
    item: LiquidationPlanItem,
    initialTier: LiquidationTierPercent = 20,
    triggerKey?: string
  ): void {
    if (this.discountDialogOpen()) return;
    this.discountTarget.set(item);
    this.selectedDiscountTier.set(initialTier);
    this.discountTriggerId.set(triggerKey ?? item.productId);

    this.activeVt.set('analysis-discount-transform');
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.discountDialogOpen.set(true),
      () => this.activeVt.set(null),
      { isExiting: false }
    );
  }

  closeDiscountDialog(): void {
    if (!this.discountDialogOpen() || this.isApplyingDiscount()) return;
    this.activeVt.set('analysis-discount-transform');
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.discountDialogOpen.set(false),
      () => {
        this.activeVt.set(null);
        this.discountTarget.set(null);
        this.discountTriggerId.set(null);
      },
      { isExiting: true }
    );
  }

  async confirmApplyLiquidationPrice(): Promise<void> {
    const target = this.discountTarget();
    const tier = this.selectedTierOption();
    if (!target || !tier || this.isApplyingDiscount()) return;

    this.isApplyingDiscount.set(true);
    try {
      let ok = false;
      if (this.productService.updateProductAsync) {
        const saved = await this.productService.updateProductAsync(target.productId, {
          price: tier.price,
        });
        ok = Boolean(saved);
      } else {
        ok = this.productService.updateProduct(target.productId, {
          price: tier.price,
        });
      }

      if (ok) {
        this.toast.success(
          `Precio de "${target.name}" actualizado a S/ ${tier.price.toFixed(2)} (-${tier.discountPercent}%)`
        );
        this.isApplyingDiscount.set(false);
        this.closeDiscountDialog();
        this.fetchLiquidaciones(false);
      } else {
        this.toast.error('No se encontró la prenda en el catálogo local para actualizar su precio.');
      }
    } catch (error) {
      const msg =
        error instanceof Error && error.message
          ? error.message
          : 'No se pudo actualizar el precio de liquidación en el servidor.';
      this.toast.error(msg);
    } finally {
      this.isApplyingDiscount.set(false);
    }
  }
}
