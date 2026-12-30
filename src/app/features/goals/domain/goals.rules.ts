import { Achievement, Goal, LeaderboardEntry } from '../../../core/models';

export type GoalStatusFilter = 'active' | 'completed' | 'all';
export type AchievementStatusFilter = 'all' | 'unlocked' | 'locked';

export interface LevelMetrics {
  readonly level: number;
  readonly totalPoints: number;
  readonly levelStartPoints: number;
  readonly levelEndPoints: number;
  readonly progressPercent: number;
  readonly pointsToNextLevel: number;
}

export interface EnrichedLeaderboardEntry extends LeaderboardEntry {
  readonly initials: string;
  readonly pointsSharePercent: number;
  readonly isCurrentUser: boolean;
}

export interface StreakDayPill {
  readonly key: string;
  readonly label: string;
  readonly lit: boolean;
  readonly isToday: boolean;
}

const POINTS_PER_LEVEL = 500;

export function parseGoalDate(raw: unknown): Date {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw;
  if (Array.isArray(raw) && raw.length >= 3) {
    const [y, m, d, h = 0, min = 0, s = 0] = raw.map(Number);
    const dt = new Date(y, m - 1, d, h, min, s);
    if (!Number.isNaN(dt.getTime())) return dt;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const dt = new Date(raw);
    if (!Number.isNaN(dt.getTime())) return dt;
  }
  return new Date();
}

export function computeLevelMetrics(totalPoints: number, backendLevel?: number): LevelMetrics {
  const safePoints = Math.max(0, Math.floor(Number(totalPoints) || 0));
  const computedLevel = Math.floor(safePoints / POINTS_PER_LEVEL) + 1;
  const level = Math.max(1, backendLevel && backendLevel >= computedLevel ? backendLevel : computedLevel);
  const levelStartPoints = (level - 1) * POINTS_PER_LEVEL;
  const levelEndPoints = level * POINTS_PER_LEVEL;
  const pointsIntoLevel = Math.max(0, safePoints - levelStartPoints);
  const progressPercent = Math.min(100, Math.round((pointsIntoLevel / POINTS_PER_LEVEL) * 100));
  const pointsToNextLevel = Math.max(0, levelEndPoints - safePoints);

  return {
    level,
    totalPoints: safePoints,
    levelStartPoints,
    levelEndPoints,
    progressPercent,
    pointsToNextLevel,
  };
}

export function computeGoalProgress(current: number, target: number): number {
  if (!Number.isFinite(target) || target <= 0) return 0;
  const safeCurrent = Math.max(0, Number(current) || 0);
  return Math.min(100, Math.round((safeCurrent / target) * 100));
}

export function formatGoalMetricValue(value: number, metric: Goal['metric'] | string): string {
  const safe = Math.max(0, Number(value) || 0);
  const formatted = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 0 }).format(Math.round(safe));
  switch (metric) {
    case 'revenue':
    case 'avg_ticket':
      return `S/ ${formatted}`;
    case 'new_customers':
      return `${formatted} ${Math.round(safe) === 1 ? 'cliente' : 'clientes'}`;
    case 'sales_count':
    default:
      return `${formatted} ${Math.round(safe) === 1 ? 'venta' : 'ventas'}`;
  }
}

export function goalTypeLabel(type: string): string {
  switch ((type || '').toLowerCase()) {
    case 'daily':
      return 'Diaria';
    case 'weekly':
      return 'Semanal';
    case 'monthly':
      return 'Mensual';
    case 'custom':
      return 'Especial';
    default:
      return type || 'Mensual';
  }
}

export function tierLabel(tier: string): string {
  switch ((tier || '').toLowerCase()) {
    case 'bronze':
      return 'Bronce';
    case 'silver':
      return 'Plata';
    case 'gold':
      return 'Oro';
    case 'platinum':
      return 'Platino';
    default:
      return 'Logro';
  }
}

export function formatGoalRemainingDays(
  endDate: Date,
  status: Goal['status'],
  now: Date = new Date()
): string {
  if (status === 'completed') return 'Meta cumplida';
  if (status === 'cancelled') return 'Cancelada';
  if (status === 'failed') return 'Período cerrado';

  const endDay = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((endDay.getTime() - today.getTime()) / 86_400_000);

  if (diffDays < 0) return 'Vencida';
  if (diffDays === 0) return 'Vence hoy';
  if (diffDays === 1) return 'Queda 1 día';
  return `Quedan ${diffDays} días`;
}

