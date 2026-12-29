import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ClientService } from '../../core/services/client.service';
import { SalesService } from '../../core/services/sales.service';
import { BackendAuthService } from '../../core/services/backend-auth.service';
import { StageOverlayService } from '../../core/dialog/stage-overlay.service';
import { Client } from '../../core/models';
import { UiPageHeaderComponent } from '../../shared/ui/ui-page-header/ui-page-header.component';
import { UiEmptyStateComponent } from '../../shared/ui/ui-empty-state/ui-empty-state.component';
import { UiExportMenuComponent } from '../../shared/ui/ui-export-menu/ui-export-menu.component';
import { M3CardComponent } from '../../shared/components/card/card.component';
import { M3ButtonComponent } from '../../shared/components/button/button.component';
import {
  M3ButtonGroupComponent,
  M3ButtonGroupOption,
} from '../../shared/components/button/button-group.component';
import { M3DialogComponent } from '../../shared/components/dialog/dialog.component';
import { M3TextFieldComponent } from '../../shared/components/text-field/text-field.component';
import { M3LoadingIndicatorComponent } from '../../shared/components/progress/loading-indicator.component';
import {
  CLIENT_BOTTOM_SIZES,
  CLIENT_STYLES,
  CLIENT_TOP_SIZES,
  ClientSortField,
  ClientTier,
  ClientTierFilter,
  EnrichedClient,
  buildClientsExportSections,
  buildWhatsappUrl,
  computeClientTierProgress,
  computeClientsSummary,
  enrichClientsWithSales,
  filterAndSortClients,
  formatClientDate,
  formatRelativeVisit,
  isValidClientEmail,
  isValidClientPhone,
  paginateClients,
} from './domain/client.rules';

export type ClientModalStep = 'CONTACT' | 'PROFILE';
export type ClientVtName =
  | 'client-form-transform'
  | 'client-detail-transform'
  | 'client-delete-transform';

const SORT_OPTIONS: M3ButtonGroupOption[] = [
  { id: 'ltv', label: 'LTV' },
  { id: 'recent', label: 'Visita' },
  { id: 'name', label: 'A–Z' },
];

const PAGE_SIZE_OPTIONS: M3ButtonGroupOption[] = [
  { id: '12', label: '12' },
  { id: '24', label: '24' },
  { id: '48', label: '48' },
];

