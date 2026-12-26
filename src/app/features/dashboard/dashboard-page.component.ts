import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { ApexOptions, NgApexchartsModule } from 'ng-apexcharts';
import {
  PeriodSelectorComponent,
  UiPageHeaderComponent,
  UiSkeletonComponent,
} from '../../shared/ui';
import { Period } from '../../shared/ui/period-selector/period-selector.component';
import { M3ButtonComponent } from '../../shared/components/button/button.component';
import { M3CardComponent } from '../../shared/components/card/card.component';
import { M3ChipComponent } from '../../shared/components/chip/chip.component';
import { M3TabItem, M3TabsComponent } from '../../shared/components/tabs/tabs.component';
import { M3LinearProgressComponent } from '../../shared/components/progress/linear-progress.component';
import { M3CircularProgressComponent } from '../../shared/components/progress/circular-progress.component';
import { M3LoadingIndicatorComponent } from '../../shared/components/progress/loading-indicator.component';
import { DashboardService } from '../../core/services/dashboard.service';
import { ProductService } from '../../core/services/product.service';
import { ApexChartConfigService } from '../../core/services/apex-chart-config.service';
import { toLocalDateString } from '../../core/utils/date.utils';

export type DashboardInsightTab = 'stockBajo' | 'proyeccion';
export type DashboardChartMode = 'bar' | 'area';
export type TransactionStatusFilter = 'all' | 'completed' | 'pending' | 'cancelled';
export type InsightTabDirection = 'initial' | 'forward' | 'backward';

const INSIGHT_TAB_ORDER: readonly DashboardInsightTab[] = ['stockBajo', 'proyeccion'];

export interface ConfidenceViewModel {
  readonly label: string;
  readonly percent: number;
  readonly toneClass: string;
  readonly progressColor: 'primary' | 'secondary' | 'tertiary' | 'error';
}

