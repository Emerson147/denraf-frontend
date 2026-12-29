import { Injectable, signal, inject, computed, DestroyRef, effect, untracked } from '@angular/core';
import { InventoryMovement, SpringPage } from '../models';
import { ErrorHandlerService } from './error-handler.service';
import { firstValueFrom } from 'rxjs';
import { ProductService } from './product.service';
import { ApiService } from './api.service';
import { NotificationService } from './notification.service';
import { BackendAuthService } from './backend-auth.service';

const SALES_SYNC_CHANNEL = 'denraf-sales-sync';

export interface MovementQueryOptions {
  readonly search?: string;
  readonly startDate?: string | null;
  readonly endDate?: string | null;
  readonly silent?: boolean;
}

export interface MovementBatchLineInput {
  readonly type: 'entrada' | 'ajuste';
  readonly data: Omit<InventoryMovement, 'id' | 'movementNumber' | 'date' | 'type'>;
}

/**
 * 🚀 InventoryMovementService - Gestión Paginada y Atómica desde Spring Boot
 *
 * Estrategia:
 * 1. Single Source of Truth (PostgreSQL via REST + búsqueda/fechas server-side).
 * 2. Operación en lote transaccional (`POST /api/movimientos/lote`).
 * 3. Sincronización multi-pestaña (`BroadcastChannel`) y multi-dispositivo (SSE `stock`).
 */
@Injectable({
  providedIn: 'root',
})
export class InventoryMovementService {
  private api = inject(ApiService);
  private errorHandler = inject(ErrorHandlerService);
  private productService = inject(ProductService);
  private notificationService = inject(NotificationService, { optional: true });
  private authService = inject(BackendAuthService, { optional: true });
  private destroyRef = inject(DestroyRef);
  private syncChannel: BroadcastChannel | null = null;
  private hasLoadedOnce = false;

