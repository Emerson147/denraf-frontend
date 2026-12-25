import { describe, it, expect } from 'vitest';
import { Achievement, Goal, LeaderboardEntry } from '../../../core/models';
import {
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
  parseGoalDate,
} from './goals.rules';

describe('goals.rules', () => {
  it('computes level metrics matching backend 500-point steps and guards zero/negative values', () => {
    const lvl1 = computeLevelMetrics(250, 1);
    expect(lvl1.level).toBe(1);
    expect(lvl1.progressPercent).toBe(50);
    expect(lvl1.pointsToNextLevel).toBe(250);

    const lvl3 = computeLevelMetrics(1100);
    expect(lvl3.level).toBe(3);
    expect(lvl3.progressPercent).toBe(20);
    expect(lvl3.pointsToNextLevel).toBe(400);

    expect(computeGoalProgress(5, 0)).toBe(0);
    expect(computeGoalProgress(15, 10)).toBe(100);
  });

  it('formats currency and count goal metrics cleanly in Spanish', () => {
    expect(formatGoalMetricValue(4000, 'revenue')).toBe('S/ 4,000');
    expect(formatGoalMetricValue(1, 'sales_count')).toBe('1 venta');
    expect(formatGoalMetricValue(10, 'sales_count')).toBe('10 ventas');
    expect(formatGoalMetricValue(3, 'new_customers')).toBe('3 clientes');
  });

  it('parses Spring Boot LocalDateTime arrays and computes remaining calendar days', () => {
    const parsed = parseGoalDate([2026, 12, 31, 23, 59, 59]);
    expect(parsed.getFullYear()).toBe(2026);
    expect(parsed.getMonth()).toBe(11);
    expect(parsed.getDate()).toBe(31);

    const now = new Date(2026, 11, 25, 10, 0);
    expect(formatGoalRemainingDays(new Date(2026, 11, 25, 23, 59), 'active', now)).toBe('Vence hoy');
    expect(formatGoalRemainingDays(new Date(2026, 11, 26, 23, 59), 'active', now)).toBe('Queda 1 día');
    expect(formatGoalRemainingDays(new Date(2026, 11, 30, 23, 59), 'active', now)).toBe('Quedan 5 días');
    expect(formatGoalRemainingDays(new Date(2026, 11, 20, 23, 59), 'completed', now)).toBe('Meta cumplida');
  });

  it('filters and prioritizes active/completed goals and unlocked/in-progress achievements', () => {
    const goals: Goal[] = [
      { id: 'g1', title: 'Baja', description: '', type: 'weekly', metric: 'sales_count', target: 10, current: 2, startDate: new Date(), endDate: new Date(), status: 'active' },
      { id: 'g2', title: 'Casi', description: '', type: 'weekly', metric: 'sales_count', target: 10, current: 9, startDate: new Date(), endDate: new Date(), status: 'active' },
      { id: 'g3', title: 'Hecha', description: '', type: 'monthly', metric: 'revenue', target: 1000, current: 1000, startDate: new Date(), endDate: new Date(), status: 'completed' },
    ];

    const active = filterGoalsByStatus(goals, 'active');
    expect(active.map((g) => g.id)).toEqual(['g2', 'g1']);
    expect(filterGoalsByStatus(goals, 'completed').map((g) => g.id)).toEqual(['g3']);

    const achievements: Achievement[] = [
      { id: 'a1', title: 'L1', description: '', icon: 'star', category: 'sales', tier: 'bronze', requirement: 10, progress: 8, unlocked: false, points: 50 },
      { id: 'a2', title: 'U1', description: '', icon: 'star', category: 'sales', tier: 'gold', requirement: 1, progress: 1, unlocked: true, points: 200 },
    ];
    expect(filterAchievements(achievements, 'all')[0].id).toBe('a2');
    expect(filterAchievements(achievements, 'locked').map((a) => a.id)).toEqual(['a1']);
  });

  it('enriches leaderboard with initials, current user flag, and safe zero-total shares', () => {
    const entries: LeaderboardEntry[] = [
      { userId: 'u1', userName: 'Emerson Admin', totalSales: 10, totalRevenue: 3000, achievementsCount: 3, points: 300, rank: 1, streak: 4 },
      { userId: 'u2', userName: 'Maria', totalSales: 2, totalRevenue: 400, achievementsCount: 1, points: 100, rank: 2, streak: 0 },
    ];

    const enriched = enrichLeaderboard(entries, 'u1');
    expect(enriched[0].initials).toBe('EA');
    expect(enriched[0].pointsSharePercent).toBe(75);
    expect(enriched[0].isCurrentUser).toBe(true);
    expect(enriched[1].isCurrentUser).toBe(false);
  });

  it('builds 7-day rolling streak calendar, coaching copy, and closest locked trophy spotlight', () => {
    const days = buildStreakCalendar(3, new Date(2026, 11, 25));
    expect(days).toHaveLength(7);
    expect(days.filter((d) => d.lit)).toHaveLength(3);
    expect(days[6].isToday).toBe(true);
    expect(days[6].lit).toBe(true);

    expect(formatGoalRemainingAmount(3636, 4000, 'revenue')).toBe('Faltan S/ 364');
    expect(formatGoalRemainingAmount(10, 10, 'sales_count')).toBe('Objetivo alcanzado');

    const spotlight = findNextAchievementSpotlight([
      { id: 'a1', title: 'Low', description: '', icon: 'star', category: 'sales', tier: 'bronze', requirement: 100, progress: 10, unlocked: false, points: 50 },
      { id: 'a2', title: 'Closest', description: '', icon: 'star', category: 'revenue', tier: 'gold', requirement: 4000, progress: 3636, unlocked: false, points: 300 },
      { id: 'a3', title: 'Done', description: '', icon: 'star', category: 'sales', tier: 'silver', requirement: 1, progress: 1, unlocked: true, points: 100 },
    ]);
    expect(spotlight?.id).toBe('a2');
  });
});
