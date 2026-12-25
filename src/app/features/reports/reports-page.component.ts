import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { NgApexchartsModule, ApexOptions } from 'ng-apexcharts';
import { ReportService } from '../../core/services/report.service';
import { ApexChartConfigService } from '../../core/services/apex-chart-config.service';
import { BackendAuthService, UserDTO } from '../../core/services/backend-auth.service';
import { SalesService } from '../../core/services/sales.service';
import { ProductService } from '../../core/services/product.service';
import { toLocalDateString } from '../../core/utils/date.utils';
import {
  PeriodSelectorComponent,
  UiExportMenuComponent,
  UiPageHeaderComponent,
  UiSkeletonComponent,
} from '../../shared/ui';
import { Period } from '../../shared/ui/period-selector/period-selector.component';
import { M3CardComponent } from '../../shared/components/card/card.component';
import { M3ButtonComponent } from '../../shared/components/button/button.component';
import {
  M3ButtonGroupComponent,
  M3ButtonGroupOption,
} from '../../shared/components/button/button-group.component';
import { M3TabsComponent, M3TabItem } from '../../shared/components/tabs/tabs.component';
import { M3LinearProgressComponent } from '../../shared/components/progress/linear-progress.component';
import {
  TopProductSortKey,
  buildAbcBreakdown,
  buildCategoryBreakdown,
  buildHeatmapMatrix,
  buildPaymentBreakdown,
  buildReportsExportSections,
  computeNextFairSchedule,
  computeRealProfitSeries,
  enrichTopProducts,
  filterSalesByReportWindow,
  findBestSalesDay,
  mergeVendorsPerformance,
  normalizeFairCityName,
  resolveOperationalMetrics,
  sortTopProducts,
} from './domain/reports.rules';

export type ReportLens = 'finanzas' | 'catalogo' | 'operacion';
export type ReportInsightsTab = 'prediccion' | 'tendencia';
export type AbcFilterClass = 'ALL' | 'A' | 'B' | 'C';

const REPORT_LENSES: M3TabItem[] = [
  { id: 'finanzas', label: 'Finanzas y Canales', icon: 'account_balance' },
  { id: 'catalogo', label: 'Catálogo y ABC', icon: 'checkroom' },
  { id: 'operacion', label: 'Equipo, Ferias y Horas', icon: 'groups' },
];

const INSIGHTS_TABS: M3TabItem[] = [
  { id: 'prediccion', label: 'Próxima Feria', icon: 'auto_graph' },
  { id: 'tendencia', label: 'Tendencia', icon: 'trending_up' },
];

const PRODUCT_SORT_OPTIONS: M3ButtonGroupOption[] = [
  { id: 'revenue', label: 'Ingresos', icon: 'payments' },
  { id: 'margin', label: 'Margen %', icon: 'percent' },
  { id: 'units', label: 'Unidades', icon: 'inventory_2' },
];