  constructor() {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.syncChannel = new BroadcastChannel(SALES_SYNC_CHANNEL);
        this.syncChannel.onmessage = (event: MessageEvent<{ type?: string }>) => {
          if (event.data?.type === 'sales-changed' && this.hasLoadedOnce && this.canSync()) {
            this.refreshSilent().catch(() => {});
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

    if (this.notificationService?.latestRealtimeEvent) {
      effect(() => {
        const event = this.notificationService!.latestRealtimeEvent();
        if (!event || event.category !== 'stock') return;
        untracked(() => {
          if (this.hasLoadedOnce && this.canSync() && !this.isLoading() && !this.isRefreshing()) {
            this.refreshSilent().catch(() => {});
          }
        });
      });
    }
  }

  private canSync(): boolean {
    return this.authService ? this.authService.isAuthenticated() : true;
  }

  notifyInventoryChanged(): void {
    try {
      this.syncChannel?.postMessage({ type: 'sales-changed' });
    } catch {
      // Ignore closed channel
    }
  }

  // --- ESTADO REACTIVO PAGINADO ---
  private movementsSignal = signal<InventoryMovement[]>([]);
  public totalElements = signal<number>(0);
  public totalPages = signal<number>(0);
  public currentPage = signal<number>(0);
  public pageSize = signal<number>(20);
  public isLoading = signal<boolean>(false);
  public isRefreshing = signal<boolean>(false);

  // Filtros Persistentes Server-Side
  public currentTypeFilter = signal<string | null>(null);
  public currentSearchFilter = signal<string>('');
  public currentDateRange = signal<{ readonly start: string; readonly end: string } | null>(null);

  // API pública
  readonly movements = this.movementsSignal.asReadonly();

  // Computados
  entradas = computed(() => this.movementsSignal().filter((m) => m.type === 'entrada'));
  ajustes = computed(() => this.movementsSignal().filter((m) => m.type === 'ajuste'));

  /**
   * 🔄 Fetch Paginated Movements from Spring Boot (Server-Side Pagination + Search + Dates)
   */
  async fetchPaginatedMovements(
    page: number = 0,
    size: number = this.pageSize(),
    type?: string,
    options?: MovementQueryOptions
  ): Promise<void> {
    const silent = options?.silent === true;
    if (silent) {
      this.isRefreshing.set(true);
    } else {
      this.isLoading.set(true);
    }

    this.currentTypeFilter.set(type ?? null);

    if (options && options.search !== undefined) {
      this.currentSearchFilter.set(options.search.trim());
    }
    if (options && (options.startDate !== undefined || options.endDate !== undefined)) {
      const s = options.startDate?.trim() || '';
      const e = options.endDate?.trim() || '';
      this.currentDateRange.set(s && e ? { start: s, end: e } : null);
    }

    const activeSearch = this.currentSearchFilter();
    const activeRange = this.currentDateRange();

    try {
      const response = await firstValueFrom(
        this.api.get<SpringPage<InventoryMovement> | InventoryMovement[]>('movimientos', {
          page,
          size,
          sortBy: 'createdAt',
          sortDir: 'desc',
          type,
          search: activeSearch || undefined,
          desde: activeRange ? `${activeRange.start}T00:00:00` : undefined,
          hasta: activeRange ? `${activeRange.end}T23:59:59` : undefined,
        })
      );
      this.hasLoadedOnce = true;
      const isArray = Array.isArray(response);
      const items = isArray ? response : response.content || [];
      this.movementsSignal.set(items);

      // Soporta tanto Spring Boot clásico (campos en raíz) como Spring Boot 3.3+ VIA_DTO (`response.page.*`)
      const pageMeta = !isArray ? response.page : undefined;
      const resolvedSize = isArray ? size : (pageMeta?.size ?? response.size ?? size);
      const resolvedNumber = isArray ? 0 : (pageMeta?.number ?? response.number ?? page);
      const resolvedTotalElements = isArray
        ? items.length
        : Math.max(pageMeta?.totalElements ?? response.totalElements ?? 0, items.length);
      const resolvedTotalPages = isArray
        ? 1
        : (pageMeta?.totalPages ??
            response.totalPages ??
            Math.max(1, Math.ceil(resolvedTotalElements / Math.max(1, resolvedSize))));

      this.totalElements.set(resolvedTotalElements);
      this.totalPages.set(resolvedTotalPages);
      this.currentPage.set(resolvedNumber);
      this.pageSize.set(resolvedSize);
    } catch (error) {
      if (!silent) {
        this.errorHandler.handleError(error as Error, 'Error cargando historial de movimientos');
      }
    } finally {
      if (silent) {
        this.isRefreshing.set(false);
      } else {
        this.isLoading.set(false);
      }
    }
  }

  /**
   * 🔄 Recarga silenciosa en segundo plano (SSE / BroadcastChannel)
   */
  async refreshSilent(): Promise<void> {
    await this.fetchPaginatedMovements(
      this.currentPage(),
      this.pageSize(),
      this.currentTypeFilter() || undefined,
      { silent: true }
    );
  }

  /**
   * 🔄 Cambiar la cantidad de ítems a visualizar por página
   */
  async changePageSize(newSize: number): Promise<void> {
    this.pageSize.set(newSize);
    await this.fetchPaginatedMovements(0, newSize, this.currentTypeFilter() || undefined);
  }

  /**
   * 📦 Registrar lote atómico (compra por curva o ajuste múltiple) en 1 sola transacción
   */
  async registerBatch(lines: readonly MovementBatchLineInput[]): Promise<InventoryMovement[] | null> {
    if (!lines.length) return [];

    try {
      this.isLoading.set(true);

      const items = lines.map(({ type, data }) => ({
        type,
        productId: data.productId,
        varianteId: data.varianteId ?? data.variantId ?? undefined,
        quantity: data.quantity,
        reason: data.reason,
        supplier: data.supplier || undefined,
        invoice: data.invoice || undefined,
        unitCost: data.unitCost ?? data.cost,
        notes: data.notes || undefined,
      }));

      const result = await firstValueFrom(
        this.api.post<InventoryMovement[]>('movimientos/lote', { items })
      );

      await Promise.all([
        this.fetchPaginatedMovements(0, this.pageSize(), this.currentTypeFilter() || undefined),
        this.productService.forceSync(),
      ]);
      this.notifyInventoryChanged();

      return result;
    } catch (error) {
      this.errorHandler.handleError(error as Error, 'registrar lote de movimientos');
      return null;
    } finally {
      this.isLoading.set(false);
    }
  }

  /**
   * 📥 Registrar entrada de inventario vía API
   */
  async registerEntrada(
    entrada: Omit<InventoryMovement, 'id' | 'movementNumber' | 'date' | 'type'>,
    skipStockUpdate: boolean = false
  ): Promise<InventoryMovement | null> {
    return this.createMovement('entrada', entrada, skipStockUpdate);
  }

  /**
   * 🔧 Registrar ajuste de inventario vía API
   */
  async registerAjuste(
    ajuste: Omit<InventoryMovement, 'id' | 'movementNumber' | 'date' | 'type'>,
    skipStockUpdate: boolean = false
  ): Promise<InventoryMovement | null> {
    return this.createMovement('ajuste', ajuste, skipStockUpdate);
  }

  /**
   * Universal POST Creator
   */
  private async createMovement(
    type: string,
    data: Omit<InventoryMovement, 'id' | 'movementNumber' | 'date' | 'type'>,
    skipStockUpdate: boolean = false
  ): Promise<InventoryMovement | null> {
    try {
      this.isLoading.set(true);

      const payload = {
        type,
        productId: data.productId,
        varianteId: data.varianteId ?? data.variantId ?? undefined,
        quantity: data.quantity,
        reason: data.reason,
        supplier: data.supplier || undefined,
        invoice: data.invoice || undefined,
        unitCost: data.unitCost ?? data.cost,
        notes: data.notes || undefined,
      };

      const result = await firstValueFrom(
        this.api.post<InventoryMovement>('movimientos', payload)
      );

      // El backend actualiza transaccionalmente el stock de producto y variante.
      // Solo refrescamos aquí si no es una operación en lote (el lote sincroniza una sola vez al final).
      if (!skipStockUpdate) {
        await Promise.all([
          this.fetchPaginatedMovements(0, this.pageSize(), this.currentTypeFilter() || undefined),
          this.productService.forceSync(),
        ]);
        this.notifyInventoryChanged();
      }

      return result;
    } catch (error) {
      this.errorHandler.handleError(error as any, `registrar ${type}`);
      return null;
    } finally {
      this.isLoading.set(false);
    }
  }

  /**
   * 🔄 Sincronización manual/recarga
   */
  async forceSync(): Promise<void> {
    await this.fetchPaginatedMovements(this.currentPage(), this.pageSize(), this.currentTypeFilter() || undefined);
  }
}
