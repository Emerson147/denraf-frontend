import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  CreateAdminGoalPayload,
  GamificationService,
} from '../../core/services/gamification.service';
import { BackendAuthService } from '../../core/services/backend-auth.service';
import { StageOverlayService } from '../../core/dialog/stage-overlay.service';
import { Goal } from '../../core/models';
import { UiPageHeaderComponent } from '../../shared/ui/ui-page-header/ui-page-header.component';
import { UiEmptyStateComponent } from '../../shared/ui/ui-empty-state/ui-empty-state.component';
import { UiSkeletonComponent } from '../../shared/ui/ui-skeleton/ui-skeleton.component';
import { M3CardComponent } from '../../shared/components/card/card.component';
import { M3ButtonComponent } from '../../shared/components/button/button.component';
import {
  M3ButtonGroupComponent,
  M3ButtonGroupOption,
} from '../../shared/components/button/button-group.component';
import { M3ChipComponent } from '../../shared/components/chip/chip.component';
import { M3DialogComponent } from '../../shared/components/dialog/dialog.component';
import { M3TextFieldComponent } from '../../shared/components/text-field/text-field.component';
import { M3LinearProgressComponent } from '../../shared/components/progress/linear-progress.component';
import {
  AchievementStatusFilter,
  GoalStatusFilter,
  buildStreakCalendar,
  computeGoalProgress,
  computeLevelMetrics,
  enrichLeaderboard,
  filterAchievements,
  filterGoalsByStatus,
  findNextAchievementSpotlight,
  formatGoalMetricValue,
  formatGoalRemainingAmount,
  formatGoalRemainingDays,
  goalTypeLabel,
  tierLabel,
} from './domain/goals.rules';

type GoalsVtName = 'goal-form-transform' | 'goal-delete-transform';

const LEVEL_RING_CIRCUMFERENCE = 2 * Math.PI * 52; // r = 52
const MISSION_RING_CIRCUMFERENCE = 2 * Math.PI * 26; // r = 26

const PERIOD_OPTIONS: M3ButtonGroupOption[] = [
  { id: 'daily', label: 'Diaria' },
  { id: 'weekly', label: 'Semanal' },
  { id: 'monthly', label: 'Mensual' },
  { id: 'custom', label: 'Especial' },
];

const METRIC_OPTIONS: M3ButtonGroupOption[] = [
  { id: 'sales_count', label: 'Ventas (#)', icon: 'shopping_bag' },
  { id: 'revenue', label: 'Ingresos (S/)', icon: 'payments' },
];

