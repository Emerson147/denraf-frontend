import { Injectable, inject, signal } from '@angular/core';
import { DashboardResponse } from '../models';
import { finalize, tap } from 'rxjs/operators';
import { firstValueFrom } from 'rxjs';
import { ToastService } from './toast.service';
import { ApiService, QueryParams } from './api.service';

@Injectable({
  providedIn: 'root',
})
export class DashboardService {
  private api = inject(ApiService);
  private toastService = inject(ToastService);

  // Estado reactivo (Signal)
  public dashboardData = signal<DashboardResponse | null>(null);
  public isLoading = signal<boolean>(false);

  /**
   * Obtiene los datos del dashboard calculados por el backend.
   * @param periodo puede ser 'hoy', 'semana', 'mes', 'anio' o 'custom'
   */
  async fetchDashboardData(
    periodo: string = 'semana',
    startDate?: string,
    endDate?: string
  ): Promise<void> {
    this.isLoading.set(true);

    try {
      const endpoint = periodo === 'hoy' ? 'dashboard/hoy' : 'dashboard';
      const params: QueryParams =
        periodo === 'hoy'
          ? {}
          : {
              periodo,
              fechaInicio: startDate,
              fechaFin: endDate,
            };

      const request = this.api.get<DashboardResponse>(endpoint, params).pipe(
        tap((data) => this.dashboardData.set(data)),
        finalize(() => this.isLoading.set(false))
      );

      await firstValueFrom(request);
    } catch (error) {
      this.toastService.error('Ocurrió un error al cargar los datos del dashboard financiero.');
      this.isLoading.set(false);
      console.error('Dashboard Error:', error);
    }
  }
}
