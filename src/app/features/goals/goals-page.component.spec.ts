import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GoalsPageComponent } from './goals-page.component';
import { GamificationService } from '../../core/services/gamification.service';
import { BackendAuthService } from '../../core/services/backend-auth.service';
import { Achievement, Goal, LeaderboardEntry, UserStats } from '../../core/models';

describe('GoalsPageComponent', () => {
  let fixture: ComponentFixture<GoalsPageComponent>;
  let component: GoalsPageComponent;

  const sampleGoals: Goal[] = [
    {
      id: 'g-1',
      title: 'Meta Mensual',
      description: 'S/ 4,000 en ventas',
      type: 'monthly',
      metric: 'revenue',
      target: 4000,
      current: 3600,
      startDate: new Date(2026, 11, 1),
      endDate: new Date(2026, 11, 31),
      status: 'active',
      reward: 'Bono S/ 150',
    },
    {
      id: 'g-2',
      title: 'Meta Semanal',
      description: '10 ventas cerradas',
      type: 'weekly',
      metric: 'sales_count',
      target: 10,
      current: 10,
      startDate: new Date(2026, 11, 18),
      endDate: new Date(2026, 11, 25),
      status: 'completed',
    },
  ];

  const sampleAchievements: Achievement[] = [
    {
      id: 'ach-1',
      title: 'Primera Venta',
      description: 'Cierra tu primera venta',
      icon: 'star',
      category: 'sales',
      tier: 'bronze',
      requirement: 1,
      progress: 1,
      unlocked: true,
      points: 50,
    },
  ];

  const sampleLeaderboard: LeaderboardEntry[] = [
    {
      userId: 'u-1',
      userName: 'Emerson Admin',
      totalSales: 15,
      totalRevenue: 3636,
      achievementsCount: 3,
      points: 650,
      rank: 1,
      streak: 3,
    },
  ];

  let gamificationMock: {
    allGoals: ReturnType<typeof signal<Goal[]>>;
    activeGoals: ReturnType<typeof signal<Goal[]>>;
    completedGoals: ReturnType<typeof signal<Goal[]>>;
    allAchievements: ReturnType<typeof signal<Achievement[]>>;
    unlockedAchievements: ReturnType<typeof signal<Achievement[]>>;
    lockedAchievements: ReturnType<typeof signal<Achievement[]>>;
    allLeaderboard: ReturnType<typeof signal<LeaderboardEntry[]>>;
    stats: ReturnType<typeof signal<UserStats>>;
    isLoading: ReturnType<typeof signal<boolean>>;
    isRefreshing: ReturnType<typeof signal<boolean>>;
    error: ReturnType<typeof signal<string | null>>;
    loadData: ReturnType<typeof vi.fn>;
    refresh: ReturnType<typeof vi.fn>;
    assignAdminGoalAsync: ReturnType<typeof vi.fn>;
    deleteGoalAsync: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    gamificationMock = {
      allGoals: signal(sampleGoals),
      activeGoals: signal([sampleGoals[0]]),
      completedGoals: signal([sampleGoals[1]]),
      allAchievements: signal(sampleAchievements),
      unlockedAchievements: signal(sampleAchievements),
      lockedAchievements: signal([]),
      allLeaderboard: signal(sampleLeaderboard),
      stats: signal<UserStats>({
        userId: 'u-1',
        totalPoints: 650,
        level: 2,
        achievementsUnlocked: ['ach-1'],
        currentStreak: 3,
        longestStreak: 5,
        totalSalesCompleted: 15,
        totalRevenueGenerated: 3636,
        joinedAt: new Date(2026, 0, 1),
      }),
      isLoading: signal(false),
      isRefreshing: signal(false),
      error: signal<string | null>(null),
      loadData: vi.fn().mockResolvedValue(undefined),
      refresh: vi.fn().mockResolvedValue(undefined),
      assignAdminGoalAsync: vi.fn().mockResolvedValue(sampleGoals[0]),
      deleteGoalAsync: vi.fn().mockResolvedValue(true),
    };

    const authMock = {
      currentUser: signal({ id: 'u-1', nombre: 'Emerson Admin', email: 'e@d.pe', rol: 'ADMIN' }),
    };

    await TestBed.configureTestingModule({
      imports: [GoalsPageComponent],
      providers: [
        { provide: GamificationService, useValue: gamificationMock },
        { provide: BackendAuthService, useValue: authMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(GoalsPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('loads gamification data on init and computes level progress cleanly', () => {
    expect(gamificationMock.loadData).toHaveBeenCalled();
    expect(component.levelMetrics().level).toBe(2);
    expect(component.levelMetrics().progressPercent).toBe(30);
    expect(component.levelMetrics().pointsToNextLevel).toBe(350);
  });

  it('computes 7-day streak strip, filters goals, and exposes leaderboard + coaching copy', () => {
    expect(component.streakDays()).toHaveLength(7);
    expect(component.streakDays().filter((d) => d.lit)).toHaveLength(3);
    expect(component.remainingAmountLabel(sampleGoals[0])).toBe('Faltan S/ 400');

    expect(component.filteredGoals()).toHaveLength(1);
    component.setGoalFilter('completed');
    expect(component.filteredGoals()[0].id).toBe('g-2');

    expect(component.leaderboard()[0].isCurrentUser).toBe(true);
  });

  it('validates admin goal form and submits payload with period and reward', async () => {
    component.openGoalModal();
    expect(component.formOpen()).toBe(true);

    // Empty title triggers visible validation message without calling service
    await component.saveGoal();
    expect(component.formError()).toContain('título');
    expect(gamificationMock.assignAdminGoalAsync).not.toHaveBeenCalled();

    component.formTitle.set('Sprint Acobamba');
    component.formMetric.set('revenue');
    component.formType.set('weekly');
    component.formTarget.set('2000');
    component.formReward.set('Bono S/ 100');

    await component.saveGoal();
    expect(gamificationMock.assignAdminGoalAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u-1',
        title: 'Sprint Acobamba',
        metric: 'revenue',
        type: 'weekly',
        target: 2000,
        reward: 'Bono S/ 100',
      })
    );
  });

  it('confirms admin goal deletion through backend deleteGoalAsync', async () => {
    component.requestDeleteGoal(sampleGoals[0]);
    expect(component.goalToDelete()?.id).toBe('g-1');

    await component.confirmDeleteGoal();
    expect(gamificationMock.deleteGoalAsync).toHaveBeenCalledWith('g-1');
    expect(component.goalToDelete()).toBeNull();
  });
});