export interface StarGarmentViewModel {
  readonly nombre: string;
  readonly categoria: string;
  readonly unidadesVendidas: number;
  readonly ingresos: number;
  readonly margen: number;
  readonly image: string | null;
  readonly sharePercent: number;
}

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    NgApexchartsModule,
    UiPageHeaderComponent,
    UiSkeletonComponent,
    PeriodSelectorComponent,
    M3ButtonComponent,
    M3CardComponent,
    M3ChipComponent,
    M3TabsComponent,
    M3LinearProgressComponent,
    M3CircularProgressComponent,
    M3LoadingIndicatorComponent,
  ],
  templateUrl: './dashboard-page.component.html',
  styleUrl: './dashboard-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardPageComponent implements OnInit {
  private readonly dashboardService = inject(DashboardService);
  private readonly productService = inject(ProductService, { optional: true });
  private readonly apexConfigService = inject(ApexChartConfigService);
  private readonly router = inject(Router);

  readonly dashboardData = this.dashboardService.dashboardData;
  readonly isLoading = this.dashboardService.isLoading;
  readonly isRefreshing = this.dashboardService.isRefreshing;
  readonly error = this.dashboardService.error;

  readonly activePeriodLabel = signal<string>('Esta semana');
  readonly chartMode = signal<DashboardChartMode>('bar');
  readonly activeDashboardTab = signal<DashboardInsightTab>('stockBajo');
  readonly tabDirection = signal<InsightTabDirection>('initial');
  readonly transactionFilter = signal<TransactionStatusFilter>('all');

  readonly tabPanelMotionClass = computed(() => {
    const dir = this.tabDirection();
    if (dir === 'forward') return 'm3-anim-forward-in';
    if (dir === 'backward') return 'm3-anim-backward-in';
    return 'm3-anim-item-in';
  });

  ngOnInit(): void {
    this.dashboardService.fetchDashboardData('semana');
  }

  private readonly productImageMap = computed(() => {
    const map = new Map<string, string>();
    const products = this.productService?.products() ?? [];
    for (const product of products) {
      if (product.name && product.image) {
        map.set(product.name.trim().toLowerCase(), product.image);
      }
    }
    return map;
  });

  readonly growthRate = computed(() => this.dashboardData()?.crecimientoSemanal ?? 0);

  readonly recentTransactions = computed(() => this.dashboardData()?.actividadReciente ?? []);

  readonly transactionCounts = computed(() => {
    const list = this.recentTransactions();
    return {
      all: list.length,
      completed: list.filter((s) => s.status === 'completed').length,
      pending: list.filter((s) => s.status === 'pending').length,
      cancelled: list.filter((s) => s.status === 'cancelled').length,
    };
  });

  readonly hasMixedTransactionStatuses = computed(() => {
    const c = this.transactionCounts();
    const activeStatuses = [c.completed, c.pending, c.cancelled].filter((n) => n > 0).length;
    return activeStatuses > 1;
  });

  readonly filteredTransactions = computed(() => {
    const filter = this.transactionFilter();
    const list = this.recentTransactions();
    if (filter === 'all') return list;
    return list.filter((s) => s.status === filter);
  });

  readonly topProfitableProducts = computed(() =>
    (this.dashboardData()?.productosRentables ?? []).slice(0, 5)
  );

  readonly maxTopRevenue = computed(() =>
    Math.max(1, ...this.topProfitableProducts().map((p) => p.ingresos || 0))
  );

  /** Enriched top 3 garments for the Boutique Lookbook Bento cell */
  readonly starGarments = computed<StarGarmentViewModel[]>(() => {
    const images = this.productImageMap();
    const maxRev = this.maxTopRevenue();
    return this.topProfitableProducts()
      .slice(0, 3)
      .map((item) => ({
        nombre: item.nombre,
        categoria: item.categoria || 'Colección',
        unidadesVendidas: item.unidadesVendidas,
        ingresos: item.ingresos,
        margen: item.margen,
        image: images.get((item.nombre || '').trim().toLowerCase()) ?? null,
        sharePercent: Math.min(100, Math.max(8, Math.round(((item.ingresos || 0) / maxRev) * 100))),
      }));
  });

  readonly leadGarment = computed(() => this.starGarments()[0] ?? null);
  readonly runnerUpGarments = computed(() => this.starGarments().slice(1, 3));

  readonly lowStockItems = computed(() => this.dashboardData()?.productosStockBajo ?? []);

  readonly bestDayDisplay = computed(() => {
    const raw = this.dashboardData()?.mejorDiaSemana?.trim();
    if (!raw || raw.toLowerCase() === 'n/a') return 'Sin ventas';
    return raw;
  });

  readonly insightTabs = computed<M3TabItem[]>(() => {
    const lowStockCount = this.lowStockItems().length;
    return [
      {
        id: 'stockBajo',
        label: 'Reposición',
        icon: 'inventory_2',
        badge: lowStockCount > 0 ? lowStockCount : undefined,
        panelId: 'panel-stock',
      },
      { id: 'proyeccion', label: 'Pronóstico', icon: 'auto_graph', panelId: 'panel-forecast' },
    ];
  });

  readonly projectionConfidence = computed<ConfidenceViewModel>(() => {
    const proj = this.dashboardData()?.proyeccion;
    if (!proj || (proj.ingresosEstimados ?? 0) <= 0) {
      return { label: 'Sin historial', percent: 0, toneClass: 'text-muted', progressColor: 'secondary' };
    }
    switch ((proj.confianza || '').trim().toLowerCase()) {
      case 'high':
      case 'alta':
        return { label: 'Alta', percent: 90, toneClass: 'text-success', progressColor: 'primary' };
      case 'medium':
      case 'media':
        return { label: 'Media', percent: 60, toneClass: 'text-warning', progressColor: 'tertiary' };
      default:
        return { label: 'Baja', percent: 30, toneClass: 'text-muted', progressColor: 'secondary' };
    }
  });

  readonly weeklyChartOptions = computed<ApexOptions>(() => {
    const data = this.dashboardData();
    const ventasPorDia = data?.ventasPorDia || {};
    const categories = Object.keys(ventasPorDia);
    const seriesData = Object.values(ventasPorDia).map((v) => Number(v) || 0);

    return this.apexConfigService.getDashboardEvolutionChartConfig({
      data: seriesData,
      categories,
      mode: this.chartMode(),
      height: 274,
    });
  });

  onPeriodChange(period: Period): void {
    this.activePeriodLabel.set(period.label);
    this.transactionFilter.set('all');

    if (period.option === 'today') {
      this.dashboardService.fetchDashboardData('hoy');
    } else if (period.option === 'week') {
      this.dashboardService.fetchDashboardData('semana');
    } else if (period.option === 'month') {
      this.dashboardService.fetchDashboardData('mes');
    } else if (period.option === 'custom') {
      const startStr = toLocalDateString(period.startDate);
      const endStr = toLocalDateString(period.endDate);
      this.dashboardService.fetchDashboardData('custom', startStr, endStr);
    }
  }

  setChartMode(mode: DashboardChartMode): void {
    this.chartMode.set(mode);
  }

  refreshDashboard(): void {
    this.dashboardService.refresh();
  }

  goToPos(): void {
    this.router.navigate(['/pos']);
  }

  goToSales(): void {
    this.router.navigate(['/sales']);
  }

  goToReports(): void {
    this.router.navigate(['/reports']);
  }

  goToInventory(): void {
    this.router.navigate(['/inventario/productos']);
  }

  goToRestock(): void {
    this.router.navigate(['/inventario/compras']);
  }

  onInsightTabChange(nextTab: string): void {
    const target = nextTab as DashboardInsightTab;
    const prevIdx = INSIGHT_TAB_ORDER.indexOf(this.activeDashboardTab());
    const nextIdx = INSIGHT_TAB_ORDER.indexOf(target);
    if (nextIdx === -1 || nextIdx === prevIdx) return;

    this.tabDirection.set(nextIdx > prevIdx ? 'forward' : 'backward');
    this.activeDashboardTab.set(target);
  }

  openForecastTab(): void {
    this.onInsightTabChange('proyeccion');
  }

  productSharePercent(revenue: number): number {
    return Math.min(100, Math.max(8, Math.round((revenue / this.maxTopRevenue()) * 100)));
  }

  productImageFor(productName?: string | null): string | null {
    if (!productName) return null;
    return this.productImageMap().get(productName.trim().toLowerCase()) ?? null;
  }

  formatSaleTime(createdAt?: string | null): string {
    if (!createdAt) return '';
    const date = new Date(createdAt);
    if (Number.isNaN(date.getTime())) return '';

    const diffMs = Date.now() - date.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return 'ahora';
    if (diffMin < 60) return `hace ${diffMin} min`;

    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `hace ${diffHours} h`;

    const diffDays = Math.floor(diffHours / 24);
    if (diffDays === 1) return 'ayer';
    if (diffDays < 7) return `hace ${diffDays} d`;

    return date.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' });
  }

  paymentLabel(method: string): string {
    const map: Record<string, string> = {
      cash: 'Efectivo',
      efectivo: 'Efectivo',
      card: 'Tarjeta',
      tarjeta: 'Tarjeta',
      yape: 'Yape',
      plin: 'Plin',
      transfer: 'Transferencia',
      transferencia: 'Transferencia',
    };
    return map[method?.trim().toLowerCase()] ?? method ?? 'Otro';
  }

  statusLabel(status: string): string {
    const map: Record<string, string> = {
      completed: 'Completada',
      pending: 'Pendiente',
      cancelled: 'Anulada',
    };
    return map[status] ?? status;
  }

  statusBadgeClass(status: string): string {
    if (status === 'completed') return 'bg-success-box/75 text-on-success-box';
    if (status === 'pending') return 'bg-warning-box/75 text-on-warning-box';
    if (status === 'cancelled') return 'bg-error-box/75 text-on-error-box';
    return 'bg-surface-high text-muted';
  }
}
