import {
  Component,
  computed,
  inject,
  signal,
  ChangeDetectionStrategy,
  HostListener,
  ViewChild,
  ElementRef,
  effect,
  untracked,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { UiPageHeaderComponent } from '../../../shared/ui/ui-page-header/ui-page-header.component';
import { UiEmptyStateComponent } from '../../../shared/ui/ui-empty-state/ui-empty-state.component';
import { UiExportMenuComponent } from '../../../shared/ui/ui-export-menu/ui-export-menu.component';
import { UiTicketComponent } from '../../../shared/ui/ui-ticket/ui-ticket.component';
import { SalesService } from '../../../core/services/sales.service';
import { BackendAuthService, UserDTO } from '../../../core/services/backend-auth.service';
import { ExportService } from '../../../core/services/export.service';
import { Sale } from '../../../core/models';
import { DatePeriod, getPeriodDateRange } from '../../../core/utils/date.utils';
import {
  extractTicketNumber,
  formatPaymentMethodLabel,
  resolveSaleStatusBadge,
} from '../domain/sales.rules';
import { SalesReportExporterService } from '../infrastructure/sales-report-exporter.service';
import { SaleDetailModalComponent } from '../ui/sale-detail-modal/sale-detail-modal.component';
import {
  CancelSaleConfirmation,
  SaleCancelModalComponent,
} from '../ui/sale-cancel-modal/sale-cancel-modal.component';

/**
 * Container component for Sales History.
 * Coordinates period filters, pagination, and modal state while delegating
 * domain rules, persistence, and PDF/Excel report generation to specialized layers.
 */
@Component({
  selector: 'app-sales-history',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    UiPageHeaderComponent,
    UiEmptyStateComponent,
    UiExportMenuComponent,
    UiTicketComponent,
    SaleDetailModalComponent,
    SaleCancelModalComponent,
  ],
  templateUrl: './sales-history.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SalesHistoryComponent {
  salesService = inject(SalesService);
  private authService = inject(BackendAuthService);
  private exportService = inject(ExportService);
  private reportExporter = inject(SalesReportExporterService);

  availableUsers: UserDTO[] = [];

  @ViewChild('searchInput') searchInput!: ElementRef<HTMLInputElement>;

  // Atajos de teclado
  @HostListener('window:keydown.f2', ['$event'])
  onF2Key(event: Event): void {
    event.preventDefault();
    this.searchInput?.nativeElement?.focus();
    this.searchInput?.nativeElement?.select();
  }

  @HostListener('window:keydown.escape', ['$event'])
  onEscapeKey(event: Event): void {
    event.preventDefault();
    if (this.selectedSale()) this.closeDetails();
  }

  // Filtros reactivos
  readonly searchQuery = this.salesService.searchQuery;
  readonly selectedPeriod = signal<DatePeriod>('all');

  // Modales
  readonly selectedSale = signal<Sale | null>(null);
  readonly cancelModalOpen = signal(false);
  readonly saleToCancel = signal<Sale | null>(null);
  readonly showTicketModal = signal(false);
  readonly ticketSale = signal<Sale | null>(null);

  // Página actual ya filtrada por búsqueda sobre TODAS las ventas del periodo
  readonly filteredSales = this.salesService.sales;

  readonly summary = computed(() => {
    const count = this.salesService.validElements();
    const total = this.salesService.totalFilteredRevenue();
    return {
      count,
      total,
      average: count > 0 ? total / count : 0,
    };
  });

  readonly periodLabel = computed(() => {
    const labels: Record<DatePeriod, string> = {
      today: 'Hoy',
      week: 'Semana',
      month: 'Mes',
      all: 'Todos',
    };
    return labels[this.selectedPeriod()];
  });

  // Dataset multi-sección construido sobre todas las ventas filtradas (no solo los 10 ítems de la página)
  readonly exportData = computed(() =>
    this.reportExporter.buildExportSections(
      this.salesService.matchingSales(),
      this.summary(),
      this.periodLabel(),
      (id) => this.getVendorName(id)
    )
  );

  constructor() {
    this.authService.getUsers().subscribe((users) => (this.availableUsers = users));

    effect(() => {
      const period = this.selectedPeriod();
      untracked(() => {
        const filters = getPeriodDateRange(period);
        this.salesService.fetchPaginatedSales(0, this.salesService.pageSize(), filters);
      });
    });
  }

  onSearchInput(query: string): void {
    this.salesService.setSearchQuery(query);
  }

  viewDetails(sale: Sale): void {
    this.selectedSale.set(sale);
  }

  closeDetails(): void {
    this.selectedSale.set(null);
  }

  printTicket(sale: Sale): void {
    this.exportService.printTicket(sale);
  }

  openCancelModal(sale: Sale): void {
    this.saleToCancel.set(sale);
    this.cancelModalOpen.set(true);
  }

  closeCancelModal(): void {
    this.cancelModalOpen.set(false);
    this.saleToCancel.set(null);
  }

  confirmCancelSale(confirmation: CancelSaleConfirmation): void {
    const sale = this.saleToCancel();
    if (!sale) return;
    const success = this.salesService.cancelSale(
      sale.id,
      confirmation.reason,
      confirmation.restoreStock
    );
    if (success) this.closeCancelModal();
  }

  reprintTicket(sale: Sale): void {
    this.ticketSale.set(sale);
    this.showTicketModal.set(true);
  }

  closeTicketModal(): void {
    this.showTicketModal.set(false);
    this.ticketSale.set(null);
  }

  getTicketItems(sale: Sale) {
    return sale.items.map((item) => ({
      product: { id: item.productId, name: item.productName, price: item.unitPrice },
      quantity: item.quantity,
    }));
  }

  getTicketNumber(saleNumber: string): number {
    return extractTicketNumber(saleNumber);
  }

  getVendorColor(_id?: string): string {
    return 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-400';
  }

  getVendorName(id?: string): string {
    if (!id) return 'Sistema';
    const user = this.availableUsers.find((u) => u.id === id);
    return user ? user.nombre : 'Vendedor ' + id.substring(0, 4);
  }

  getVendorInitial(id?: string): string {
    return this.getVendorName(id).charAt(0).toUpperCase();
  }

  getPaymentMethodLabel(method: string): string {
    return formatPaymentMethodLabel(method);
  }

  getStatusBadge(status: string) {
    return resolveSaleStatusBadge(status);
  }

  nextPage(): void {
    const current = this.salesService.currentPage();
    if (current < Math.max(0, this.salesService.totalPages() - 1)) {
      this.salesService.fetchPaginatedSales(current + 1, this.salesService.pageSize());
    }
  }

  prevPage(): void {
    const current = this.salesService.currentPage();
    if (current > 0) {
      this.salesService.fetchPaginatedSales(current - 1, this.salesService.pageSize());
    }
  }

  onPageSizeChange(event: Event): void {
    const target = event.target as HTMLSelectElement;
    const newSize = parseInt(target.value, 10);
    this.salesService.changePageSize(newSize);
  }

  async exportToZenPDF(): Promise<void> {
    await this.reportExporter.exportZenPdf(
      this.salesService.matchingSales(),
      this.summary(),
      this.periodLabel(),
      (id) => this.getVendorName(id)
    );
  }
}