export function filterGoalsByStatus(goals: readonly Goal[], filter: GoalStatusFilter): Goal[] {
  const statusWeight: Record<string, number> = {
    active: 0,
    completed: 1,
    failed: 2,
    cancelled: 3,
  };

  const filtered = goals.filter((goal) => {
    if (filter === 'active') return goal.status === 'active';
    if (filter === 'completed') return goal.status === 'completed';
    return true;
  });

  return [...filtered].sort((a, b) => {
    const wa = statusWeight[a.status] ?? 4;
    const wb = statusWeight[b.status] ?? 4;
    if (wa !== wb) return wa - wb;
    return computeGoalProgress(b.current, b.target) - computeGoalProgress(a.current, a.target);
  });
}

export function filterAchievements(
  achievements: readonly Achievement[],
  filter: AchievementStatusFilter
): Achievement[] {
  const filtered = achievements.filter((a) => {
    if (filter === 'unlocked') return a.unlocked;
    if (filter === 'locked') return !a.unlocked;
    return true;
  });

  return [...filtered].sort((a, b) => {
    if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
    if (a.unlocked) return (b.points || 0) - (a.points || 0);
    return computeGoalProgress(b.progress, b.requirement) - computeGoalProgress(a.progress, a.requirement);
  });
}

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'DR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function enrichLeaderboard(
  entries: readonly LeaderboardEntry[],
  currentUserId?: string
): EnrichedLeaderboardEntry[] {
  const totalPoints = entries.reduce((sum, e) => sum + Math.max(0, e.points || 0), 0);

  return entries.map((entry) => ({
    ...entry,
    initials: getInitials(entry.userName),
    pointsSharePercent: totalPoints > 0 ? Math.round(((entry.points || 0) / totalPoints) * 100) : 0,
    isCurrentUser: Boolean(currentUserId && entry.userId === currentUserId),
  }));
}

const SHORT_WEEKDAYS = ['D', 'L', 'M', 'M', 'J', 'V', 'S'] as const;

/**
 * Builds a 7-day rolling streak strip ending on today, lighting up the last N consecutive active days.
 */
export function buildStreakCalendar(
  currentStreak: number,
  now: Date = new Date()
): StreakDayPill[] {
  const litDays = Math.max(0, Math.min(7, Math.floor(Number(currentStreak) || 0)));
  const result: StreakDayPill[] = [];

  for (let offset = 6; offset >= 0; offset--) {
    const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    result.push({
      key: `${dt.getFullYear()}-${dt.getMonth()}-${dt.getDate()}`,
      label: SHORT_WEEKDAYS[dt.getDay()],
      lit: offset < litDays,
      isToday: offset === 0,
    });
  }
  return result;
}

/**
 * Computes actionable coaching copy for how much remains to complete a goal.
 */
export function formatGoalRemainingAmount(
  current: number,
  target: number,
  metric: Goal['metric'] | string
): string {
  const remaining = Math.max(0, Math.ceil((Number(target) || 0) - (Number(current) || 0)));
  if (remaining <= 0) return 'Objetivo alcanzado';
  const verb = remaining === 1 && metric !== 'revenue' && metric !== 'avg_ticket' ? 'Falta' : 'Faltan';
  return `${verb} ${formatGoalMetricValue(remaining, metric)}`;
}

/**
 * Picks the locked achievement closest to 100% completion to spotlight in the Trophy Case.
 */
export function findNextAchievementSpotlight(
  achievements: readonly Achievement[]
): Achievement | null {
  const locked = achievements.filter((a) => !a.unlocked);
  if (!locked.length) return null;

  return [...locked].sort((a, b) => {
    const pctDiff =
      computeGoalProgress(b.progress, b.requirement) -
      computeGoalProgress(a.progress, a.requirement);
    if (pctDiff !== 0) return pctDiff;
    return (b.points || 0) - (a.points || 0);
  })[0];
}
