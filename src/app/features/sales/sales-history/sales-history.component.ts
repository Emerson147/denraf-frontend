import {
  ApplicationRef,
  Component,
  computed,
  inject,
  signal,
  ChangeDetectionStrategy,
  DestroyRef,
  HostListener,
  ViewChild,
  ElementRef,
  effect,
  untracked,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { UiPageHeaderComponent } from '../../../shared/ui/ui-page-header/ui-page-header.component';
import { UiEmptyStateComponent } from '../../../shared/ui/ui-empty-state/ui-empty-state.component';
import { UiExportMenuComponent } from '../../../shared/ui/ui-export-menu/ui-export-menu.component';
import {
  DateRangeSelection,
  M3DateRangeDialogComponent,
} from '../../../shared/ui/m3-date-range-dialog/m3-date-range-dialog.component';
import { M3CardComponent } from '../../../shared/components/card/card.component';
import { M3ButtonComponent } from '../../../shared/components/button/button.component';
import {
  M3ButtonGroupComponent,
  M3ButtonGroupOption,
} from '../../../shared/components/button/button-group.component';
import { M3LoadingIndicatorComponent } from '../../../shared/components/progress/loading-indicator.component';
import { M3LinearProgressComponent } from '../../../shared/components/progress/linear-progress.component';
import { SalesService } from '../../../core/services/sales.service';
import { ProductService } from '../../../core/services/product.service';
import { BackendAuthService, UserDTO } from '../../../core/services/backend-auth.service';
import { SettingsService } from '../../../core/services/settings.service';
import { ToastService } from '../../../core/services/toast.service';
import { StageOverlayService } from '../../../core/dialog/stage-overlay.service';
import { Sale } from '../../../core/models';
import {
  DatePeriod,
  getPeriodDateRange,
  toLocalDateString,
} from '../../../core/utils/date.utils';
import { printThermalReceipt } from '../../../core/utils/thermal-receipt-printer';
import {
  ParsedSaleMetadata,
  SaleChannelFilter,
  SalePaymentFilter,
  SaleSortField,
  SaleStatusFilter,
  formatPaymentMethodLabel,
  formatSaleAuditClipboard,
  formatSpanishDate,
  formatSpanishTime,
  getPaymentMethodIcon,
  isSaleCancelled,
  parseSaleNotesMetadata,
  resolveSaleStatusBadge,
} from '../domain/sales.rules';
import { SalesReportExporterService } from '../infrastructure/sales-report-exporter.service';
import { SaleDetailModalComponent } from '../ui/sale-detail-modal/sale-detail-modal.component';
import {
  CancelSaleConfirmation,
  SaleCancelModalComponent,
} from '../ui/sale-cancel-modal/sale-cancel-modal.component';

export type SalesVtName =
  | 'sale-detail-transform'
  | 'sale-cancel-transform'
  | 'sales-range-transform'
  | 'sales-filters-transform';
export type SalesPeriodMode = DatePeriod | 'custom';

const PERIOD_OPTIONS: M3ButtonGroupOption[] = [
  { id: 'today', label: 'Hoy' },
  { id: 'week', label: 'Semana' },
  { id: 'month', label: 'Mes' },
  { id: 'all', label: 'Todas' },
];

const PAGE_SIZE_OPTIONS: M3ButtonGroupOption[] = [
  { id: '10', label: '10' },
  { id: '20', label: '20' },
  { id: '50', label: '50' },
];

const STATUS_FILTER_OPTIONS: readonly {
  readonly id: SaleStatusFilter;
  readonly label: string;
}[] = [
  { id: 'all', label: 'Todas' },
  { id: 'completed', label: 'Completadas' },
  { id: 'cancelled', label: 'Anuladas' },
];

const PAYMENT_FILTER_OPTIONS: readonly {
  readonly id: SalePaymentFilter;
  readonly label: string;
}[] = [
  { id: 'all', label: 'Todos' },
  { id: 'cash', label: 'Efectivo' },
  { id: 'yape', label: 'Yape' },
  { id: 'plin', label: 'Plin' },
  { id: 'card', label: 'Tarjeta' },
];

const CHANNEL_FILTER_OPTIONS: readonly {
  readonly id: SaleChannelFilter;
  readonly label: string;
}[] = [
  { id: 'all', label: 'Todos' },
  { id: 'tienda', label: 'Tienda' },
  { id: 'feria', label: 'Feria' },
  { id: 'envio', label: 'Envío' },
];

/**
 * M3 Expressive Accounting-Grade Sales History (Master-Detail Split Pane).
 * Provides 4 real fiscal KPIs (Net Sales, Declared IGV, Cash vs Digital reconciliation, Voided),
 * custom local date ranges, sortable ledger columns, keyboard row navigation, and a live side inspector.
 */
@Component({
  selector: 'app-sales-history',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    UiPageHeaderComponent,
    UiEmptyStateComponent,
    UiExportMenuComponent,
    M3DateRangeDialogComponent,
    M3CardComponent,
    M3ButtonComponent,
    M3ButtonGroupComponent,
    M3LoadingIndicatorComponent,
    M3LinearProgressComponent,
    SaleDetailModalComponent,
    SaleCancelModalComponent,
  ],
  templateUrl: './sales-history.component.html',
  styles: [
    `
      :host {
        display: block;
      }

      @media (min-width: 1024px) {
        :host {
          height: 100%;
          min-height: 0;
        }
      }

      .sales-glider {
        position: absolute;
        top: 2px;
        bottom: 2px;
        left: 2px;
        width: calc((100% - 4px) / 3);
        border-radius: 9999px;
        background-color: var(--md-sys-color-primary-container);
        box-shadow: 0 1px 2px oklch(0% 0 0 / 0.08);
        transition: transform 280ms cubic-bezier(0.34, 1.32, 0.64, 1);
        pointer-events: none;
        will-change: transform;
      }

      @keyframes salesFilterPopIn {
        from {
          opacity: 0;
          transform: translateY(-6px) scale(0.98);
        }
        to {
          opacity: 1;
          transform: translateY(0) scale(1);
        }
      }

      .sales-filter-popover {
        animation: salesFilterPopIn 180ms var(--md-sys-motion-easing-emphasized, cubic-bezier(0.2, 0, 0, 1)) both;
        transform-origin: top right;
      }

      @media (prefers-reduced-motion: reduce) {
        .sales-glider {
          transition: none;
        }
        .sales-filter-popover {
          animation: none;
        }
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SalesHistoryComponent {
  readonly salesService = inject(SalesService);
  private readonly productService = inject(ProductService, { optional: true });
  private readonly authService = inject(BackendAuthService);
  private readonly settingsService = inject(SettingsService);
  private readonly toastService = inject(ToastService);
  private readonly reportExporter = inject(SalesReportExporterService);
  private readonly stageOverlay = inject(StageOverlayService);
  private readonly appRef = inject(ApplicationRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly periodOptions = PERIOD_OPTIONS;
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;
  readonly statusFilterOptions = STATUS_FILTER_OPTIONS;
  readonly paymentFilterOptions = PAYMENT_FILTER_OPTIONS;
  readonly channelFilterOptions = CHANNEL_FILTER_OPTIONS;

  readonly availableUsers = signal<UserDTO[]>([]);

  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;
  @ViewChild('filtersAnchor') filtersAnchor?: ElementRef<HTMLElement>;

  @HostListener('document:pointerdown', ['$event'])
  onDocumentPointerDown(event: PointerEvent): void {
    if (!this.filtersPopoverOpen()) return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      !this.filtersAnchor?.nativeElement.contains(target) &&
      !target.closest('[data-filters-trigger]')
    ) {
      this.closeFiltersPopover();
    }
  }

  @HostListener('window:keydown.f2', ['$event'])
  onF2Key(event: Event): void {
    event.preventDefault();
    this.searchInput?.nativeElement?.focus();
    this.searchInput?.nativeElement?.select();
  }

  @HostListener('window:keydown', ['$event'])
  onArrowNavigation(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (this.selectedSale() || this.cancelModalOpen() || this.customRangeOpen()) return;
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const list = this.filteredSales();
    if (list.length === 0) return;

    const currentId = this.inspectedSale()?.id;
    const idx = list.findIndex((s) => s.id === currentId);
    const nextIdx =
      event.key === 'ArrowDown'
        ? Math.min(list.length - 1, idx < 0 ? 0 : idx + 1)
        : Math.max(0, idx <= 0 ? 0 : idx - 1);

    if (nextIdx !== idx) {
      event.preventDefault();
      this.inspectedSaleId.set(list[nextIdx].id);
    }
  }

  // Reactive filters & sorting
  readonly searchQuery = this.salesService.searchQuery;
  readonly statusFilter = this.salesService.statusFilter;
  readonly statusFilterIndex = computed(() => {
    const idx = this.statusFilterOptions.findIndex((o) => o.id === this.statusFilter());
    return idx >= 0 ? idx : 0;
  });
  readonly paymentFilter = this.salesService.paymentMethodFilter;
  readonly channelFilter = this.salesService.channelFilter;
  readonly filtersPopoverOpen = signal(false);
  readonly filtersTriggerSource = signal<'mobile' | 'desktop'>('desktop');
  readonly secondaryFilterCount = computed(
    () => (this.paymentFilter() !== 'all' ? 1 : 0) + (this.channelFilter() !== 'all' ? 1 : 0)
  );
  readonly activePaymentFilterLabel = computed(
    () => this.paymentFilterOptions.find((o) => o.id === this.paymentFilter())?.label ?? ''
  );
  readonly activeChannelFilterLabel = computed(
    () => this.channelFilterOptions.find((o) => o.id === this.channelFilter())?.label ?? ''
  );
  readonly sortField = this.salesService.sortField;
  readonly sortDirection = this.salesService.sortDirection;

  // Period + Custom Date Range (local timezone safe)
  readonly selectedPeriod = signal<SalesPeriodMode>('all');
  readonly customRangeOpen = signal(false);
  readonly customStartDate = signal(toLocalDateString(new Date()));
  readonly customEndDate = signal(toLocalDateString(new Date()));
  readonly appliedCustomRange = signal<{ start: string; end: string } | null>(null);

  // Master-Detail Inspector + Dialog Container Transform state
  readonly inspectedSaleId = signal<string | null>(null);
  readonly copiedInspectorNumber = signal(false);
  readonly showInspectorWhatsAppInput = signal(false);
  readonly inspectorWhatsAppPhone = signal('');
  readonly activeVt = signal<SalesVtName | null>(null);
  readonly activeSaleTriggerId = signal<string | null>(null);
  readonly selectedSale = signal<Sale | null>(null);
  readonly cancelModalOpen = signal(false);
  readonly saleToCancel = signal<Sale | null>(null);

  // Filtered page slice, counts & accounting metrics
  readonly filteredSales = this.salesService.sales;
  readonly distribution = this.salesService.distribution;
  readonly statusCounts = computed(() =>
    this.salesService.statusFacetCounts ? this.salesService.statusFacetCounts() : this.distribution()
  );
  readonly paymentCounts = computed(() =>
    this.salesService.paymentFacetCounts ? this.salesService.paymentFacetCounts() : this.distribution()
  );
  readonly channelCounts = computed(() =>
    this.salesService.channelFacetCounts ? this.salesService.channelFacetCounts() : this.distribution()
  );
  readonly summary = this.salesService.accountingSummary;
  readonly taxPercent = computed(() => this.settingsService.config()?.taxPercent ?? 18);
  readonly cashierLabel = computed(
    () => this.authService.currentUser?.()?.nombre?.trim() || 'Registro contable'
  );

  readonly cashSharePercent = computed(() => {
    const s = this.summary();
    const sum = s.cashTotal + s.digitalTotal;
    if (sum <= 0) return 0;
    return Math.round((s.cashTotal / sum) * 100);
  });

  readonly inspectedSale = computed<Sale | null>(() => {
    const list = this.filteredSales();
    if (list.length === 0) return null;
    const preferredId = this.inspectedSaleId();
    if (preferredId) {
      const found = list.find((s) => s.id === preferredId);
      if (found) return found;
    }
    return list[0];
  });

  readonly inspectedMeta = computed<ParsedSaleMetadata>(() => {
    const sale = this.inspectedSale();
    return sale
      ? parseSaleNotesMetadata(sale)
      : { channelKey: 'tienda', channelLabel: 'Tienda', cleanNote: '' };
  });

  readonly periodLabel = computed(() => {
    const mode = this.selectedPeriod();
    if (mode === 'custom') {
      const range = this.appliedCustomRange();
      if (range) {
        return `${formatSpanishDate(`${range.start}T00:00:00`)} – ${formatSpanishDate(`${range.end}T00:00:00`)}`;
      }
      return 'Rango personalizado';
    }
    const labels: Record<DatePeriod, string> = {
      today: 'Hoy',
      week: 'Semana',
      month: 'Mes',
      all: 'Histórico completo',
    };
    return labels[mode];
  });

  readonly periodSelectionValue = computed<string[]>(() => {
    const mode = this.selectedPeriod();
    return mode === 'custom' ? [] : [mode];
  });

  readonly hasActiveFilters = computed(
    () =>
      this.searchQuery().trim().length > 0 ||
      this.statusFilter() !== 'all' ||
      this.paymentFilter() !== 'all' ||
      this.channelFilter() !== 'all' ||
      this.selectedPeriod() !== 'all'
  );

  readonly pageRangeLabel = computed(() => {
    const total = this.salesService.totalElements();
    if (total === 0) return '0 de 0';
    const start = this.salesService.currentPage() * this.salesService.pageSize() + 1;
    const end = Math.min(total, start + this.filteredSales().length - 1);
    return `${start}–${end} de ${total}`;
  });

  readonly exportData = computed(() =>
    this.reportExporter.buildExportSections(
      this.salesService.matchingSales(),
      this.summary(),
      this.periodLabel(),
      (id) => this.getVendorName(id)
    )
  );

  constructor() {
    const user = this.authService.currentUser?.();
    if (!user || user.rol === 'ADMIN') {
      this.authService
        .getUsers()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (users) => this.availableUsers.set(users),
          error: () => {},
        });
    }

    effect(() => {
      this.inspectedSaleId();
      this.showInspectorWhatsAppInput.set(false);
      this.inspectorWhatsAppPhone.set('');
    });

    effect(() => {
      const mode = this.selectedPeriod();
      const custom = this.appliedCustomRange();
      untracked(() => {
        if (mode === 'custom' && custom) {
          this.salesService.fetchPaginatedSales(0, this.salesService.pageSize(), {
            desde: `${custom.start}T00:00:00`,
            hasta: `${custom.end}T23:59:59`,
          });
        } else if (mode !== 'custom') {
          const filters = getPeriodDateRange(mode);
          this.salesService.fetchPaginatedSales(0, this.salesService.pageSize(), filters);
        }
      });
    });
  }

  private runContainerTransform(
    vtName: SalesVtName,
    mutate: () => void,
    onDone?: () => void,
    isExiting = false,
    rootClass?: string
  ): void {
    this.activeVt.set(vtName);
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      mutate,
      () => {
        this.activeVt.set(null);
        onDone?.();
      },
      { isExiting, rootClass }
    );
  }

  onSearchInput(query: string): void {
    this.salesService.setSearchQuery(query);
  }

  @HostListener('window:keydown.escape', ['$event'])
  onEscapeKey(event: Event): void {
    if (this.filtersPopoverOpen()) {
      event.preventDefault();
      this.closeFiltersPopover();
      return;
    }
    if (this.selectedSale() || this.cancelModalOpen() || this.customRangeOpen()) return;
    if (this.searchQuery().trim().length > 0) {
      event.preventDefault();
      this.onSearchInput('');
    }
  }

  ariaSort(field: SaleSortField): 'ascending' | 'descending' | 'none' {
    if (this.sortField() !== field) return 'none';
    return this.sortDirection() === 'asc' ? 'ascending' : 'descending';
  }

  onRowFocus(sale: Sale): void {
    if (this.inspectedSaleId() !== sale.id) {
      this.inspectedSaleId.set(sale.id);
      this.copiedInspectorNumber.set(false);
    }
  }

  onRowKeydown(event: KeyboardEvent, sale: Sale): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.viewDetails(sale);
    } else if (event.key === ' ') {
      event.preventDefault();
      this.selectRowForInspection(sale);
    }
  }

  onPeriodSelection(selection: string[]): void {
    const next = selection[0] as DatePeriod | undefined;
    if (next) {
      this.customRangeOpen.set(false);
      this.appliedCustomRange.set(null);
      this.selectedPeriod.set(next);
    }
  }

  openCustomRangeDialog(): void {
    if (this.customRangeOpen()) return;
    this.runContainerTransform('sales-range-transform', () => {
      this.customRangeOpen.set(true);
    });
  }

  closeCustomRangeDialog(): void {
    if (!this.customRangeOpen()) return;
    this.runContainerTransform(
      'sales-range-transform',
      () => this.customRangeOpen.set(false),
      undefined,
      true
    );
  }

  onDateRangeApplied(range: DateRangeSelection): void {
    this.customStartDate.set(range.start);
    this.customEndDate.set(range.end);
    this.appliedCustomRange.set(range);
    this.selectedPeriod.set('custom');
    this.closeCustomRangeDialog();
  }

  onCustomStartChange(start: string): void {
    this.customStartDate.set(start);
    if (start && this.customEndDate() < start) {
      this.customEndDate.set(start);
    }
  }

  onCustomEndChange(end: string): void {
    if (end && end < this.customStartDate()) {
      this.customEndDate.set(this.customStartDate());
      return;
    }
    this.customEndDate.set(end);
  }

  applyCustomRange(): void {
    const start = this.customStartDate();
    const end = this.customEndDate() >= start ? this.customEndDate() : start;
    if (!start || !end) return;
    this.onDateRangeApplied({ start, end });
  }

  setStatusFilter(status: SaleStatusFilter): void {
    this.salesService.setStatusFilter(status);
  }

  setPaymentFilter(method: SalePaymentFilter): void {
    this.salesService.setPaymentMethodFilter(method);
  }

  setChannelFilter(channel: SaleChannelFilter): void {
    this.salesService.setChannelFilter(channel);
  }

  togglePaymentFilter(method: Exclude<SalePaymentFilter, 'all'>): void {
    const next = this.paymentFilter() === method ? 'all' : method;
    this.salesService.setPaymentMethodFilter(next);
  }

  toggleChannelFilter(channel: Exclude<SaleChannelFilter, 'all'>): void {
    const next = this.channelFilter() === channel ? 'all' : channel;
    this.salesService.setChannelFilter(next);
  }

  toggleSort(field: SaleSortField): void {
    this.salesService.toggleSort(field);
  }

  sortIcon(field: SaleSortField): string {
    if (this.sortField() !== field) return 'unfold_more';
    return this.sortDirection() === 'asc' ? 'arrow_upward' : 'arrow_downward';
  }

  toggleFiltersPopover(source: 'mobile' | 'desktop' = 'desktop'): void {
    if (this.filtersPopoverOpen()) {
      this.closeFiltersPopover();
      return;
    }
    this.filtersTriggerSource.set(source);
    this.runContainerTransform(
      'sales-filters-transform',
      () => this.filtersPopoverOpen.set(true),
      undefined,
      false,
      'vt-notif-popover'
    );
  }

  closeFiltersPopover(): void {
    if (!this.filtersPopoverOpen()) return;
    this.runContainerTransform(
      'sales-filters-transform',
      () => this.filtersPopoverOpen.set(false),
      undefined,
      true,
      'vt-notif-popover'
    );
  }

  clearSecondaryFilters(): void {
    this.salesService.setPaymentMethodFilter('all');
    this.salesService.setChannelFilter('all');
  }

  clearAllFilters(): void {
    this.salesService.clearClientFilters();
    this.filtersPopoverOpen.set(false);
    this.customRangeOpen.set(false);
    this.appliedCustomRange.set(null);
    if (this.selectedPeriod() !== 'all') {
      this.selectedPeriod.set('all');
    }
  }

  selectRowForInspection(sale: Sale): void {
    this.inspectedSaleId.set(sale.id);
    this.copiedInspectorNumber.set(false);
    // On viewports narrower than xl where the side inspector is hidden, open the receipt dialog directly
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      this.viewDetails(sale);
    }
  }

  copySaleCodeOnly(saleNumber: string): void {
    navigator?.clipboard?.writeText(saleNumber).catch(() => {});
    this.toastService.info(`Código ${saleNumber} copiado`);
  }

  copyInspectorSummary(sale: Sale): void {
    const text = formatSaleAuditClipboard(sale, this.getSaleVendorName(sale), this.taxPercent());
    navigator?.clipboard?.writeText(text).catch(() => {});
    this.copiedInspectorNumber.set(true);
    this.toastService.success('Resumen contable copiado al portapapeles');
    setTimeout(() => this.copiedInspectorNumber.set(false), 1800);
  }

  viewDetails(sale: Sale): void {
    if (this.selectedSale()?.id === sale.id) return;
    this.inspectedSaleId.set(sale.id);
    this.activeSaleTriggerId.set(sale.id);
    this.runContainerTransform('sale-detail-transform', () => {
      this.selectedSale.set(sale);
    });
  }

  closeDetails(): void {
    if (!this.selectedSale()) return;
    this.runContainerTransform(
      'sale-detail-transform',
      () => this.selectedSale.set(null),
      () => this.activeSaleTriggerId.set(null),
      true
    );
  }

  openCancelFromDetail(sale: Sale): void {
    this.selectedSale.set(null);
    this.saleToCancel.set(sale);
    this.activeSaleTriggerId.set(sale.id);
    this.cancelModalOpen.set(true);
  }

  openCancelModal(sale: Sale): void {
    if (this.cancelModalOpen()) return;
    this.saleToCancel.set(sale);
    this.activeSaleTriggerId.set(sale.id);
    this.runContainerTransform('sale-cancel-transform', () => {
      this.cancelModalOpen.set(true);
    });
  }

  closeCancelModal(): void {
    if (!this.cancelModalOpen()) return;
    this.runContainerTransform(
      'sale-cancel-transform',
      () => this.cancelModalOpen.set(false),
      () => {
        this.saleToCancel.set(null);
        this.activeSaleTriggerId.set(null);
      },
      true
    );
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

  printTicket(sale: Sale): void {
    const config = this.settingsService.config();
    const meta = parseSaleNotesMetadata(sale);
    const isBoleta = meta.documentLabel?.toLowerCase().includes('boleta');
    printThermalReceipt(
      {
        businessName: config?.businessName || 'DENRAF',
        ruc: config?.ruc || '20123456789',
        address: config?.address || 'Jr. La Moda 123, Huancayo',
        businessPhone: config?.phone || undefined,
        logoUrl: config?.logoUrl || undefined,
        footerMessage: config?.ticketFooterMessage || undefined,
        documentTitle: isBoleta ? 'BOLETA DE VENTA ELECTRÓNICA' : 'NOTA DE VENTA COMERCIAL',
        saleNumber: sale.saleNumber,
        createdAt: new Date(sale.date),
        clientName: sale.customer?.name || 'Clientes Varios',
        clientPhone: sale.customer?.phone || undefined,
        channelLabel: meta.channelLabel,
        cashierName: this.getSaleVendorName(sale),
        items: sale.items.map((item) => ({
          name: item.productName,
          quantity: item.quantity,
          lineTotal: item.subtotal || item.unitPrice * item.quantity,
          variantLabel: [item.size, item.color].filter(Boolean).join(' · ') || undefined,
        })),
        discountAmount: sale.discount,
        subtotal: sale.subtotal,
        tax: sale.tax,
        taxPercent: this.taxPercent(),
        total: sale.total,
        paymentLabel: formatPaymentMethodLabel(sale.paymentMethod),
        amountPaid: meta.amountPaid,
        changeDue: meta.changeDue,
        statusBanner: isSaleCancelled(sale.status) ? 'ANULADA' : undefined,
      },
      () => this.toastService.info(`Imprimiendo ${sale.saleNumber}...`)
    );
  }

  onInspectorWhatsAppAction(sale: Sale): void {
    if (sale.customer?.phone) {
      this.sendInspectorWhatsApp(sale, sale.customer.phone);
    } else {
      this.showInspectorWhatsAppInput.update((open) => !open);
    }
  }

  sendInspectorWhatsApp(sale: Sale, overridePhone?: string): void {
    const businessName = this.settingsService.config()?.businessName || 'DENRAF';
    const address = this.settingsService.config()?.address || 'Jr. La Moda 123, Huancayo';
    const dateStr = `${formatSpanishDate(sale.date)} ${formatSpanishTime(sale.date)}`;

    let message = `Hola *${sale.customer?.name || 'Cliente'}*, te compartimos tu comprobante de *${businessName}*.\n\n`;
    message += `Comprobante: *${sale.saleNumber}*\n`;
    message += `Fecha: ${dateStr}\n\n*Detalle:*\n`;
    for (const item of sale.items) {
      const variant = [item.size, item.color].filter(Boolean).join(' - ');
      const lineTotal = (item.subtotal || item.unitPrice * item.quantity).toFixed(2);
      message += `• ${item.quantity}x ${item.productName}${variant ? ` (${variant})` : ''} — S/ ${lineTotal}\n`;
    }
    if (sale.discount > 0) {
      message += `\nDescuento: -S/ ${sale.discount.toFixed(2)}\n`;
    }
    message += `Op. Gravada: S/ ${sale.subtotal.toFixed(2)}\n`;
    message += `IGV (${this.taxPercent()}%): S/ ${sale.tax.toFixed(2)}\n`;
    message += `*TOTAL: S/ ${sale.total.toFixed(2)}*\n`;
    message += `Pago: ${formatPaymentMethodLabel(sale.paymentMethod)}\n\n_${address}_`;

    const cleanPhone = (overridePhone ?? sale.customer?.phone ?? '').replace(/\D/g, '');
    const waUrl = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`
      : `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(waUrl, '_blank');
    this.showInspectorWhatsAppInput.set(false);
  }

  onDetailPrinted(sale: Sale): void {
    this.toastService.info(`Imprimiendo ${sale.saleNumber}...`);
  }

  canCancelSale(sale: Sale): boolean {
    if (sale.status !== 'completed') return false;
    const currentUser = this.authService.currentUser?.();
    if (!currentUser) return true;
    return currentUser.rol === 'ADMIN' || currentUser.id === sale.vendedorId;
  }

  getSaleVendorName(sale: Sale): string {
    const byId = sale.vendedorId
      ? this.availableUsers().find((u) => u.id === sale.vendedorId)?.nombre
      : undefined;
    if (byId) return byId;

    const createdBy = sale.createdBy?.trim();
    if (
      createdBy &&
      createdBy.toLowerCase() !== 'sistema' &&
      createdBy !== sale.vendedorId &&
      !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(createdBy)
    ) {
      return createdBy;
    }

    return this.getVendorName(sale.vendedorId);
  }

  getVendorName(id?: string): string {
    if (!id) return 'Sistema';
    const user = this.availableUsers().find((u) => u.id === id);
    if (user) return user.nombre;
    const currentUser = this.authService.currentUser?.();
    if (currentUser?.id === id && currentUser.nombre) return currentUser.nombre;
    return `Vendedor ${id.substring(0, 4)}`;
  }

  formatDate(date: Date | string): string {
    return formatSpanishDate(date);
  }

  formatTime(date: Date | string): string {
    return formatSpanishTime(date);
  }

  getPaymentMethodLabel(method: string): string {
    return formatPaymentMethodLabel(method);
  }

  getPaymentMethodIcon(method: string): string {
    return getPaymentMethodIcon(method);
  }

  getResolvedChannelLabel(sale: Sale): string {
    return parseSaleNotesMetadata(sale).channelLabel;
  }

  getStatusBadge(status: string) {
    return resolveSaleStatusBadge(status);
  }

  isCancelled(status: string): boolean {
    return isSaleCancelled(status);
  }

  getSaleUnits(sale: Sale): number {
    return sale.items.reduce((sum, item) => sum + (item.quantity || 0), 0);
  }

  getGarmentSummary(sale: Sale): string {
    const first = sale.items[0];
    if (!first) return 'Sin prendas';
    const extra = sale.items.length - 1;
    return extra > 0 ? `${first.productName} +${extra}` : first.productName;
  }

  getProductImage(productId: string): string | null {
    return this.productService?.getProductById(productId)?.image ?? null;
  }

  statusCount(status: SaleStatusFilter): number {
    const dist = this.statusCounts();
    if (status === 'completed') return dist.completed;
    if (status === 'cancelled') return dist.cancelled;
    return dist.total;
  }

  paymentCount(method: SalePaymentFilter): number {
    const dist = this.paymentCounts();
    if (method === 'all') return dist.total;
    return dist.byPayment[method];
  }

  channelCount(channel: SaleChannelFilter): number {
    const dist = this.channelCounts();
    if (channel === 'all') return dist.total;
    return dist.byChannel[channel];
  }

  firstPage(): void {
    if (this.salesService.currentPage() > 0) {
      this.salesService.fetchPaginatedSales(0, this.salesService.pageSize());
    }
  }

  lastPage(): void {
    const last = Math.max(0, this.salesService.totalPages() - 1);
    if (this.salesService.currentPage() < last) {
      this.salesService.fetchPaginatedSales(last, this.salesService.pageSize());
    }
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

  onPageSizeSelection(selection: string[]): void {
    const parsed = Number.parseInt(selection[0] ?? '10', 10);
    if (Number.isFinite(parsed) && parsed !== this.salesService.pageSize()) {
      this.salesService.changePageSize(parsed);
    }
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
