import { Injectable, signal, inject, DestroyRef } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorHandlerService } from './error-handler.service';
import { ToastService } from './toast.service';
import { ApiService, QueryParams } from './api.service';

const SALES_SYNC_CHANNEL = 'denraf-sales-sync';

export interface ReporteVentas {
  ingresosTotales: number;
  gananciaNeta: number;
  productosVendidos: number;
  totalVentas: number;
  ticketPromedio: number;
  crecimientoSemanal: number;

  ventasPorDia: Record<string, number>;
  ventasPorSemana: Record<string, number>;

  nombreFeriaJueves: string;
  nombreFeriaDomingo: string;
  ventasFerias: number;
  gananciaFerias: number;
  ventasTienda: number;
  gananciaTienda: number;
  ingresosFeriaJueves?: number;
  ingresosFeriaDomingo?: number;
  mejorFeria: string;
  ingresosMejorFeria: number;

  topProductos: { nombre: string; categoria: string; unidadesVendidas: number; ingresos: number; margen: number }[];
  ventasPorCategoria: Record<string, number>;
  ventasPorVendedor: { nombre: string; totalVentas: number; totalIngresos: number; ticketPromedio: number; participacion: number }[];

  productosA: { nombre: string; categoria: string; unidades: number; ingresos: number; porcentajeDelTotal: number; clasificacion: string }[];
  productosB: { nombre: string; categoria: string; unidades: number; ingresos: number; porcentajeDelTotal: number; clasificacion: string }[];
  productosC: { nombre: string; categoria: string; unidades: number; ingresos: number; porcentajeDelTotal: number; clasificacion: string }[];

  promedioMovilJueves: number;
  promedioMovilDomingo: number;
  tendenciaJueves?: string;
  tendenciaDomingo?: string;
  proximaFeria: string;
  prediccionProximaFeria: number;
  tendenciaProximaFeria?: string;
  confianzaProximaFeria?: string;

  ventasAnuladas?: number;
  montoAnuladas?: number;
  totalDescuentos?: number;
  ventasPorMetodoPago?: Record<string, number>;
  ventasPorHora?: { diaSemana: string; hora: number; cantidadVentas: number; ingresos: number }[];

  desde: string;
  hasta: string;
  periodo: string;
}

@Injectable({
  providedIn: 'root',
})
export class ReportService {
  private readonly api = inject(ApiService);
  private readonly errorHandler = inject(ErrorHandlerService);
  private readonly toastService = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private syncChannel: BroadcastChannel | null = null;

  public readonly reportData = signal<ReporteVentas | null>(null);
  public readonly isLoading = signal<boolean>(false);
  public readonly isRefreshing = signal<boolean>(false);
  public readonly error = signal<string | null>(null);
  public readonly currentPeriod = signal<string>('semana');
  public readonly currentDesde = signal<string | null>(null);
  public readonly currentHasta = signal<string | null>(null);

  constructor() {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.syncChannel = new BroadcastChannel(SALES_SYNC_CHANNEL);
        this.syncChannel.onmessage = (event: MessageEvent<{ type?: string }>) => {
          if (event.data?.type === 'sales-changed' && this.reportData()) {
            this.refreshSilent();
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
  }

  /**
   * Carga dinámica de las métricas desde Spring Boot
   */
  async fetchReport(
    periodo: string = 'semana',
    startDate?: string,
    endDate?: string,
    options: { silent?: boolean } = {}
  ): Promise<void> {
    const silent = options.silent ?? false;
    if (silent) {
      this.isRefreshing.set(true);
    } else {
      this.isLoading.set(true);
    }
    this.error.set(null);
    this.currentPeriod.set(periodo);
    this.currentDesde.set(startDate || null);
    this.currentHasta.set(endDate || null);

    try {
      const params: QueryParams = {
        periodo,
        desde: periodo !== 'hoy' && startDate && endDate ? `${startDate}T00:00:00` : undefined,
        hasta: periodo !== 'hoy' && startDate && endDate ? `${endDate}T23:59:59` : undefined,
      };

      const response = await firstValueFrom(this.api.get<ReporteVentas>('reportes', params));
      this.reportData.set(response);
    } catch (err) {
      const message = 'No se pudo cargar el reporte financiero. Verifica tu conexión e intenta nuevamente.';
      this.error.set(message);
      if (!silent) {
        this.errorHandler.handleError(err as Error, 'cargar reporte financiero');
      }
    } finally {
      this.isLoading.set(false);
      this.isRefreshing.set(false);
    }
  }

  async refresh(): Promise<void> {
    await this.fetchReport(
      this.currentPeriod(),
      this.currentDesde() || undefined,
      this.currentHasta() || undefined
    );
  }

  async refreshSilent(): Promise<void> {
    await this.fetchReport(
      this.currentPeriod(),
      this.currentDesde() || undefined,
      this.currentHasta() || undefined,
      { silent: true }
    );
  }

  /**
   * Dispara una solicitud directa para descargar el reporte oficial en Excel desde Spring Boot.
   */
  descargarExcel(): void {
    this.toastService.info('Generando Excel en el servidor...', 3000, { title: 'Exportar' });

    const isCustom =
      this.currentPeriod() === 'custom' && this.currentDesde() && this.currentHasta();
    const params: QueryParams = {
      periodo: this.currentPeriod(),
      desde: isCustom ? `${this.currentDesde()}T00:00:00` : undefined,
      hasta: isCustom ? `${this.currentHasta()}T23:59:59` : undefined,
    };

    this.api.getBlob('reportes/exportar/excel', params).subscribe({
      next: (blob) => {
        const dlUrl = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = dlUrl;
        a.download = `reporte-denraf-${this.currentPeriod()}.xlsx`;
        a.click();
        window.URL.revokeObjectURL(dlUrl);
        this.toastService.success('Excel descargado correctamente');
      },
      error: (err) =>
        this.errorHandler.handleError(err?.message || 'Error desconocido', 'descargar Excel'),
    });
  }
}