@Component({
  selector: 'app-goals-page',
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
    M3ButtonGroupComponent,
    M3ChipComponent,
    M3DialogComponent,
    M3TextFieldComponent,
    M3LinearProgressComponent,
  ],
  templateUrl: './goals-page.component.html',
  styleUrl: './goals-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoalsPageComponent implements OnInit {
  readonly gamification = inject(GamificationService);
  private readonly authService = inject(BackendAuthService);
  private readonly stageOverlay = inject(StageOverlayService);
  private readonly appRef = inject(ApplicationRef);

  readonly periodOptions = PERIOD_OPTIONS;
  readonly metricOptions = METRIC_OPTIONS;
  readonly levelRingCircumference = LEVEL_RING_CIRCUMFERENCE;
  readonly missionRingCircumference = MISSION_RING_CIRCUMFERENCE;

  readonly currentUser = this.authService.currentUser;
  readonly isAdmin = computed(() => this.currentUser()?.rol === 'ADMIN');

  readonly loading = this.gamification.isLoading;
  readonly refreshing = this.gamification.isRefreshing;
  readonly error = this.gamification.error;

  readonly goalFilter = signal<GoalStatusFilter>('active');
  readonly achievementFilter = signal<AchievementStatusFilter>('all');

  readonly goalFilterIndex = computed(() => {
    const f = this.goalFilter();
    if (f === 'completed') return 1;
    if (f === 'all') return 2;
    return 0;
  });

  readonly achievementFilterIndex = computed(() => {
    const f = this.achievementFilter();
    if (f === 'unlocked') return 1;
    if (f === 'locked') return 2;
    return 0;
  });

  // Dialog & Container Transform state
  readonly activeVt = signal<GoalsVtName | null>(null);
  readonly activeStageVt = signal<'goals-missions-stage' | 'goals-trophies-stage' | null>(null);
  readonly activeDeleteTriggerId = signal<string | null>(null);
  readonly formOpen = signal(false);
  readonly isSubmitting = signal(false);
  readonly formError = signal<string | null>(null);

  readonly goalToDelete = signal<Goal | null>(null);
  readonly isDeleting = signal(false);

  // Admin Create Goal Form signals
  readonly formUserId = signal<string>('');
  readonly formTitle = signal<string>('');
  readonly formDescription = signal<string>('');
  readonly formMetric = signal<'sales_count' | 'revenue'>('sales_count');
  readonly formType = signal<'daily' | 'weekly' | 'monthly' | 'custom'>('weekly');
  readonly formTarget = signal<string>('10');
  readonly formReward = signal<string>('');

  // Derived View Models
  readonly levelMetrics = computed(() =>
    computeLevelMetrics(
      this.gamification.stats().totalPoints,
      this.gamification.stats().level
    )
  );

  readonly levelRingOffset = computed(
    () => LEVEL_RING_CIRCUMFERENCE * (1 - this.levelMetrics().progressPercent / 100)
  );

  readonly streakDays = computed(() =>
    buildStreakCalendar(this.gamification.stats().currentStreak)
  );

  readonly headerSubtitle = computed(() => {
    const name = this.currentUser()?.nombre ?? 'Usuario';
    const lvl = this.levelMetrics().level;
    const unlocked = this.gamification.unlockedAchievements().length;
    const total = this.gamification.allAchievements().length;
    return `${name} · Nivel ${lvl} · ${unlocked}/${total} galardones`;
  });

  readonly achievementCompletionPercent = computed(() => {
    const total = this.gamification.allAchievements().length;
    if (total === 0) return 0;
    return Math.round((this.gamification.unlockedAchievements().length / total) * 100);
  });

  readonly filteredGoals = computed(() =>
    filterGoalsByStatus(this.gamification.allGoals(), this.goalFilter())
  );

  readonly filteredAchievements = computed(() =>
    filterAchievements(this.gamification.allAchievements(), this.achievementFilter())
  );

  readonly nextAchievementSpotlight = computed(() =>
    findNextAchievementSpotlight(this.gamification.allAchievements())
  );

  readonly leaderboard = computed(() =>
    enrichLeaderboard(this.gamification.allLeaderboard(), this.currentUser()?.id)
  );

  readonly currentMonthLabel = computed(() => {
    const raw = new Date().toLocaleDateString('es-PE', { month: 'long', year: 'numeric' });
    return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : '';
  });

  ngOnInit(): void {
    void this.gamification.loadData();
  }

  setGoalFilter(filter: GoalStatusFilter): void {
    if (this.goalFilter() === filter) return;
    this.activeStageVt.set('goals-missions-stage');
    this.appRef.tick();
    this.stageOverlay.runViewTransition(
      () => this.goalFilter.set(filter),
      () => this.activeStageVt.set(null),
      { rootClass: 'vt-view-switch' }
    );
  }

  setAchievementFilter(filter: AchievementStatusFilter): void {
    if (this.achievementFilter() === filter) return;
    this.activeStageVt.set('goals-trophies-stage');
    this.appRef.tick();
    this.stageOverlay.runViewTransition(
      () => this.achievementFilter.set(filter),
      () => this.activeStageVt.set(null),
      { rootClass: 'vt-view-switch' }
    );
  }

  refreshData(): void {
    void this.gamification.refresh();
  }

  // --- Formatting & SVG Helpers ---
  goalProgress(current: number, target: number): number {
    return computeGoalProgress(current, target);
  }

  missionRingOffset(percent: number): number {
    return MISSION_RING_CIRCUMFERENCE * (1 - Math.max(0, Math.min(100, percent)) / 100);
  }

  achievementProgress(progress: number, requirement: number): number {
    return computeGoalProgress(progress, requirement);
  }

  formatMetric(value: number, metric: Goal['metric']): string {
    return formatGoalMetricValue(value, metric);
  }

  remainingAmountLabel(goal: Goal): string {
    return formatGoalRemainingAmount(goal.current, goal.target, goal.metric);
  }

  typeLabel(type: string): string {
    return goalTypeLabel(type);
  }

  badgeTierLabel(tier: string): string {
    return tierLabel(tier);
  }

  tierClass(tier: string): string {
    switch ((tier || '').toLowerCase()) {
      case 'platinum':
        return 'tier--platinum';
      case 'gold':
        return 'tier--gold';
      case 'silver':
        return 'tier--silver';
      default:
        return 'tier--bronze';
    }
  }

  remainingDaysLabel(goal: Goal): string {
    return formatGoalRemainingDays(goal.endDate, goal.status);
  }

  formatUnlockedDate(date?: Date): string {
    if (!date) return 'Desbloqueado';
    return new Intl.DateTimeFormat('es-PE', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date);
  }

  // --- Admin Goal Form Modal (Container Transform) ---
  openGoalModal(): void {
    if (this.formOpen()) return;
    const defaultUser = this.leaderboard()[0]?.userId ?? this.currentUser()?.id ?? '';
    this.formUserId.set(defaultUser);
    this.formTitle.set('');
    this.formDescription.set('');
    this.formMetric.set('sales_count');
    this.formType.set('weekly');
    this.formTarget.set('10');
    this.formReward.set('');
    this.formError.set(null);

    this.runContainerTransform('goal-form-transform', () => this.formOpen.set(true), false);
  }

  closeGoalModal(): void {
    if (!this.formOpen() || this.isSubmitting()) return;
    this.runContainerTransform('goal-form-transform', () => this.formOpen.set(false), true);
  }

  onFormPeriodChange(selection: string[]): void {
    const next = selection[0];
    if (next === 'daily' || next === 'weekly' || next === 'monthly' || next === 'custom') {
      this.formType.set(next);
    }
  }

  onFormMetricChange(selection: string[]): void {
    const next = selection[0];
    if (next === 'sales_count' || next === 'revenue') {
      this.formMetric.set(next);
    }
  }

  async saveGoal(): Promise<void> {
    if (this.isSubmitting()) return;

    const userId = this.formUserId().trim();
    const title = this.formTitle().trim();
    const target = Number(this.formTarget());

    if (!userId) {
      this.formError.set('Selecciona un vendedor para asignar la meta.');
      return;
    }
    if (!title) {
      this.formError.set('Ingresa un título claro para la meta.');
      return;
    }
    if (!Number.isFinite(target) || target <= 0) {
      this.formError.set('El objetivo debe ser un número mayor a 0.');
      return;
    }

    this.formError.set(null);
    this.isSubmitting.set(true);

    const payload: CreateAdminGoalPayload = {
      userId,
      title,
      description:
        this.formDescription().trim() ||
        `Objetivo: ${formatGoalMetricValue(target, this.formMetric())}`,
      metric: this.formMetric(),
      target: Math.round(target),
      type: this.formType(),
      reward: this.formReward().trim() || undefined,
    };

    try {
      const created = await this.gamification.assignAdminGoalAsync(payload);
      if (created) {
        this.isSubmitting.set(false);
        this.runContainerTransform('goal-form-transform', () => this.formOpen.set(false), true);
      }
    } finally {
      this.isSubmitting.set(false);
    }
  }

  // --- Admin Goal Delete Confirmation ---
  requestDeleteGoal(goal: Goal): void {
    if (this.goalToDelete()) return;
    this.activeDeleteTriggerId.set(goal.id);
    this.runContainerTransform('goal-delete-transform', () => this.goalToDelete.set(goal), false);
  }

  cancelDeleteGoal(): void {
    if (!this.goalToDelete() || this.isDeleting()) return;
    this.runContainerTransform(
      'goal-delete-transform',
      () => this.goalToDelete.set(null),
      true,
      () => this.activeDeleteTriggerId.set(null)
    );
  }

  async confirmDeleteGoal(): Promise<void> {
    const goal = this.goalToDelete();
    if (!goal || this.isDeleting()) return;
    this.isDeleting.set(true);

    try {
      const ok = await this.gamification.deleteGoalAsync(goal.id);
      if (ok) {
        this.isDeleting.set(false);
        this.runContainerTransform(
          'goal-delete-transform',
          () => this.goalToDelete.set(null),
          true,
          () => this.activeDeleteTriggerId.set(null)
        );
      }
    } finally {
      this.isDeleting.set(false);
    }
  }

  private runContainerTransform(
    vtName: GoalsVtName,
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
