import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { BackendAuthService, UserDTO } from '../../core/services/backend-auth.service';
import { GamificationService } from '../../core/services/gamification.service';
import { ToastService } from '../../core/services/toast.service';
import { StageOverlayService } from '../../core/dialog/stage-overlay.service';
import { UiPageHeaderComponent } from '../../shared/ui/ui-page-header/ui-page-header.component';
import { UiEmptyStateComponent } from '../../shared/ui/ui-empty-state/ui-empty-state.component';
import { UiSkeletonComponent } from '../../shared/ui/ui-skeleton/ui-skeleton.component';
import { M3CardComponent } from '../../shared/components/card/card.component';
import { M3ButtonComponent } from '../../shared/components/button/button.component';
import { M3ChipComponent } from '../../shared/components/chip/chip.component';
import { M3DialogComponent } from '../../shared/components/dialog/dialog.component';
import { M3TextFieldComponent } from '../../shared/components/text-field/text-field.component';
import { M3LinearProgressComponent } from '../../shared/components/progress/linear-progress.component';
import {
  CanonicalUserRole,
  RBAC_PERMISSIONS_MATRIX,
  UserFilterTab,
  UserFormDraft,
  computePasswordStrength,
  computeUsersSummary,
  extractBackendErrorMessage,
  filterUsers,
  formatAccountCreatedDate,
  getUserInitials,
  isUserActive,
  normalizeUserRole,
  roleDisplayLabel,
  sortUsersForDisplay,
  validateUserForm,
} from './domain/users.rules';

type UsersVtName = 'user-form-transform' | 'user-status-transform';

