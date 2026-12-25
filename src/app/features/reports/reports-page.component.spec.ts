import { Component, Input, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { provideRouter } from '@angular/router';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { NgApexchartsModule } from 'ng-apexcharts';
import { ReportsPageComponent } from './reports-page.component';
import { ReportService, ReporteVentas } from '../../core/services/report.service';
import { BackendAuthService } from '../../core/services/backend-auth.service';
import { ApexChartConfigService } from '../../core/services/apex-chart-config.service';
import { SalesService } from '../../core/services/sales.service';
import { ProductService } from '../../core/services/product.service';
import { Product, Sale } from '../../core/models';

@Component({
  selector: 'apx-chart',
  standalone: true,
  template: '',
})
class MockApxChartComponent {
  @Input() series: unknown;
  @Input() chart: unknown;
  @Input() xaxis: unknown;
  @Input() yaxis: unknown;
  @Input() colors: unknown;
  @Input() fill: unknown;
  @Input() stroke: unknown;
  @Input() grid: unknown;
  @Input() tooltip: unknown;
  @Input() dataLabels: unknown;
  @Input() labels: unknown;
  @Input() plotOptions: unknown;
  @Input() legend: unknown;
}

describe('ReportsPageComponent', () => {
  let fixture: ComponentFixture<ReportsPageComponent>;
  let component: ReportsPageComponent;

  const mockReport: ReporteVentas = {
    ingresosTotales: 1000,
    gananciaNeta: 450,
    productosVendidos: 10,
    totalVentas: 5,
    ticketPromedio: 200,
    crecimientoSemanal: 12,
    ventasPorDia: { Lun: 500, Mar: 500 },
    ventasPorSemana: {},
    nombreFeriaJueves: 'Acobamba',
    nombreFeriaDomingo: 'Paucará',
    ventasFerias: 600,
    gananciaFerias: 270,
    ventasTienda: 400,
    gananciaTienda: 180,
    ingresosFeriaJueves: 600,
    ingresosFeriaDomingo: 0,
    mejorFeria: 'Acobamba',
    ingresosMejorFeria: 600,
    topProductos: [
      { nombre: 'Casaca', categoria: 'General', unidadesVendidas: 5, ingresos: 600, margen: 45 },
    ],
    ventasPorCategoria: { General: 1000 },
    ventasPorVendedor: [
      { nombre: 'Emerson', totalVentas: 5, totalIngresos: 1000, ticketPromedio: 200, participacion: 100 },
    ],
    productosA: [
      { nombre: 'Casaca', categoria: 'General', unidades: 5, ingresos: 600, porcentajeDelTotal: 60, clasificacion: 'A' },
    ],
    productosB: [],
    productosC: [
      { nombre: 'Polo', categoria: 'General', unidades: 2, ingresos: 100, porcentajeDelTotal: 10, clasificacion: 'C' },
    ],
    promedioMovilJueves: 600,
    promedioMovilDomingo: 400,
    tendenciaJueves: 'Creciente',
    tendenciaDomingo: 'Estable',
    proximaFeria: 'Acobamba',
    prediccionProximaFeria: 700,
    tendenciaProximaFeria: 'Creciente',
    confianzaProximaFeria: 'Alta',
    ventasAnuladas: 0,
    totalDescuentos: 20,
    ventasPorMetodoPago: { cash: 400, yape: 600 },
    ventasPorHora: [{ diaSemana: 'Jueves', hora: 11, cantidadVentas: 3, ingresos: 600 }],
    desde: '2026-12-18T00:00:00',
    hasta: '2026-12-25T23:59:59',
    periodo: 'semana',
  };

  let reportServiceMock: {
    reportData: ReturnType<typeof signal<ReporteVentas | null>>;
    isLoading: ReturnType<typeof signal<boolean>>;
    isRefreshing: ReturnType<typeof signal<boolean>>;
    error: ReturnType<typeof signal<string | null>>;
    currentPeriod: ReturnType<typeof signal<string>>;
    fetchReport: ReturnType<typeof vi.fn>;
    refresh: ReturnType<typeof vi.fn>;
    descargarExcel: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    reportServiceMock = {
      reportData: signal<ReporteVentas | null>(mockReport),
      isLoading: signal(false),
      isRefreshing: signal(false),
      error: signal<string | null>(null),
      currentPeriod: signal('semana'),
      fetchReport: vi.fn().mockResolvedValue(undefined),
      refresh: vi.fn().mockResolvedValue(undefined),
      descargarExcel: vi.fn(),
    };

    const salesMock = {
      allSales: signal<Sale[]>([]).asReadonly(),
    };

    const productsMock = {
      products: signal<Product[]>([
        { id: 'p1', name: 'Casaca', image: 'https://cdn.example/casaca.jpg' } as Product,
      ]).asReadonly(),
    };

    await TestBed.configureTestingModule({
      imports: [ReportsPageComponent],
      providers: [
        provideRouter([]),
        { provide: ReportService, useValue: reportServiceMock },
        { provide: BackendAuthService, useValue: { getUsers: () => of([]) } },
        { provide: SalesService, useValue: salesMock },
        { provide: ProductService, useValue: productsMock },
        ApexChartConfigService,
      ],
    })
      .overrideComponent(ReportsPageComponent, {
        remove: { imports: [NgApexchartsModule] },
        add: { imports: [MockApxChartComponent] },
      })
      .compileComponents();

    fixture = TestBed.createComponent(ReportsPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('fetches weekly report on init, computes real profit margin, and enriches product images', () => {
    expect(reportServiceMock.fetchReport).toHaveBeenCalledWith('semana');
    expect(component.profitMargin()).toBe(45);
    expect(component.totalCostOfGoods()).toBe(550);
    expect(component.topProducts()[0].image).toBe('https://cdn.example/casaca.jpg');

    const series = component.weeklyChartOptions().series as { name: string; data: number[] }[];
    expect(series[1].data).toEqual([225, 225]);
  });

  it('uses local date formatting (no UTC shift) on custom period selection', () => {
    component.onPeriodChange({
      option: 'custom',
      label: 'Personalizado',
      startDate: new Date(2026, 11, 1, 22, 30, 0),
      endDate: new Date(2026, 11, 25, 22, 30, 0),
    });

    expect(reportServiceMock.fetchReport).toHaveBeenCalledWith(
      'custom',
      '2026-12-01',
      '2026-12-25'
    );
  });

  it('switches BI lenses, sorts top products, toggles ABC filters, and exposes payment mix + heatmap peak', () => {
    expect(component.activeLens()).toBe('finanzas');
    expect(component.paymentBreakdown().map((p) => p.label)).toEqual(['Yape', 'Efectivo']);

    component.onLensChange('catalogo');
    expect(component.activeLens()).toBe('catalogo');

    component.onProductSortChange(['margin']);
    expect(component.productSortBy()).toBe('margin');

    component.toggleAbcFilter('A');
    expect(component.filteredAbcRows()).toHaveLength(1);
    component.toggleAbcFilter('A');
    expect(component.filteredAbcRows()).toHaveLength(2);

    component.onLensChange('operacion');
    expect(component.activeLens()).toBe('operacion');

    component.onInsightsTabChange('tendencia');
    expect(component.activeInsightsTab()).toBe('tendencia');

    expect(component.heatmapSummary().peakDay).toBe('Jueves');
    expect(component.heatmapSummary().peakHour).toBe('11:00');
  });
});