@Component({
  selector: 'app-clients-page',
  standalone: true,
  imports: [
    CommonModule,
    UiPageHeaderComponent,
    UiEmptyStateComponent,
    UiExportMenuComponent,
    M3CardComponent,
    M3ButtonComponent,
    M3ButtonGroupComponent,
    M3DialogComponent,
    M3TextFieldComponent,
    M3LoadingIndicatorComponent,
  ],
  templateUrl: './clients-page.component.html',
  styleUrls: ['./clients-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientsPageComponent {
  readonly clientService = inject(ClientService);
  private readonly salesService = inject(SalesService);
  private readonly authService = inject(BackendAuthService, { optional: true });
  private readonly stageOverlay = inject(StageOverlayService);
  private readonly appRef = inject(ApplicationRef);

  @ViewChild('searchInput') searchInputRef?: ElementRef<HTMLInputElement>;

  readonly sortOptions = SORT_OPTIONS;
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;
  readonly topSizes = CLIENT_TOP_SIZES;
  readonly bottomSizes = CLIENT_BOTTOM_SIZES;
  readonly styles = CLIENT_STYLES;

  // --- List, Filter & Pagination State ---
  readonly searchQuery = signal('');
  readonly tierFilter = signal<ClientTierFilter>('all');
  readonly sortField = signal<ClientSortField>('ltv');
  readonly currentPage = signal(1);
  readonly pageSize = signal(12);
  readonly isSyncing = signal(false);
  readonly isSwitchingStep = signal(false);
  readonly selectedClientId = signal<string | null>(null);

  // --- Dialog & Container Transform State ---
  readonly isFormDialogOpen = signal(false);
  readonly editingClient = signal<EnrichedClient | null>(null);
  readonly detailClient = signal<EnrichedClient | null>(null);
  readonly deleteTarget = signal<EnrichedClient | null>(null);
  readonly activeVt = signal<ClientVtName | null>(null);
  readonly activeTriggerId = signal<string | null>(null);

  // --- Form Wizard State ---
  readonly activeModalStep = signal<ClientModalStep>('CONTACT');
  readonly stepDirection = signal<'forward' | 'backward'>('forward');
  readonly formName = signal('');
  readonly formPhone = signal('');
  readonly formEmail = signal('');
  readonly formAddress = signal('');
  readonly formSizeTop = signal<string>('');
  readonly formSizeBottom = signal('');
  readonly formStyle = signal('');
  readonly formNotes = signal('');
  readonly formError = signal('');

  readonly isLoading = this.clientService.isLoading;
  readonly isSaving = this.clientService.isSaving;

  /** Only ADMIN can permanently delete client records (mirrors SecurityConfig.java). */
  readonly canDeleteClients = computed(() => {
    const rol = this.authService?.currentUser?.()?.rol;
    return !rol || rol.trim().toUpperCase() === 'ADMIN';
  });

  // --- Enriched CRM Dataset ---
  readonly enrichedClients = computed(() =>
    enrichClientsWithSales(this.clientService.clients(), this.salesService.allSales())
  );

  readonly summary = computed(() => computeClientsSummary(this.enrichedClients()));

  readonly filteredClients = computed(() =>
    filterAndSortClients(
      this.enrichedClients(),
      this.searchQuery(),
      this.tierFilter(),
      this.sortField()
    )
  );

  readonly paginated = computed(() =>
    paginateClients(this.filteredClients(), this.currentPage(), this.pageSize())
  );

  readonly selectedClient = computed<EnrichedClient | null>(() => {
    const items = this.paginated().items;
    if (items.length === 0) return null;
    const id = this.selectedClientId();
    return items.find((c) => c.id === id) ?? items[0];
  });

  readonly portfolioDistribution = computed(() => {
    const s = this.summary();
    if (s.total === 0) return { vip: 0, recurrent: 0, nuevo: 0 };
    const vip = Math.round((s.vip / s.total) * 100);
    const recurrent = Math.round((s.recurrent / s.total) * 100);
    return {
      vip,
      recurrent,
      nuevo: Math.max(0, 100 - vip - recurrent),
    };
  });

  readonly exportData = computed(() => buildClientsExportSections(this.filteredClients()));

  readonly headerSubtitle = computed(() => {
    const s = this.summary();
    return `${s.total} ${s.total === 1 ? 'cliente' : 'clientes'} · ${s.vip} VIP · Cartera S/ ${s.totalLtv.toLocaleString(
      'es-PE',
      {
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }
    )}`;
  });

  readonly isEditing = computed(() => this.editingClient() !== null);
  readonly modalTitle = computed(() =>
    this.isEditing() ? 'Editar ficha de cliente' : 'Nuevo cliente'
  );
  readonly modalSubtitle = computed(() =>
    this.isEditing()
      ? 'Contacto directo, tallas habituales y estilo'
      : 'Registra celular y tallas para atención personalizada'
  );

  readonly stepMotionClass = computed(() =>
    this.stepDirection() === 'forward' ? 'm3-anim-forward-in' : 'm3-anim-backward-in'
  );

  readonly tierFilterIndex = computed(() => {
    const f = this.tierFilter();
    if (f === 'gold') return 1;
    if (f === 'silver') return 2;
    if (f === 'nuevo') return 3;
    return 0;
  });

  readonly isContactStepValid = computed(
    () =>
      this.formName().trim().length >= 2 &&
      isValidClientPhone(this.formPhone()) &&
      isValidClientEmail(this.formEmail())
  );

  readonly canSubmitForm = computed(() => !this.isSaving() && this.isContactStepValid());

  readonly wizardFooterHint = computed(() => {
    if (this.activeModalStep() === 'CONTACT') {
      return 'Paso 1 de 2 · Nombre y celular obligatorios';
    }
    if (this.formName().trim().length < 2) {
      return 'Falta el nombre completo en el Paso 1.';
    }
    if (!isValidClientPhone(this.formPhone())) {
      return 'Ingresa un celular válido (7–15 dígitos) en el Paso 1.';
    }
    if (!isValidClientEmail(this.formEmail())) {
      return 'Corrige el formato del correo en el Paso 1.';
    }
    return 'Listo para guardar · Perfil CRM completo';
  });

  readonly hasAnyDialogOpen = computed(
    () => this.isFormDialogOpen() || !!this.detailClient() || !!this.deleteTarget()
  );

  // --- Keyboard A11y (F2 search + ArrowUp/ArrowDown Master-Detail navigation) ---
  @HostListener('window:keydown', ['$event'])
  onGlobalKeydown(event: KeyboardEvent): void {
    if (this.hasAnyDialogOpen()) return;
    if (event.key === 'F2') {
      event.preventDefault();
      this.searchInputRef?.nativeElement.focus();
      this.searchInputRef?.nativeElement.select();
      return;
    }

    const activeTag = (document.activeElement?.tagName || '').toLowerCase();
    if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') return;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const items = this.paginated().items;
      if (items.length <= 1) return;
      event.preventDefault();
      const currentId = this.selectedClient()?.id;
      const idx = items.findIndex((c) => c.id === currentId);
      const nextIdx =
        event.key === 'ArrowDown'
          ? (idx + 1) % items.length
          : (idx - 1 + items.length) % items.length;
      this.selectedClientId.set(items[nextIdx].id);
    }
  }

  selectClient(client: EnrichedClient): void {
    this.selectedClientId.set(client.id);
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      this.openDetail(client);
    }
  }

  tierProgress(spent: number) {
    return computeClientTierProgress(spent);
  }

  onSearchInput(event: Event): void {
    this.searchQuery.set((event.target as HTMLInputElement).value);
    this.currentPage.set(1);
  }

  onSearchKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.searchQuery()) {
      event.preventDefault();
      this.clearSearch();
    }
  }

  clearSearch(): void {
    this.searchQuery.set('');
    this.currentPage.set(1);
  }

  onEmptyStateAction(): void {
    if (this.searchQuery() || this.tierFilter() !== 'all') {
      this.searchQuery.set('');
      this.tierFilter.set('all');
      this.currentPage.set(1);
    } else {
      this.openCreate();
    }
  }

  setTierFilter(tier: ClientTierFilter): void {
    const next = this.tierFilter() === tier && tier !== 'all' ? 'all' : tier;
    this.tierFilter.set(next);
    this.currentPage.set(1);
  }

  selectSegmentTab(tier: 'all' | ClientTier): void {
    this.tierFilter.set(tier);
    this.currentPage.set(1);
  }

  onSortChange(values: string[]): void {
    const next = values[0];
    if (next === 'ltv' || next === 'recent' || next === 'name') {
      this.sortField.set(next);
      this.currentPage.set(1);
    }
  }

  onPageSizeChange(values: string[]): void {
    const next = Number(values[0]);
    if (Number.isFinite(next) && next > 0) {
      this.pageSize.set(next);
      this.currentPage.set(1);
    }
  }

  firstPage(): void {
    if (this.paginated().page > 1) {
      this.currentPage.set(1);
    }
  }

  prevPage(): void {
    if (this.paginated().page > 1) {
      this.currentPage.set(this.paginated().page - 1);
    }
  }

  nextPage(): void {
    if (this.paginated().page < this.paginated().totalPages) {
      this.currentPage.set(this.paginated().page + 1);
    }
  }

  lastPage(): void {
    const total = this.paginated().totalPages;
    if (this.paginated().page < total) {
      this.currentPage.set(total);
    }
  }

  async syncClients(): Promise<void> {
    if (this.isSyncing()) return;
    this.isSyncing.set(true);
    try {
      await this.clientService.forceSync();
    } finally {
      this.isSyncing.set(false);
    }
  }

  // --- Form Wizard Lifecycle (Container Transform + Directional Step Transitions) ---
  openCreate(): void {
    if (this.isFormDialogOpen()) return;
    this.editingClient.set(null);
    this.resetForm();
    this.activeTriggerId.set('create');
    this.activeVt.set('client-form-transform');
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.isFormDialogOpen.set(true),
      () => this.activeVt.set(null),
      { isExiting: false }
    );
  }

  openEdit(client: EnrichedClient, initialStep: ClientModalStep = 'CONTACT'): void {
    if (this.isFormDialogOpen()) return;
    this.editingClient.set(client);
    this.activeModalStep.set(initialStep);
    this.stepDirection.set('forward');
    this.formName.set(client.name);
    this.formPhone.set(client.phone);
    this.formEmail.set(client.email ?? '');
    this.formAddress.set(client.address ?? '');
    this.formSizeTop.set(client.sizeTop ?? '');
    this.formSizeBottom.set(client.sizeBottom ?? '');
    this.formStyle.set(client.stylePreference ?? '');
    this.formNotes.set(client.notes ?? '');
    this.formError.set('');

    this.activeTriggerId.set(`edit-${client.id}`);
    this.activeVt.set('client-form-transform');
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.isFormDialogOpen.set(true),
      () => this.activeVt.set(null),
      { isExiting: false }
    );
  }

  closeFormDialog(): void {
    if (!this.isFormDialogOpen() || this.isSaving()) return;
    this.activeVt.set('client-form-transform');
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.isFormDialogOpen.set(false),
      () => {
        this.activeVt.set(null);
        this.activeTriggerId.set(null);
        this.editingClient.set(null);
        this.resetForm();
      },
      { isExiting: true }
    );
  }

  onStepChange(tabId: string): void {
    const next: ClientModalStep = tabId === 'PROFILE' ? 'PROFILE' : 'CONTACT';
    if (next === this.activeModalStep()) return;
    if (next === 'PROFILE' && !this.validateContactStep()) return;
    this.transitionToStep(next);
  }

  goToProfileStep(): void {
    if (!this.validateContactStep()) return;
    this.transitionToStep('PROFILE');
  }

  goToContactStep(): void {
    this.transitionToStep('CONTACT');
  }

  private transitionToStep(next: ClientModalStep): void {
    if (next === this.activeModalStep()) return;
    const isBackward = next === 'CONTACT';
    this.stepDirection.set(isBackward ? 'backward' : 'forward');

    this.isSwitchingStep.set(true);
    this.appRef.tick();
    this.stageOverlay.runViewTransition(
      () => this.activeModalStep.set(next),
      () => this.isSwitchingStep.set(false),
      { isExiting: isBackward, rootClass: 'vt-wizard-step' }
    );
  }

  toggleSizeTop(size: string): void {
    this.formSizeTop.set(this.formSizeTop() === size ? '' : size);
  }

  toggleSizeBottom(size: string): void {
    this.formSizeBottom.set(this.formSizeBottom() === size ? '' : size);
  }

  toggleStyle(style: string): void {
    this.formStyle.set(this.formStyle() === style ? '' : style);
  }

  private validateContactStep(): boolean {
    const name = this.formName().trim();
    const phone = this.formPhone().trim();
    const email = this.formEmail().trim();

    if (name.length < 2) {
      this.formError.set('Ingresa el nombre completo del cliente (mínimo 2 caracteres).');
      return false;
    }
    if (!isValidClientPhone(phone)) {
      this.formError.set('Ingresa un número de celular válido (7 a 15 dígitos).');
      return false;
    }
    if (!isValidClientEmail(email)) {
      this.formError.set('El correo electrónico ingresado no tiene un formato válido.');
      return false;
    }

    this.formError.set('');
    return true;
  }

  async saveClient(): Promise<void> {
    if (this.isSaving()) return;
    if (!this.validateContactStep()) {
      this.activeModalStep.set('CONTACT');
      return;
    }

    const payload: Omit<
      Client,
      'id' | 'totalSpent' | 'totalPurchases' | 'tier' | 'createdAt' | 'updatedAt'
    > = {
      name: this.formName().trim(),
      phone: this.formPhone().trim(),
      email: this.formEmail().trim() || undefined,
      address: this.formAddress().trim() || undefined,
      sizeTop: this.formSizeTop() || undefined,
      sizeBottom: this.formSizeBottom() || undefined,
      stylePreference: this.formStyle() || undefined,
      notes: this.formNotes().trim() || undefined,
    };

    const editing = this.editingClient();
    try {
      if (editing) {
        await this.clientService.updateClientAsync(editing.id, payload);
      } else {
        await this.clientService.createClientAsync(payload);
      }
      this.closeFormDialog();
    } catch (err) {
      const msg =
        err instanceof Error && err.message && !err.message.startsWith('HTTP')
          ? err.message
          : 'No se pudo guardar en el servidor. Revisa los datos e intenta nuevamente.';
      this.formError.set(msg);
    }
  }

  private resetForm(): void {
    this.activeModalStep.set('CONTACT');
    this.stepDirection.set('forward');
    this.formName.set('');
    this.formPhone.set('');
    this.formEmail.set('');
    this.formAddress.set('');
    this.formSizeTop.set('');
    this.formSizeBottom.set('');
    this.formStyle.set('');
    this.formNotes.set('');
    this.formError.set('');
  }

  // --- CRM Detail Dialog (Container Transform) ---
  openDetail(client: EnrichedClient): void {
    if (this.detailClient()) return;
    this.activeTriggerId.set(`detail-${client.id}`);
    this.activeVt.set('client-detail-transform');
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.detailClient.set(client),
      () => this.activeVt.set(null),
      { isExiting: false }
    );
  }

  closeDetail(): void {
    if (!this.detailClient()) return;
    this.activeVt.set('client-detail-transform');
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.detailClient.set(null),
      () => {
        this.activeVt.set(null);
        this.activeTriggerId.set(null);
      },
      { isExiting: true }
    );
  }

  editFromDetail(): void {
    const current = this.detailClient();
    if (!current) return;
    this.detailClient.set(null);
    this.activeVt.set(null);
    this.activeTriggerId.set(null);
    this.openEdit(current);
  }

  // --- Delete Confirmation Dialog (Container Transform — ADMIN only) ---
  openDelete(client: EnrichedClient): void {
    if (!this.canDeleteClients() || this.deleteTarget()) return;
    this.activeTriggerId.set(`delete-${client.id}`);
    this.activeVt.set('client-delete-transform');
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.deleteTarget.set(client),
      () => this.activeVt.set(null),
      { isExiting: false }
    );
  }

  closeDelete(): void {
    if (!this.deleteTarget() || this.isSaving()) return;
    this.activeVt.set('client-delete-transform');
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.deleteTarget.set(null),
      () => {
        this.activeVt.set(null);
        this.activeTriggerId.set(null);
      },
      { isExiting: true }
    );
  }

  async executeDelete(): Promise<void> {
    const target = this.deleteTarget();
    if (!target || this.isSaving() || !this.canDeleteClients()) return;

    const deleted = await this.clientService.deleteClientAsync(target.id);
    if (deleted) {
      this.closeDelete();
    }
  }

  // --- Display Helpers ---
  tierMeta(tier: ClientTier): {
    label: string;
    icon: string;
    badgeClass: string;
    avatarClass: string;
    shellClass: string;
    rowClass: string;
  } {
    switch (tier) {
      case 'gold':
        return {
          label: 'VIP',
          icon: 'workspace_premium',
          badgeClass: 'tier-badge--vip',
          avatarClass: 'avatar--vip',
          shellClass: 'inspector-tier--vip',
          rowClass: 'directory-row--tier-vip',
        };
      case 'silver':
        return {
          label: 'Recurrente',
          icon: 'verified',
          badgeClass: 'tier-badge--recurrent',
          avatarClass: 'avatar--recurrent',
          shellClass: 'inspector-tier--recurrent',
          rowClass: 'directory-row--tier-recurrent',
        };
      default:
        return {
          label: 'Nuevo',
          icon: 'person',
          badgeClass: 'tier-badge--nuevo',
          avatarClass: 'avatar--nuevo',
          shellClass: 'inspector-tier--nuevo',
          rowClass: 'directory-row--tier-nuevo',
        };
    }
  }

  formatLastVisit(date: Date | null | undefined): string {
    return formatRelativeVisit(date);
  }

  formatDate(date: unknown): string {
    return formatClientDate(date);
  }

  whatsappLink(client: EnrichedClient): string {
    return buildWhatsappUrl(client.phone, client.name, {
      tier: client.resolvedTier,
      isAtRisk: client.isAtRisk,
    });
  }

  initials(name: string): string {
    const parts = (name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
}
