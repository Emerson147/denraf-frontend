import { Injectable, signal, inject, computed } from '@angular/core';
import { InventoryMovement, SpringPage } from '../models';
import { ErrorHandlerService } from './error-handler.service';
import { firstValueFrom } from 'rxjs';
import { ProductService } from './product.service';
import { ApiService } from './api.service';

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

      const totalCount = isArray ? items.length : Math.max(response.totalElements || 0, items.length);
      this.totalElements.set(totalCount);

      this.totalPages.set(isArray ? 1 : response.totalPages || 0);
      this.currentPage.set(isArray ? 0 : response.number || 0);
      this.pageSize.set(isArray ? size : response.size || 20);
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
        ...data,
        type: type,
        unitCost: data.cost // Adaptar de `cost` a `unitCost` para compatibilidad backend
      };

      const result = await firstValueFrom(
        this.api.post<InventoryMovement>('movimientos', payload)
      );

      // Actualizar la grilla trayendo la página 0 (para ver el nuevo)
      // Solo actualizamos la grilla si no estamos omitiendo el stock (para evitar spam de fetches en un batch)
      if (!skipStockUpdate) {
        await this.fetchPaginatedMovements(0, this.pageSize(), this.currentTypeFilter() || undefined);
      }
      
      // Sincronizar el catálogo local de productos con la DB
      if (!skipStockUpdate) {
        if (type === 'entrada') {
            this.productService.addStock(data.productId, data.quantity, data.variantId);
        } else if (type === 'ajuste' && data.quantity > 0) {
            this.productService.addStock(data.productId, data.quantity, data.variantId);
        } else if (type === 'ajuste' && data.quantity < 0) {
            this.productService.reduceStock(data.productId, Math.abs(data.quantity), data.variantId);
        }
      }

      return result;
    } catch (error) {
      this.errorHandler.handleError(error as any, `Error al registrar ${type}`);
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
