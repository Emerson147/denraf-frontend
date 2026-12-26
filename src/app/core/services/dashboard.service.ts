import { DestroyRef, Injectable, effect, inject, signal, untracked } from '@angular/core';
import { DashboardResponse } from '../models';
import { finalize, tap } from 'rxjs/operators';
import { firstValueFrom } from 'rxjs';
import { ToastService } from './toast.service';
import { ApiService, QueryParams } from './api.service';
import { NotificationService } from './notification.service';

interface DashboardQueryState {
  readonly periodo: string;
  readonly startDate?: string;
  readonly endDate?: string;
}

const SALES_SYNC_CHANNEL = 'denraf-sales-sync';

@Injectable({
  providedIn: 'root',
})
export class DashboardService {
  private readonly api = inject(ApiService);
  private readonly toastService = inject(ToastService);
  private readonly notificationService = inject(NotificationService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  // Estado reactivo (Signals)
  readonly dashboardData = signal<DashboardResponse | null>(null);
  readonly isLoading = signal<boolean>(false);
  readonly isRefreshing = signal<boolean>(false);
  readonly error = signal<string | null>(null);
  readonly lastSyncedAt = signal<Date | null>(null);

  private lastQuery: DashboardQueryState = { periodo: 'semana' };
  private syncChannel: BroadcastChannel | null = null;

  constructor() {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.syncChannel = new BroadcastChannel(SALES_SYNC_CHANNEL);
        this.syncChannel.onmessage = (event: MessageEvent<{ type?: string }>) => {
          if (event.data?.type === 'sales-changed' && this.dashboardData() !== null) {
            void this.refreshSilent();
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

    // Multi-device live sync: refresh silently when backend SSE pushes a sales or stock event
    if (this.notificationService?.latestRealtimeEvent) {
      effect(() => {
        const event = this.notificationService!.latestRealtimeEvent();
        if (!event) return;
        if (event.category === 'sales' || event.category === 'stock') {
          untracked(() => {
            if (this.dashboardData() !== null && !this.isRefreshing()) {
              void this.refreshSilent();
            }
          });
        }
      });
    }
  }

  /**
   * Obtiene los datos del dashboard calculados por el backend.
   * @param periodo puede ser 'hoy', 'semana', 'mes', 'anio' o 'custom'
   */
  async fetchDashboardData(
    periodo: string = 'semana',
    startDate?: string,
    endDate?: string,
    silent: boolean = false
  ): Promise<void> {
    this.lastQuery = { periodo, startDate, endDate };
    if (silent) {
      this.isRefreshing.set(true);
    } else {
      this.isLoading.set(true);
      this.error.set(null);
    }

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
        tap((data) => {
          this.dashboardData.set(data);
          this.lastSyncedAt.set(new Date());
          this.error.set(null);
        }),
        finalize(() => {
          this.isLoading.set(false);
          this.isRefreshing.set(false);
        })
      );

      await firstValueFrom(request);
    } catch (err) {
      if (!silent) {
        const message = 'No se pudieron cargar las métricas del dashboard.';
        this.error.set(message);
        this.toastService.error(message);
      }
      this.isLoading.set(false);
      this.isRefreshing.set(false);
      console.error('Dashboard Error:', err);
    }
  }

  refresh(): Promise<void> {
    return this.fetchDashboardData(
      this.lastQuery.periodo,
      this.lastQuery.startDate,
      this.lastQuery.endDate,
      false
    );
  }

  refreshSilent(): Promise<void> {
    return this.fetchDashboardData(
      this.lastQuery.periodo,
      this.lastQuery.startDate,
      this.lastQuery.endDate,
      true
    );
  }

  /**
   * Notifies both the current tab and any other open DenRaf tabs (via BroadcastChannel)
   * that sales changed (created or cancelled) so the Dashboard stays live in real time.
   */
  notifySalesChanged(): void {
    try {
      this.syncChannel?.postMessage({ type: 'sales-changed', at: Date.now() });
    } catch {
      // Ignore closed channel errors in teardown/test environments
    }

    if (this.dashboardData() !== null) {
      void this.refreshSilent();
    }
  }
}
