import { Injectable, signal, computed, inject, effect, untracked, DestroyRef } from '@angular/core';
import { Sale, VentaRequest, VentaResponse } from '../models';
import { ToastService } from './toast.service';
import { ProductService } from './product.service';
import { ErrorHandlerService } from './error-handler.service';
import { ClientService } from './client.service';
import { GamificationService } from './gamification.service';
import { BackendAuthService } from './backend-auth.service';
import { SettingsService } from './settings.service';
import { DashboardService } from './dashboard.service';
import { NotificationService } from './notification.service';
import { SalesPort } from '../../features/sales/domain/sales.port';
import { SaleDto, SalesFilter } from '../../features/sales/domain/sales.models';
import {
  SaleChannelFilter,
  SalePaymentFilter,
  SaleSortDirection,
  SaleSortField,
  SaleStatusFilter,
  computeAccountingSummary,
  computeSalesCounts,
  computeSalesSummary,
  filterSales,
  filterSalesByQuery,
  paginateSales,
  sortSales,
} from '../../features/sales/domain/sales.rules';
import { mapSaleDtoToDomain } from '../../features/sales/infrastructure/sales.mapper';

const SALES_SYNC_CHANNEL = 'denraf-sales-sync';

/**
 * Application-level reactive Sales state facade.
 * Delegates HTTP persistence to SalesPort and domain rules/mapping to features/sales/domain.
 */
@Injectable({
  providedIn: 'root',
})
export class SalesService {
  private salesPort = inject(SalesPort);
  private toastService = inject(ToastService);
  private productService = inject(ProductService);
  private errorHandler = inject(ErrorHandlerService);
  private clientService = inject(ClientService);
  private gamificationService = inject(GamificationService);
  private authService = inject(BackendAuthService);
  private settingsService = inject(SettingsService);
  private dashboardService = inject(DashboardService);
  private notificationService = inject(NotificationService, { optional: true });
  private destroyRef = inject(DestroyRef);

  // Estado reactivo: dataset completo sin filtro de periodo (para analítica) y dataset filtrado actual
  private allLoadedSalesSignal = signal<Sale[]>([]);
  private periodSalesSignal = signal<Sale[]>([]);
  private fullFilteredDtos: SaleDto[] | null = null;
  private syncChannel: BroadcastChannel | null = null;

  // Estado de carga, búsqueda, filtros, ordenamiento y paginación
  isLoading = signal(false);
  currentPage = signal(0);
  pageSize = signal(10);
  currentFilters = signal<SalesFilter>({});
  searchQuery = signal('');
  statusFilter = signal<SaleStatusFilter>('all');
  paymentMethodFilter = signal<SalePaymentFilter>('all');
  channelFilter = signal<SaleChannelFilter>('all');
  sortField = signal<SaleSortField>('date');
  sortDirection = signal<SaleSortDirection>('desc');

  // Distribución cruzada por faceta: cada grupo respeta los OTROS filtros activos para que los contadores siempre coincidan
  readonly queryMatchedSales = computed(() =>
    filterSalesByQuery(this.periodSalesSignal(), this.searchQuery())
  );
  readonly distribution = computed(() => computeSalesCounts(this.queryMatchedSales()));

  readonly statusFacetCounts = computed(() =>
    computeSalesCounts(
      filterSales(this.periodSalesSignal(), {
        query: this.searchQuery(),
        paymentMethod: this.paymentMethodFilter(),
        channel: this.channelFilter(),
      })
    )
  );

  readonly paymentFacetCounts = computed(() =>
    computeSalesCounts(
      filterSales(this.periodSalesSignal(), {
        query: this.searchQuery(),
        status: this.statusFilter(),
        channel: this.channelFilter(),
      })
    )
  );

  readonly channelFacetCounts = computed(() =>
    computeSalesCounts(
      filterSales(this.periodSalesSignal(), {
        query: this.searchQuery(),
        status: this.statusFilter(),
        paymentMethod: this.paymentMethodFilter(),
      })
    )
  );

  // Búsqueda + estado + método de pago + canal + ordenamiento aplicados sobre TODAS las ventas del periodo antes de paginar
  readonly matchingSales = computed(() => {
    const filtered = filterSales(this.periodSalesSignal(), {
      query: this.searchQuery(),
      status: this.statusFilter(),
      paymentMethod: this.paymentMethodFilter(),
      channel: this.channelFilter(),
    });
    return sortSales(filtered, this.sortField(), this.sortDirection());
  });