@Component({
  selector: 'app-users-page',
  standalone: true,
  imports: [
    CommonModule,
    DecimalPipe,
    FormsModule,
    UiPageHeaderComponent,
    UiEmptyStateComponent,
    UiSkeletonComponent,
    M3CardComponent,
    M3ButtonComponent,
    M3ChipComponent,
    M3DialogComponent,
    M3TextFieldComponent,
    M3LinearProgressComponent,
  ],
  templateUrl: './users-page.component.html',
  styleUrl: './users-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UsersPageComponent implements OnInit {
  readonly authService = inject(BackendAuthService);
  private readonly gamificationService = inject(GamificationService);
  private readonly toast = inject(ToastService);
  private readonly stageOverlay = inject(StageOverlayService);
  private readonly appRef = inject(ApplicationRef);

  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;

  readonly rbacMatrix = RBAC_PERMISSIONS_MATRIX;
  readonly vendorPermissions = RBAC_PERMISSIONS_MATRIX.filter((p) => p.allowedForVendor);
  readonly adminExclusivePermissions = RBAC_PERMISSIONS_MATRIX.filter((p) => !p.allowedForVendor);

  // Core state
  readonly users = signal<UserDTO[]>([]);
  readonly isLoading = signal<boolean>(true);
  readonly isRefreshing = signal<boolean>(false);
  readonly loadError = signal<string | null>(null);

  // Search & filter
  readonly searchQuery = signal<string>('');
  readonly activeTab = signal<UserFilterTab>('all');

  // Container Transform & Dialog state
  readonly activeVt = signal<UsersVtName | null>(null);
  readonly activeStageVt = signal<'users-list-stage' | null>(null);
  readonly activeFormTriggerId = signal<string | null>(null);
  readonly activeStatusTriggerId = signal<string | null>(null);

  readonly isFormOpen = signal<boolean>(false);
  readonly editingUser = signal<UserDTO | null>(null);
  readonly isSaving = signal<boolean>(false);
  readonly formError = signal<string | null>(null);

  readonly statusTarget = signal<UserDTO | null>(null);
  readonly isUpdatingStatus = signal<boolean>(false);

  // Form draft signals
  readonly formNombre = signal<string>('');
  readonly formEmail = signal<string>('');
  readonly formPassword = signal<string>('');
  readonly formRole = signal<CanonicalUserRole>('VENDOR');

  // Derived View Models
  readonly isEditing = computed(() => this.editingUser() !== null);

  readonly isEditingSelf = computed(() => {
    const editing = this.editingUser();
    const currentId = this.authService.currentUser()?.id;
    return Boolean(editing && currentId && editing.id === currentId);
  });

  readonly summary = computed(() => computeUsersSummary(this.users()));

  readonly filteredUsers = computed(() =>
    sortUsersForDisplay(
      filterUsers(this.users(), this.searchQuery(), this.activeTab()),
      this.authService.currentUser()?.id
    )
  );

  readonly headerSubtitle = computed(() => {
    const s = this.summary();
    const parts = [
      `${s.active} ${s.active === 1 ? 'activo' : 'activos'}`,
      `${s.admins} ${s.admins === 1 ? 'admin' : 'admins'}`,
      `${s.vendors} ${s.vendors === 1 ? 'asesor' : 'asesores'}`,
    ];
    if (s.inactive > 0) parts.push(`${s.inactive} inhabilitados`);
    return parts.join(' · ');
  });

  readonly passwordStrength = computed(() => computePasswordStrength(this.formPassword()));

  readonly leaderboardByUserId = computed(() => {
    const map = new Map<string, { sales: number; revenue: number; points: number }>();
    for (const entry of this.gamificationService.allLeaderboard()) {
      map.set(entry.userId, {
        sales: entry.totalSales || 0,
        revenue: entry.totalRevenue || 0,
        points: entry.points || 0,
      });
    }
    return map;
  });

  ngOnInit(): void {
    void this.loadUsers();
    if (this.gamificationService.allLeaderboard().length === 0) {
      this.gamificationService.updateLeaderboard();
    }
  }

  @HostListener('window:keydown.f2', ['$event'])
  onF2Shortcut(event: Event): void {
    if (this.isFormOpen() || this.statusTarget()) return;
    event.preventDefault();
    this.searchInput?.nativeElement?.focus();
    this.searchInput?.nativeElement?.select();
  }

  async loadUsers(silent = false): Promise<void> {
    if (silent) {
      this.isRefreshing.set(true);
    } else {
      this.isLoading.set(true);
    }
    this.loadError.set(null);

    try {
      const data = await firstValueFrom(this.authService.getUsers(true));
      this.users.set(data || []);
    } catch {
      this.loadError.set('No se pudieron cargar las cuentas de usuario. Verifica tu conexión.');
      if (!silent) {
        this.toast.error('No se pudieron cargar los usuarios.');
      }
    } finally {
      this.isLoading.set(false);
      this.isRefreshing.set(false);
    }
  }

  onSearchInput(event: Event): void {
    this.searchQuery.set((event.target as HTMLInputElement).value);
  }

  onSearchKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.searchQuery()) {
      event.preventDefault();
      this.searchQuery.set('');
    }
  }

  clearSearch(): void {
    this.searchQuery.set('');
    this.searchInput?.nativeElement?.focus();
  }

  setFilterTab(tab: UserFilterTab): void {
    if (this.activeTab() === tab) return;
    this.activeStageVt.set('users-list-stage');
    this.appRef.tick();
    this.stageOverlay.runViewTransition(
      () => this.activeTab.set(tab),
      () => this.activeStageVt.set(null),
      { rootClass: 'vt-view-switch' }
    );
  }

  copyEmail(email: string, event?: Event): void {
    event?.stopPropagation();
    navigator?.clipboard?.writeText(email).catch(() => {});
    this.toast.info(`Correo ${email} copiado`);
  }

  // --- Helpers ---
  isCurrentSession(user: UserDTO): boolean {
    return user.id === this.authService.currentUser()?.id;
  }

  isActive(user: UserDTO): boolean {
    return isUserActive(user);
  }

  normalizedRole(user: UserDTO): CanonicalUserRole {
    return normalizeUserRole(user.rol);
  }

  roleLabel(role: string): string {
    return roleDisplayLabel(role);
  }

  initials(name: string): string {
    return getUserInitials(name);
  }

  createdLabel(user: UserDTO): string | null {
    return formatAccountCreatedDate(user.createdAt);
  }

  userActivity(userId: string): { sales: number; revenue: number; points: number } {
    return this.leaderboardByUserId().get(userId) ?? { sales: 0, revenue: 0, points: 0 };
  }

  // --- Create / Edit Dialog (Container Transform) ---
  openCreateModal(): void {
    if (this.isFormOpen()) return;
    this.editingUser.set(null);
    this.formNombre.set('');
    this.formEmail.set('');
    this.formPassword.set('');
    this.formRole.set('VENDOR');
    this.formError.set(null);
    this.activeFormTriggerId.set('create');

    this.runContainerTransform('user-form-transform', () => this.isFormOpen.set(true), false);
  }

  openEditModal(user: UserDTO, triggerId: string, event?: Event): void {
    event?.stopPropagation();
    if (this.isFormOpen()) return;
    this.editingUser.set(user);
    this.formNombre.set(user.nombre);
    this.formEmail.set(user.email);
    this.formPassword.set('');
    this.formRole.set(normalizeUserRole(user.rol));
    this.formError.set(null);
    this.activeFormTriggerId.set(triggerId);

    this.runContainerTransform('user-form-transform', () => this.isFormOpen.set(true), false);
  }

  closeFormModal(): void {
    if (!this.isFormOpen() || this.isSaving()) return;
    this.runContainerTransform(
      'user-form-transform',
      () => {
        this.isFormOpen.set(false);
        this.editingUser.set(null);
        this.formError.set(null);
      },
      true,
      () => this.activeFormTriggerId.set(null)
    );
  }

  selectFormRole(role: CanonicalUserRole): void {
    if (this.isEditingSelf() && role !== 'ADMIN') {
      this.formError.set('No puedes degradar tu propia cuenta de Administrador.');
      return;
    }
    this.formError.set(null);
    this.formRole.set(role);
  }

  async saveUser(): Promise<void> {
    if (this.isSaving()) return;

    const draft: UserFormDraft = {
      nombre: this.formNombre(),
      email: this.formEmail(),
      password: this.formPassword(),
      rol: this.formRole(),
    };

    const validationError = validateUserForm(draft, this.isEditing());
    if (validationError) {
      this.formError.set(validationError);
      return;
    }

    if (this.isEditingSelf() && draft.rol !== 'ADMIN') {
      this.formError.set('No puedes degradar tu propia cuenta de Administrador.');
      return;
    }

    this.formError.set(null);
    this.isSaving.set(true);

    const editing = this.editingUser();

    try {
      if (editing) {
        const payload: { nombre: string; email: string; rol: CanonicalUserRole; password?: string } = {
          nombre: draft.nombre.trim(),
          email: draft.email.trim().toLowerCase(),
          rol: draft.rol,
        };
        if (draft.password.trim()) {
          payload.password = draft.password;
        }

        await firstValueFrom(this.authService.updateUser(editing.id, payload));

        if (this.isEditingSelf()) {
          this.authService.syncCurrentUserProfile({
            nombre: payload.nombre,
            email: payload.email,
          });
        }

        this.toast.success('Usuario actualizado correctamente');
      } else {
        await firstValueFrom(
          this.authService.registerUser({
            nombre: draft.nombre.trim(),
            email: draft.email.trim().toLowerCase(),
            password: draft.password,
            rol: draft.rol,
          })
        );
        this.toast.success('Usuario registrado correctamente');
      }

      this.isSaving.set(false);
      await this.loadUsers(true);
      this.gamificationService.updateLeaderboard();
      this.closeFormModal();
    } catch (err) {
      this.formError.set(
        extractBackendErrorMessage(
          err,
          editing ? 'No se pudo actualizar el usuario.' : 'No se pudo registrar el usuario.'
        )
      );
    } finally {
      this.isSaving.set(false);
    }
  }

  // --- Disable / Reactivate Confirmation Dialog ---
  requestStatusToggle(user: UserDTO, triggerId: string, event?: Event): void {
    event?.stopPropagation();
    if (this.statusTarget()) return;
    if (this.isCurrentSession(user) && this.isActive(user)) {
      this.toast.error('No puedes inhabilitar tu propia cuenta actual.');
      return;
    }
    this.activeStatusTriggerId.set(triggerId);
    this.runContainerTransform('user-status-transform', () => this.statusTarget.set(user), false);
  }

  cancelStatusToggle(): void {
    if (!this.statusTarget() || this.isUpdatingStatus()) return;
    this.runContainerTransform(
      'user-status-transform',
      () => this.statusTarget.set(null),
      true,
      () => this.activeStatusTriggerId.set(null)
    );
  }

  async confirmStatusToggle(): Promise<void> {
    const target = this.statusTarget();
    if (!target || this.isUpdatingStatus()) return;
    this.isUpdatingStatus.set(true);

    const active = this.isActive(target);

    try {
      if (active) {
        await firstValueFrom(this.authService.deleteUser(target.id));
        this.toast.info(`Cuenta de ${target.nombre} inhabilitada`);
      } else {
        await firstValueFrom(this.authService.reactivateUser(target.id));
        this.toast.success(`Cuenta de ${target.nombre} reactivada`);
      }

      this.isUpdatingStatus.set(false);
      await this.loadUsers(true);
      this.gamificationService.updateLeaderboard();
      this.cancelStatusToggle();
    } catch (err) {
      this.toast.error(
        extractBackendErrorMessage(err, 'No se pudo cambiar el estado del usuario.')
      );
    } finally {
      this.isUpdatingStatus.set(false);
    }
  }

  private runContainerTransform(
    vtName: UsersVtName,
    mutate: () => void,
    isExiting: boolean,
    onDone?: () => void
  ): void {
    this.activeVt.set(vtName);
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      mutate,
      () => {
        this.activeVt.set(null);
        onDone?.();
      },
      { isExiting }
    );
  }
}
