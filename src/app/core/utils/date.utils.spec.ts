import { getPeriodDateRange, toLocalDateString, toLocalISOString } from './date.utils';

describe('date.utils', () => {
  it('formats local YYYY-MM-DD and ISO string without UTC shift', () => {
    // 02:15 AM local time would shift to previous day under UTC-5 if toISOString() were used
    const earlyMorning = new Date(2026, 4, 15, 2, 15, 9);
    expect(toLocalDateString(earlyMorning)).toBe('2026-05-15');
    expect(toLocalISOString(earlyMorning)).toBe('2026-05-15T02:15:09');
  });

  it('computes today range from 00:00:00 to 23:59:59 local', () => {
    const ref = new Date(2026, 4, 15, 14, 30, 0);
    expect(getPeriodDateRange('today', ref)).toEqual({
      desde: '2026-05-15T00:00:00',
      hasta: '2026-05-15T23:59:59',
    });
  });

  it('computes ISO week starting on Monday even when reference is Sunday', () => {
    // 2026-05-17 is Sunday; Monday of that week is 2026-05-11
    const sunday = new Date(2026, 4, 17, 10, 0, 0);
    expect(getPeriodDateRange('week', sunday)).toEqual({
      desde: '2026-05-11T00:00:00',
      hasta: '2026-05-17T23:59:59',
    });
  });

  it('computes full month bounds and empty bounds for all', () => {
    const ref = new Date(2026, 1, 10, 9, 0, 0); // February 2026 (28 days)
    expect(getPeriodDateRange('month', ref)).toEqual({
      desde: '2026-02-01T00:00:00',
      hasta: '2026-02-28T23:59:59',
    });
    expect(getPeriodDateRange('all', ref)).toEqual({});
  });
});