  private readonly pageSlice = computed(() =>
    paginateSales(this.matchingSales(), this.currentPage(), this.pageSize())
  );

  private readonly matchingSummary = computed(() => computeSalesSummary(this.matchingSales()));

  // API pública readonly
  readonly sales = computed(() => this.pageSlice().items);
  readonly periodSales = this.periodSalesSignal.asReadonly();
  readonly allSales = this.allLoadedSalesSignal.asReadonly();
  readonly totalElements = computed(() => this.matchingSales().length);
  readonly totalPages = computed(() => this.pageSlice().totalPages);
  readonly validElements = computed(() => this.matchingSummary().count);
  readonly totalFilteredRevenue = computed(() => this.matchingSummary().total);
  readonly filteredCounts = computed(() => computeSalesCounts(this.matchingSales()));
  readonly accountingSummary = computed(() => computeAccountingSummary(this.matchingSales()));

  constructor() {
    effect(() => {
      const user = this.authService.currentUser();
      untracked(() => {
        if (user) {
          this.fetchPaginatedSales(0, 10);
        } else {
          this.resetState();
        }
      });
    });

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.syncChannel = new BroadcastChannel(SALES_SYNC_CHANNEL);
        this.syncChannel.onmessage = (event: MessageEvent<{ type?: string }>) => {
          if (event.data?.type === 'sales-changed' && this.authService.isAuthenticated()) {
            this.forceSync().catch(() => {});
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
        if (!event || event.category !== 'sales') return;
        untracked(() => {
          if (this.authService.isAuthenticated() && !this.isLoading()) {
            this.forceSync().catch(() => {});
          }
        });
      });
    }