@Component({
  selector: 'app-reports-page',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    NgApexchartsModule,
    UiPageHeaderComponent,
    UiExportMenuComponent,
    UiSkeletonComponent,
    PeriodSelectorComponent,
    M3CardComponent,
    M3ButtonComponent,
    M3ButtonGroupComponent,
    M3TabsComponent,
    M3LinearProgressComponent,
  ],
  templateUrl: './reports-page.component.html',
  styleUrl: './reports-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReportsPageComponent implements OnInit {
  public readonly reportService = inject(ReportService);
  private readonly apexConfigService = inject(ApexChartConfigService);
  private readonly authService = inject(BackendAuthService);
  private readonly salesService = inject(SalesService);
  private readonly productService = inject(ProductService);

  readonly reportLenses = REPORT_LENSES;
  readonly insightsTabs = INSIGHTS_TABS;
  readonly productSortOptions = PRODUCT_SORT_OPTIONS;

  readonly loading = computed(() => this.reportService.isLoading());
  readonly refreshing = computed(() => this.reportService.isRefreshing());
  readonly error = computed(() => this.reportService.error());
  readonly reportData = computed(() => this.reportService.reportData());
  readonly systemUsers = signal<UserDTO[]>([]);

  readonly activeLens = signal<ReportLens>('finanzas');
  readonly activeInsightsTab = signal<ReportInsightsTab>('prediccion');
  readonly activeAbcFilter = signal<AbcFilterClass>('ALL');
  readonly productSortBy = signal<TopProductSortKey>('revenue');

  ngOnInit(): void {
    this.reportService.fetchReport('semana');

    this.authService.getUsers().subscribe({
      next: (users) => this.systemUsers.set(users),
      error: (err) => console.error('Error cargando usuarios para reportes:', err),
    });
  }

  onPeriodChange(period: Period): void {
    if (period.option === 'today') {
      this.reportService.fetchReport('hoy');
    } else if (period.option === 'week') {
      this.reportService.fetchReport('semana');
    } else if (period.option === 'month') {
      this.reportService.fetchReport('mes');
    } else if (period.option === 'custom') {
      const startStr = toLocalDateString(period.startDate);
      const endStr = toLocalDateString(period.endDate);
      this.reportService.fetchReport('custom', startStr, endStr);
    }
  }

  onLensChange(lensId: string): void {
    if (lensId === 'finanzas' || lensId === 'catalogo' || lensId === 'operacion') {
      this.activeLens.set(lensId);
    }
  }

  onInsightsTabChange(tabId: string): void {
    if (tabId === 'prediccion' || tabId === 'tendencia') {
      this.activeInsightsTab.set(tabId);
    }
  }

  onProductSortChange(selection: string[]): void {
    const next = selection[0];
    if (next === 'revenue' || next === 'margin' || next === 'units') {
      this.productSortBy.set(next);
    }
  }

  toggleAbcFilter(cls: 'A' | 'B' | 'C'): void {
    this.activeAbcFilter.update((current) => (current === cls ? 'ALL' : cls));
  }

  refreshReport(): void {
    this.reportService.refresh();
  }

  descargarExcel(): void {
    this.reportService.descargarExcel();
  }

  // --- Period Sales Cross-Reference ---
  readonly periodSales = computed(() =>
    filterSalesByReportWindow(this.salesService.allSales(), this.reportData())
  );

  // --- Executive P&L KPIs ---
  readonly totalRevenue = computed(() => this.reportData()?.ingresosTotales || 0);
  readonly totalProfit = computed(() => this.reportData()?.gananciaNeta || 0);
  readonly totalCostOfGoods = computed(() =>
    Math.max(0, this.totalRevenue() - this.totalProfit())
  );
  readonly totalProductsSold = computed(() => this.reportData()?.productosVendidos || 0);

  readonly profitMargin = computed(() => {
    const rev = this.totalRevenue();
    return rev > 0 ? Math.max(0, Math.min(100, (this.totalProfit() / rev) * 100)) : 0;
  });

  readonly costShare = computed(() => Math.max(0, 100 - this.profitMargin()));

  readonly operationalMetrics = computed(() =>
    resolveOperationalMetrics(this.reportData(), this.periodSales())
  );

  readonly bestSalesDay = computed(() => findBestSalesDay(this.reportData()?.ventasPorDia));

  readonly headerSubtitle = computed(() => {
    const periodMap: Record<string, string> = {
      hoy: 'Hoy',
      semana: 'Últimos 7 días',
      mes: 'Mes actual',
      custom: 'Rango personalizado',
    };
    const label = periodMap[this.reportService.currentPeriod()] || 'Período activo';
    const count = this.reportData()?.totalVentas || 0;
    return `${label} · ${count} ventas válidas · Análisis financiero`;
  });

  readonly weekComparison = computed(() => {
    const change = this.reportData()?.crecimientoSemanal || 0;
    return {
      percentage: Math.abs(change),
      isPositive: change >= 0,
      isNeutral: change === 0,
      arrow: change > 0 ? '↗' : change < 0 ? '↘' : '→',
    };
  });

  // --- Channels (Ferias vs Tienda — Harmonized M3 Tonal) ---
  readonly fairComparison = computed(() => {
    const report = this.reportData();
    const fairRev = report?.ventasFerias || 0;
    const fairProfit = report?.gananciaFerias || 0;
    const storeRev = report?.ventasTienda || 0;
    const storeProfit = report?.gananciaTienda || 0;

    return {
      ferias: {
        revenue: fairRev,
        profit: fairProfit,
        margin: fairRev > 0 ? (fairProfit / fairRev) * 100 : 0,
        thursdayName: normalizeFairCityName(report?.nombreFeriaJueves, 'Acobamba'),
        thursdayRevenue: report?.ingresosFeriaJueves ?? null,
        sundayName: normalizeFairCityName(report?.nombreFeriaDomingo, 'Paucará'),
        sundayRevenue: report?.ingresosFeriaDomingo ?? null,
      },
      tienda: {
        revenue: storeRev,
        profit: storeProfit,
        margin: storeRev > 0 ? (storeProfit / storeRev) * 100 : 0,
      },
      mejorFeria: report?.mejorFeria || 'Sin datos',
      ingresosMejorFeria: report?.ingresosMejorFeria || 0,
    };
  });

  readonly totalChannelRevenue = computed(
    () => this.fairComparison().ferias.revenue + this.fairComparison().tienda.revenue
  );

  readonly fairPercentage = computed(() => {
    const total = this.totalChannelRevenue();
    return total > 0 ? (this.fairComparison().ferias.revenue / total) * 100 : 0;
  });

  readonly storePercentage = computed(() => {
    const total = this.totalChannelRevenue();
    return total > 0 ? (this.fairComparison().tienda.revenue / total) * 100 : 0;
  });

  // --- Catalog, Categories, ABC & Payments ---
  readonly topProducts = computed(() => {
    const enriched = enrichTopProducts(this.reportData(), this.productService.products());
    return sortTopProducts(enriched, this.productSortBy());
  });

  readonly categoryBreakdown = computed(() => buildCategoryBreakdown(this.reportData()));

  readonly paymentBreakdown = computed(() =>
    buildPaymentBreakdown(this.reportData(), this.periodSales())
  );

  readonly abcData = computed(() => buildAbcBreakdown(this.reportData()));
  readonly abcSummary = computed(() => this.abcData().summary);
  readonly filteredAbcRows = computed(() => {
    const filter = this.activeAbcFilter();
    const rows = this.abcData().rows;
    return filter === 'ALL' ? rows : rows.filter((r) => r.class === filter);
  });

  // --- Team Vendors ---
  readonly vendorSalesWithPercentage = computed(() =>
    mergeVendorsPerformance(this.reportData()?.ventasPorVendedor, this.systemUsers())
  );

  // --- Fair Intelligence ---
  readonly nextFairPrediction = computed(() => computeNextFairSchedule(this.reportData()));

  readonly fairTrend = computed(() => {
    const r = this.reportData();
    const thuAvg = r?.promedioMovilJueves || 0;
    const sunAvg = r?.promedioMovilDomingo || 0;
    const maxAvg = Math.max(thuAvg, sunAvg, 1);
    return {
      thursday: {
        name: normalizeFairCityName(r?.nombreFeriaJueves, 'Acobamba'),
        average: thuAvg,
        trend: r?.tendenciaJueves || 'Estable',
        barPercent: Math.round((thuAvg / maxAvg) * 100),
      },
      sunday: {
        name: normalizeFairCityName(r?.nombreFeriaDomingo, 'Paucará'),
        average: sunAvg,
        trend: r?.tendenciaDomingo || 'Estable',
        barPercent: Math.round((sunAvg / maxAvg) * 100),
      },
    };
  });

  // --- Heatmap ---
  readonly heatmapSummary = computed(() =>
    buildHeatmapMatrix(this.reportData()?.ventasPorHora, this.periodSales())
  );

  readonly heatmapHourSpanLabel = computed(() => {
    const firstRow = this.heatmapSummary().series[0]?.data;
    if (!firstRow?.length) return '08:00 – 20:00';
    return `${firstRow[0].x} – ${firstRow[firstRow.length - 1].x}`;
  });

  // --- Numeric Export Dataset ---
  readonly exportData = computed(() =>
    buildReportsExportSections(
      this.reportData(),
      this.vendorSalesWithPercentage(),
      this.paymentBreakdown(),
      this.operationalMetrics()
    )
  );

  // --- Synchronized OKLCH Palette ---
  readonly donutPalette = computed(() => {
    const c = this.apexConfigService.getColors();
    return [c.primary, c.accent, c.success, c.warning, c.info, c.purple, c.amber];
  });

  sliceColor(index: number): string {
    const palette = this.donutPalette();
    return palette[index % palette.length];
  }

  // --- Reactive OKLCH ApexCharts ---
  readonly weeklyChartOptions = computed<ApexOptions>(() => {
    const dailyMap = this.reportData()?.ventasPorDia || {};
    const categories =
      Object.keys(dailyMap).length > 0
        ? Object.keys(dailyMap)
        : ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
    const revenueData =
      Object.values(dailyMap).length > 0 ? Object.values(dailyMap) : [0, 0, 0, 0, 0, 0, 0];
    const realProfitData = computeRealProfitSeries(
      revenueData,
      this.totalRevenue(),
      this.totalProfit()
    );

    return this.apexConfigService.getAreaChartConfig({
      series: [
        { name: 'Ingresos', data: revenueData },
        { name: 'Ganancia Neta', data: realProfitData },
      ],
      categories,
      height: 300,
    });
  });

  readonly categoriesChartOptions = computed<ApexOptions>(() => {
    const slices = this.categoryBreakdown();
    return this.apexConfigService.getDonutChartConfig({
      series: slices.length ? slices.map((s) => s.amount) : [1],
      labels: slices.length ? slices.map((s) => s.label) : ['Sin datos'],
      colors: this.donutPalette(),
      showLegend: false,
      height: 205,
    });
  });

  readonly vendorChartOptions = computed<ApexOptions>(() => {
    const vendors = this.vendorSalesWithPercentage().slice(0, 6);
    const dynamicHeight = Math.max(130, Math.min(240, vendors.length * 46 + 64));
    return this.apexConfigService.getBarChartConfig({
      series: [{ name: 'Ingresos', data: vendors.map((v) => v.revenue) }],
      categories: vendors.map((v) => v.name),
      horizontal: true,
      height: dynamicHeight,
    });
  });

  readonly heatmapChartOptions = computed<ApexOptions>(() => {
    const matrix = this.heatmapSummary();
    return this.apexConfigService.getHeatmapChartConfig({
      series: matrix.series,
      maxValue: matrix.maxValue,
      height: 285,
    });
  });

  trendToneClass(trend: string): string {
    const lower = (trend || '').toLowerCase();
    if (lower.includes('crec') || lower.includes('alza') || lower.includes('positiv')) {
      return 'trend-pill--up';
    }
    if (lower.includes('desc') || lower.includes('baja') || lower.includes('negativ')) {
      return 'trend-pill--down';
    }
    return 'trend-pill--flat';
  }

  trendIcon(trend: string): string {
    const lower = (trend || '').toLowerCase();
    if (lower.includes('crec') || lower.includes('alza') || lower.includes('positiv')) {
      return 'trending_up';
    }
    if (lower.includes('desc') || lower.includes('baja') || lower.includes('negativ')) {
      return 'trending_down';
    }
    return 'trending_flat';
  }

  marginBadgeClass(margin: number): string {
    if (margin >= 40) return 'margin-badge--high';
    if (margin >= 25) return 'margin-badge--mid';
    return 'margin-badge--low';
  }
}
