import { Injectable, signal, computed, inject, effect, untracked } from '@angular/core';
import { Sale, VentaRequest, VentaResponse } from '../models';
import { NotificationService } from './notification.service';
import { ToastService } from './toast.service';
import { ProductService } from './product.service';
import { ErrorHandlerService } from './error-handler.service';
import { ClientService } from './client.service';
import { GamificationService } from './gamification.service';
import { BackendAuthService } from './backend-auth.service';
import { SettingsService } from './settings.service';
import { DashboardService } from './dashboard.service';
import { SalesPort } from '../../features/sales/domain/sales.port';
import { SaleDto, SalesFilter } from '../../features/sales/domain/sales.models';
import {
  computeSalesSummary,
  filterSalesByQuery,
  paginateSales,
} from '../../features/sales/domain/sales.rules';
import { mapSaleDtoToDomain } from '../../features/sales/infrastructure/sales.mapper';

/**
 * Application-level reactive Sales state facade.
 * Delegates HTTP persistence to SalesPort and domain rules/mapping to features/sales/domain.
 */
@Injectable({
  providedIn: 'root',
})
export class SalesService {
  private salesPort = inject(SalesPort);
  private notificationService = inject(NotificationService);
  private toastService = inject(ToastService);
  private productService = inject(ProductService);
  private errorHandler = inject(ErrorHandlerService);
  private clientService = inject(ClientService);
  private gamificationService = inject(GamificationService);
  private authService = inject(BackendAuthService);
  private settingsService = inject(SettingsService);
  private dashboardService = inject(DashboardService);

  // Estado reactivo: dataset completo sin filtro de periodo (para analítica) y dataset filtrado actual
  private allLoadedSalesSignal = signal<Sale[]>([]);
  private periodSalesSignal = signal<Sale[]>([]);
  private fullFilteredDtos: SaleDto[] | null = null;

  // Estado de carga, búsqueda y paginación
  isLoading = signal(false);
  currentPage = signal(0);
  pageSize = signal(10);
  currentFilters = signal<SalesFilter>({});
  searchQuery = signal('');

  // Búsqueda aplicada sobre TODAS las ventas del periodo antes de paginar
  readonly matchingSales = computed(() =>
    filterSalesByQuery(this.periodSalesSignal(), this.searchQuery())
  );

  private readonly pageSlice = computed(() =>
    paginateSales(this.matchingSales(), this.currentPage(), this.pageSize())
  );

  private readonly matchingSummary = computed(() => computeSalesSummary(this.matchingSales()));

  // API pública readonly
  readonly sales = computed(() => this.pageSlice().items);
  readonly allSales = this.allLoadedSalesSignal.asReadonly();
  readonly totalElements = computed(() => this.matchingSales().length);
  readonly totalPages = computed(() => this.pageSlice().totalPages);
  readonly validElements = computed(() => this.matchingSummary().count);
  readonly totalFilteredRevenue = computed(() => this.matchingSummary().total);

  constructor() {
    effect(() => {
      const user = this.authService.currentUser();
      untracked(() => {
        if (user) {
          this.fetchPaginatedSales(0, 100);
        } else {
          this.resetState();
        }
      });
    });
  }

  private resetState(): void {
    this.fullFilteredDtos = null;
    this.periodSalesSignal.set([]);
    this.allLoadedSalesSignal.set([]);
    this.currentPage.set(0);
    this.currentFilters.set({});
    this.searchQuery.set('');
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

  async createVenta(request: VentaRequest): Promise<VentaResponse> {
    this.isLoading.set(true);
    try {
      const rawResponse = await this.salesPort.create(request);

      this.productService
        .forceSync()
        .catch((err) => console.error('Error auto-sync tras venta:', err));

      this.checkAndNotify({
        ...rawResponse,
        date: rawResponse.createdAt,
        saleType: 'tienda',
      } as unknown as Sale);

      this.forceSync().catch((err) => console.error('Error auto-sync ventas:', err));
      this.gamificationService.loadData();
      this.dashboardService.notifySalesChanged();

      return rawResponse;
    } catch (error) {
      console.error('Error registrando venta HTTP en backend:', error);
      this.toastService.error('Error registrando venta HTTP en backend');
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

  cancelSale(id: string, _reason: string, restoreStock: boolean): boolean {
    const sale = this.periodSalesSignal().find((s) => s.id === id);
    if (!sale) {
      this.toastService.error('Venta no encontrada');
      return false;
    }

    try {
      this.periodSalesSignal.update((list) =>
        list.map((s) => (s.id === id ? { ...s, status: 'cancelled' } : s))
      );
      this.allLoadedSalesSignal.update((list) =>
        list.map((s) => (s.id === id ? { ...s, status: 'cancelled' } : s))
      );

      this.salesPort
        .cancel(id)
        .then(() => {
          this.toastService.success(`Venta ${sale.saleNumber} anulada`, 3000);
          if (restoreStock) {
            sale.items.forEach((item) => {
              const product = this.productService.getProductById(item.productId);
              if (product) {
                this.productService.updateStock(product.id, item.quantity, item.variantId);
              }
            });
          }
          this.forceSync();
          this.dashboardService.notifySalesChanged();
        })
        .catch((err) => {
          console.error(err);
          this.toastService.error('Hubo un error anulando la venta desde el servidor');
          this.forceSync();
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
      this.notificationService.success(
        'Venta completada',
        `${sale.saleNumber || 'Venta'} — S/ ${sale.total.toLocaleString('es-PE', {
          minimumFractionDigits: 2,
        })}`,
        { category: 'sales', actionLabel: 'Ver detalle', actionRoute: '/sales' }
      );
    }
  }
}
