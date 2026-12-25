import { Injectable, inject, signal } from '@angular/core';
import { DashboardResponse } from '../models';
import { finalize, tap } from 'rxjs/operators';
import { firstValueFrom } from 'rxjs';
import { ToastService } from './toast.service';
import { ApiService, QueryParams } from './api.service';

interface DashboardQueryState {
  readonly periodo: string;
  readonly startDate?: string;
  readonly endDate?: string;
}

@Injectable({
  providedIn: 'root',
})
export class DashboardService {
  private readonly api = inject(ApiService);
  private readonly toastService = inject(ToastService);

  // Estado reactivo (Signals)
  readonly dashboardData = signal<DashboardResponse | null>(null);
  readonly isLoading = signal<boolean>(false);
  readonly error = signal<string | null>(null);

  private lastQuery: DashboardQueryState = { periodo: 'semana' };

  /**
   * Obtiene los datos del dashboard calculados por el backend.
   * @param periodo puede ser 'hoy', 'semana', 'mes', 'anio' o 'custom'
   */
  async fetchDashboardData(
    periodo: string = 'semana',
    startDate?: string,
    endDate?: string
  ): Promise<void> {
    this.lastQuery = { periodo, startDate, endDate };
    this.isLoading.set(true);
    this.error.set(null);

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
    } catch (err) {
      const message = 'No se pudieron cargar las métricas del dashboard.';
      this.error.set(message);
      this.toastService.error(message);
      this.isLoading.set(false);
      console.error('Dashboard Error:', err);
    }
  }

  refresh(): Promise<void> {
    return this.fetchDashboardData(
      this.lastQuery.periodo,
      this.lastQuery.startDate,
      this.lastQuery.endDate
    );
  }
}