    // Re-enrich already-loaded sales when ClientService finishes hydrating (prevents "Cliente Registrado" race on F5)
    if (this.clientService?.clients) {
      effect(() => {
        const clients = this.clientService.clients();
        if (!clients || clients.length === 0) return;
        untracked(() => {
          if (this.fullFilteredDtos && this.fullFilteredDtos.length > 0) {
            const remapped = this.fullFilteredDtos.map((dto) => this.mapDto(dto));
            this.periodSalesSignal.set(remapped);
            const active = this.currentFilters();
            if (!active.desde && !active.hasta && !active.status) {
              this.allLoadedSalesSignal.set(remapped);
            }
          }
        });
      });
    }
  }

  private resetState(): void {
    this.fullFilteredDtos = null;
    this.periodSalesSignal.set([]);
    this.allLoadedSalesSignal.set([]);
    this.currentPage.set(0);
    this.currentFilters.set({});
    this.searchQuery.set('');
    this.statusFilter.set('all');
    this.paymentMethodFilter.set('all');
    this.channelFilter.set('all');
    this.sortField.set('date');
    this.sortDirection.set('desc');
    this.isLoading.set(false);
  }

  private mapDto(raw: SaleDto): Sale {
    return mapSaleDtoToDomain(raw, this.settingsService.taxRate, (id) =>
      this.clientService.getClientById(id)
    );
  }

  setSearchQuery(query: string): void {
    this.searchQuery.set(query);
    this.currentPage.set(0);
  }

  setStatusFilter(status: SaleStatusFilter): void {
    this.statusFilter.set(status);
    this.currentPage.set(0);
  }

  setPaymentMethodFilter(method: SalePaymentFilter): void {
    this.paymentMethodFilter.set(method);
    this.currentPage.set(0);
  }

  setChannelFilter(channel: SaleChannelFilter): void {
    this.channelFilter.set(channel);
    this.currentPage.set(0);
  }

  toggleSort(field: SaleSortField): void {
    if (this.sortField() === field) {
      this.sortDirection.update((dir) => (dir === 'asc' ? 'desc' : 'asc'));
    } else {
      this.sortField.set(field);
      this.sortDirection.set(field === 'date' || field === 'total' ? 'desc' : 'asc');
    }
    this.currentPage.set(0);
  }

  clearClientFilters(): void {
    this.searchQuery.set('');
    this.statusFilter.set('all');
    this.paymentMethodFilter.set('all');
    this.channelFilter.set('all');
    this.currentPage.set(0);
  }

  async fetchPaginatedSales(
    page: number = 0,
    size: number = 10,
    filters?: SalesFilter
  ): Promise<void> {
    if (!this.authService.isAuthenticated()) {
      this.resetState();
      return;
    }

    this.isLoading.set(true);

    const activeFilters = filters !== undefined ? filters : this.currentFilters();
    const filtersChanged = JSON.stringify(activeFilters) !== JSON.stringify(this.currentFilters());

    if (filters !== undefined) {
      this.currentFilters.set(filters);
    }

    if (filtersChanged || this.fullFilteredDtos === null) {
      try {
        this.fullFilteredDtos = await this.salesPort.fetchAllByFilter(activeFilters);
        const mapped = this.fullFilteredDtos.map((dto) => this.mapDto(dto));
        this.periodSalesSignal.set(mapped);

        if (!activeFilters.desde && !activeFilters.hasta && !activeFilters.status) {
          this.allLoadedSalesSignal.set(mapped);
        } else if (this.allLoadedSalesSignal().length === 0) {
          this.allLoadedSalesSignal.set(mapped);
        }
      } catch (err) {
        console.error('❌ [Sales] Error fetching sales from backend:', err);
        this.fullFilteredDtos = [];
        this.periodSalesSignal.set([]);
      }
    }

    this.pageSize.set(size);
    this.currentPage.set(page);
    this.isLoading.set(false);
  }

  async forceSync(): Promise<void> {
    this.fullFilteredDtos = null;
    await this.fetchPaginatedSales(this.currentPage(), this.pageSize());
  }

  async changePageSize(newSize: number): Promise<void> {
    this.pageSize.set(newSize);
    await this.fetchPaginatedSales(0, newSize);
  }

  // Métricas rápidas basadas en el conjunto completo cargado
  todaySales = computed(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    return this.allLoadedSalesSignal().filter((s) => new Date(s.date) >= startOfToday);
  });

  weeklySales = computed(() => {
    const startOfWeek = new Date();
    startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay());
    startOfWeek.setHours(0, 0, 0, 0);
    return this.allLoadedSalesSignal().filter((s) => new Date(s.date) >= startOfWeek);
  });

  monthlySales = computed(() => {
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);
    return this.allLoadedSalesSignal().filter((s) => new Date(s.date) >= startOfMonth);
  });

  todayRevenue = computed(() => this.todaySales().reduce((sum, s) => sum + s.total, 0));
  weeklyRevenue = computed(() => this.weeklySales().reduce((sum, s) => sum + s.total, 0));
  monthlyRevenue = computed(() => this.monthlySales().reduce((sum, s) => sum + s.total, 0));

  topProducts = computed(() => {
    const itemMap = new Map<string, { name: string; quantity: number; revenue: number }>();
    this.allLoadedSalesSignal().forEach((sale) => {
      sale.items.forEach((item) => {
        const existing = itemMap.get(item.productId) || {
          name: item.productName,
          quantity: 0,
          revenue: 0,
        };
        existing.quantity += item.quantity;
        existing.revenue += item.subtotal;
        itemMap.set(item.productId, existing);
      });
    });
    return Array.from(itemMap.values()).sort((a, b) => b.quantity - a.quantity);
  });

  async createVenta(
    request: VentaRequest,
    options?: { silentToast?: boolean }
  ): Promise<VentaResponse> {
    this.isLoading.set(true);
    try {
      const rawResponse = await this.salesPort.create(request);

      this.productService
        .forceSync()
        .catch((err) => console.error('Error auto-sync tras venta:', err));

      if (!options?.silentToast) {
        this.checkAndNotify({
          ...rawResponse,
          date: rawResponse.createdAt,
          saleType: 'tienda',
        } as unknown as Sale);
      }

      this.forceSync().catch((err) => console.error('Error auto-sync ventas:', err));
      this.gamificationService.loadData();
      this.dashboardService.notifySalesChanged();

      return rawResponse;
    } catch (error) {
      console.error('Error registrando venta HTTP en backend:', error);
      if (!options?.silentToast) {
        this.toastService.error('Error registrando venta HTTP en backend');
      }
      throw error;
    } finally {
      this.isLoading.set(false);
    }
  }

  getSaleById(id: string): Sale | undefined {
    return (
      this.allLoadedSalesSignal().find((s) => s.id === id) ??
      this.periodSalesSignal().find((s) => s.id === id)
    );
  }

  cancelSale(id: string, reason: string, restoreStock: boolean): boolean {
    const sale = this.periodSalesSignal().find((s) => s.id === id);
    if (!sale) {
      this.toastService.error('Venta no encontrada');
      return false;
    }

    try {
      // Snapshot pre-cancel stock per sold line so we reconcile safely if a legacy backend doesn't auto-restore
      const preStockByKey = new Map<string, number>();
      const buildLineKey = (productId: string, variantId?: string, size?: string, color?: string) =>
        `${productId}::${variantId || `${(size || '').toLowerCase()}/${(color || '').toLowerCase()}`}`;

      for (const item of sale.items) {
        const product = this.productService.getProductById(item.productId);
        if (!product) continue;
        const matchedVariant = this.productService.findMatchingVariant(product, item.variantId, {
          size: item.size,
          color: item.color,
        });
        const key = buildLineKey(item.productId, matchedVariant?.id ?? item.variantId, item.size, item.color);
        if (!preStockByKey.has(key)) {
          preStockByKey.set(key, matchedVariant ? matchedVariant.stock : product.stock);
        }
      }

      this.periodSalesSignal.update((list) =>
        list.map((s) => (s.id === id ? { ...s, status: 'cancelled' } : s))
      );
      this.allLoadedSalesSignal.update((list) =>
        list.map((s) => (s.id === id ? { ...s, status: 'cancelled' } : s))
      );

      this.salesPort
        .cancel(id, { reason, restoreStock })
        .then(async () => {
          // Always pull fresh backend catalog FIRST so we never overwrite stock the server already handled
          await this.productService.forceSync().catch(() => {});

          // Aggregate sold quantities by product+variant in case the same variant appeared twice
          const qtyByLine = new Map<
            string,
            { productId: string; variantId?: string; size?: string; color?: string; qty: number }
          >();
          for (const item of sale.items) {
            const product = this.productService.getProductById(item.productId);
            const matchedVariant = product
              ? this.productService.findMatchingVariant(product, item.variantId, {
                  size: item.size,
                  color: item.color,
                })
              : undefined;
            const resolvedVariantId = matchedVariant?.id ?? item.variantId;
            const key = buildLineKey(item.productId, resolvedVariantId, item.size, item.color);
            const existing = qtyByLine.get(key);
            if (existing) {
              existing.qty += item.quantity;
            } else {
              qtyByLine.set(key, {
                productId: item.productId,
                variantId: resolvedVariantId,
                size: item.size,
                color: item.color,
                qty: item.quantity,
              });
            }
          }

          let adjustedInventory = false;
          for (const [key, line] of qtyByLine.entries()) {
            const product = this.productService.getProductById(line.productId);
            if (!product) continue;

            const matchedVariant = this.productService.findMatchingVariant(product, line.variantId, {
              size: line.size,
              color: line.color,
            });
            const currentStock = matchedVariant ? matchedVariant.stock : product.stock;
            const preStock = preStockByKey.get(key);

            if (restoreStock) {
              const targetStock = preStock !== undefined ? preStock + line.qty : currentStock + line.qty;
              const missingDelta = targetStock - currentStock;
              if (missingDelta > 0) {
                await this.productService
                  .updateStockAsync(line.productId, missingDelta, matchedVariant?.id ?? line.variantId, {
                    size: line.size,
                    color: line.color,
                  })
                  .catch((err) => console.error('Error restaurando stock tras anulación:', err));
                adjustedInventory = true;
              }
            }
          }

          if (adjustedInventory) {
            await this.productService.forceSync().catch(() => {});
          }

          if (sale.customer?.id && typeof this.clientService.forceSync === 'function') {
            this.clientService.forceSync().catch(() => {});
          }

          this.toastService.success(
            restoreStock
              ? `Venta ${sale.saleNumber} anulada y stock devuelto al inventario`
              : `Venta ${sale.saleNumber} anulada sin devolver stock`,
            3000
          );
          await this.forceSync();
          this.dashboardService.notifySalesChanged();
        })
        .catch((err) => {
          console.error(err);
          const msg =
            (err as { error?: { message?: string } })?.error?.message ||
            'Hubo un error anulando la venta desde el servidor';
          this.toastService.error(msg);
          this.forceSync();
          this.productService.forceSync().catch(() => {});
          this.dashboardService.notifySalesChanged();
        });

      return true;
    } catch (error) {
      this.errorHandler.handleError(error as Error, 'Anular Venta');
      return false;
    }
  }

  exportToJSON(): string {
    return JSON.stringify(this.matchingSales(), null, 2);
  }

  private checkAndNotify(sale: Sale): void {
    if (sale.status === 'completed') {
      this.toastService.success(`Venta completada por S/${sale.total.toLocaleString()}`, 3000);
    }
  }
}
