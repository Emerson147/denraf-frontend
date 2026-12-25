import { Injectable, DestroyRef, signal, computed, inject, effect, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { map } from 'rxjs/operators';
import { Achievement, Goal, LeaderboardEntry, UserStats } from '../models';
import { ToastService } from './toast.service';
import { BackendAuthService } from './backend-auth.service';
import { ApiService } from './api.service';
import { ErrorHandlerService } from './error-handler.service';
import { parseGoalDate } from '../../features/goals/domain/goals.rules';

const SALES_SYNC_CHANNEL = 'denraf-sales-sync';

export interface CreateAdminGoalPayload {
  userId: string;
  title: string;
  description: string;
  metric: 'sales_count' | 'revenue';
  target: number;
  type?: 'daily' | 'weekly' | 'monthly' | 'custom';
  reward?: string;
}

const DEFAULT_USER_STATS: UserStats = {
  userId: '',
  totalPoints: 0,
  level: 1,
  achievementsUnlocked: [],
  currentStreak: 0,
  longestStreak: 0,
  totalSalesCompleted: 0,
  totalRevenueGenerated: 0,
  joinedAt: new Date(),
};

@Injectable({
  providedIn: 'root',
})
export class GamificationService {
  private readonly api = inject(ApiService);
  private readonly backendAuthService = inject(BackendAuthService);
  private readonly toastService = inject(ToastService);
  private readonly errorHandler = inject(ErrorHandlerService);
  private readonly destroyRef = inject(DestroyRef);
  private syncChannel: BroadcastChannel | null = null;

  // Estado reactivo (Fuente de verdad desde Spring Boot)
  private readonly achievements = signal<Achievement[]>([]);
  private readonly goals = signal<Goal[]>([]);
  private readonly leaderboard = signal<LeaderboardEntry[]>([]);
  private readonly userStats = signal<UserStats>({ ...DEFAULT_USER_STATS });

  readonly isLoading = signal<boolean>(false);
  readonly isRefreshing = signal<boolean>(false);
  readonly error = signal<string | null>(null);

  // Públicos (readonly)
  readonly allAchievements = this.achievements.asReadonly();
  readonly allGoals = this.goals.asReadonly();
  readonly allLeaderboard = this.leaderboard.asReadonly();
  readonly stats = this.userStats.asReadonly();

  // Computados
  readonly unlockedAchievements = computed(() => this.achievements().filter((a) => a.unlocked));
  readonly lockedAchievements = computed(() => this.achievements().filter((a) => !a.unlocked));
  readonly activeGoals = computed(() => this.goals().filter((g) => g.status === 'active'));
  readonly completedGoals = computed(() => this.goals().filter((g) => g.status === 'completed'));

  readonly currentLevel = computed(() => Math.max(1, this.userStats().level || 1));

  readonly pointsToNextLevel = computed(() => {
    const nextLevelPoints = this.currentLevel() * 500;
    const currentPoints = this.userStats().totalPoints || 0;
    return Math.max(0, nextLevelPoints - currentPoints);
  });

  constructor() {
    effect(() => {
      const user = this.backendAuthService.currentUser();
      untracked(() => {
        if (user) {
          this.loadData();
        } else {
          this.resetState();
        }
      });
    });

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.syncChannel = new BroadcastChannel(SALES_SYNC_CHANNEL);
        this.syncChannel.onmessage = (event: MessageEvent<{ type?: string }>) => {
          if (event.data?.type === 'sales-changed' && this.backendAuthService.currentUser()) {
            this.refreshSilent();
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
  }

  private resetState(): void {
    this.achievements.set([]);
    this.goals.set([]);
    this.leaderboard.set([]);
    this.userStats.set({ ...DEFAULT_USER_STATS, joinedAt: new Date() });
    this.error.set(null);
  }

  async loadData(options: { silent?: boolean } = {}): Promise<void> {
    const currentUser = this.backendAuthService.currentUser();
    if (!currentUser) return;

    const silent = options.silent ?? false;
    if (silent) {
      this.isRefreshing.set(true);
    } else {
      this.isLoading.set(true);
    }
    this.error.set(null);

    try {
      const results = await Promise.allSettled([
        this.fetchUserStats(),
        this.fetchUserAchievements(),
        this.fetchUserGoals(),
        this.fetchLeaderboard(),
      ]);

      const allFailed = results.every((r) => r.status === 'rejected');
      if (allFailed) {
        this.error.set('No se pudo cargar el módulo de metas. Verifica tu conexión e intenta nuevamente.');
      }
    } finally {
      this.isLoading.set(false);
      this.isRefreshing.set(false);
    }
  }

  async refresh(): Promise<void> {
    await this.loadData({ silent: false });
  }

  async refreshSilent(): Promise<void> {
    await this.loadData({ silent: true });
  }

  private async fetchUserStats(): Promise<void> {
    const stats = await firstValueFrom(this.api.get<any>('gamification/me/stats'));
    if (stats) {
      this.userStats.set({
        ...stats,
        totalPoints: Number(stats.totalPoints || 0),
        level: Number(stats.level || 1),
        currentStreak: Number(stats.currentStreak || 0),
        longestStreak: Number(stats.longestStreak || 0),
        totalSalesCompleted: Number(stats.totalSalesCompleted || 0),
        totalRevenueGenerated: Number(stats.totalRevenueGenerated || 0),
        joinedAt: parseGoalDate(stats.joinedAt),
      });
    }
  }

  private async fetchUserAchievements(): Promise<void> {
    let list = await firstValueFrom(this.api.get<any[]>('gamification/me/achievements'));
    if (!list || list.length === 0) {
      await firstValueFrom(this.api.post<void>('gamification/me/initialize', {}));
      list = await firstValueFrom(this.api.get<any[]>('gamification/me/achievements'));
    }

    const mapped: Achievement[] = (list || []).map((a) => ({
      id: a.achievementKey || a.id,
      title: a.title,
      description: a.description,
      icon: a.icon || 'star',
      category: a.category || 'sales',
      tier: a.tier || 'bronze',
      requirement: Number(a.requirement || 1),
      progress: Number(a.progress || 0),
      unlocked: Boolean(a.unlocked),
      unlockedAt: a.unlockedAt ? parseGoalDate(a.unlockedAt) : undefined,
      points: Number(a.points || 0),
    }));
    this.achievements.set(mapped);
  }

  private async fetchUserGoals(): Promise<void> {
    const goalsData = await firstValueFrom(this.api.get<any[]>('gamification/me/goals'));
    const mapped: Goal[] = (goalsData || []).map((g) => ({
      ...g,
      target: Number(g.target || 0),
      current: Number(g.current || 0),
      startDate: parseGoalDate(g.startDate),
      endDate: parseGoalDate(g.endDate),
    }));
    this.goals.set(mapped);
  }

  async fetchLeaderboard(): Promise<void> {
    const data = await firstValueFrom(this.api.get<any[]>('gamification/leaderboard'));
    const mapped: LeaderboardEntry[] = (data || []).map((d, index) => ({
      userId: d.userId,
      userName: d.userName || 'Usuario',
      totalSales: Number(d.totalSales || 0),
      totalRevenue: Number(d.totalRevenue || 0),
      achievementsCount: Number(d.achievementsCount || 0),
      points: Number(d.totalPoints || 0),
      rank: index + 1,
      streak: Number(d.currentStreak || 0),
      badge: this.getBadgeForRank(index, Number(d.currentStreak || 0)),
    }));
    this.leaderboard.set(mapped);
  }

  updateLeaderboard(): void {
    void this.fetchLeaderboard().catch((err) => console.error('Error cargando leaderboard', err));
  }

  private getBadgeForRank(
    index: number,
    streak: number
  ): 'champion' | 'top_seller' | 'consistent' | 'rising_star' {
    if (index === 0) return 'champion';
    if (index === 1) return 'top_seller';
    if (streak >= 7) return 'consistent';
    return 'rising_star';
  }

  // ============================================
  // ADMINISTRACIÓN DE METAS (ADMIN)
  // ============================================

  async assignAdminGoalAsync(payload: CreateAdminGoalPayload): Promise<Goal | null> {
    try {
      const created = await firstValueFrom(
        this.api.post<any>('gamification/admin/goals', {
          userId: payload.userId,
          title: payload.title.trim(),
          description: payload.description.trim(),
          metric: payload.metric,
          target: Math.max(1, Math.round(Number(payload.target))),
          type: payload.type || 'monthly',
          reward: payload.reward?.trim() || undefined,
        })
      );

      this.toastService.success('Meta asignada correctamente');
      await this.refreshSilent();
      return created
        ? {
            ...created,
            startDate: parseGoalDate(created.startDate),
            endDate: parseGoalDate(created.endDate),
          }
        : null;
    } catch (err) {
      this.errorHandler.handleError(err as Error, 'asignar meta');
      return null;
    }
  }

  assignAdminGoal(goalData: CreateAdminGoalPayload) {
    return this.api.post<Goal>('gamification/admin/goals', goalData).pipe(
      map((res) => {
        this.toastService.success('Meta asignada correctamente');
        void this.refreshSilent();
        return res;
      })
    );
  }

  async deleteGoalAsync(goalId: string): Promise<boolean> {
    try {
      await firstValueFrom(this.api.delete<void>(`gamification/admin/goals/${goalId}`));
      this.goals.update((list) => list.filter((g) => g.id !== goalId));
      this.toastService.success('Meta eliminada correctamente');
      return true;
    } catch (err) {
      this.errorHandler.handleError(err as Error, 'eliminar meta');
      return false;
    }
  }
}
