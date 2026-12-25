import { Injectable, signal, inject, computed, DestroyRef } from '@angular/core';
import { InventoryMovement, SpringPage } from '../models';
import { ErrorHandlerService } from './error-handler.service';
import { firstValueFrom } from 'rxjs';
import { ProductService } from './product.service';
import { ApiService } from './api.service';

const SALES_SYNC_CHANNEL = 'denraf-sales-sync';

/**
 * 🚀 InventoryMovementService - Gestión Paginada desde Spring Boot
 *
 * Estrategia:
 * 1. Single Source of Truth (PostgreSQL via REST).
 * 2. Paginación Server-Side integrada en señales.
 * 3. Actualización optimista parcial pero dependiente del status 201.
 */
@Injectable({
  providedIn: 'root',
})
export class InventoryMovementService {
  private api = inject(ApiService);
  private errorHandler = inject(ErrorHandlerService);
  private productService = inject(ProductService);
  private destroyRef = inject(DestroyRef);
  private syncChannel: BroadcastChannel | null = null;

  constructor() {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.syncChannel = new BroadcastChannel(SALES_SYNC_CHANNEL);
        this.destroyRef.onDestroy(() => {
          this.syncChannel?.close();
          this.syncChannel = null;
        });
      } catch {
        this.syncChannel = null;
      }
    }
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

  // Filtros Persistentes
  public currentTypeFilter = signal<string | null>(null);

  // API pública
  readonly movements = this.movementsSignal.asReadonly();

  // Computados
  entradas = computed(() => this.movementsSignal().filter((m) => m.type === 'entrada'));
  ajustes = computed(() => this.movementsSignal().filter((m) => m.type === 'ajuste'));

  /**
   * 🔄 Fetch Paginated Movements from Spring Boot (Server-Side Pagination)
   */
  async fetchPaginatedMovements(page: number = 0, size: number = this.pageSize(), type?: string): Promise<void> {
    this.isLoading.set(true);
    this.currentTypeFilter.set(type ?? null);

    try {
      const response = await firstValueFrom(
        this.api.get<SpringPage<InventoryMovement> | InventoryMovement[]>('movimientos', {
          page,
          size,
          sortBy: 'createdAt',
          sortDir: 'desc',
          type,
        })
      );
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
      this.errorHandler.handleError(error as Error, 'Error cargando historial de movimientos');
    } finally {
      this.isLoading.set(false);
    }
  }

  /**
   * 🔄 Cambiar la cantidad de ítems a visualizar por página
   */
  async changePageSize(newSize: number): Promise<void> {
    this.pageSize.set(newSize);
    await this.fetchPaginatedMovements(0, newSize, this.currentTypeFilter() || undefined);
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
