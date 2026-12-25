import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { toLocalDateString } from '../../../core/utils/date.utils';
import { Period, PeriodSelectorComponent } from './period-selector.component';

describe('PeriodSelectorComponent (M3 Expressive + Local Timezone)', () => {
  it('initializes custom range dates with local timezone YYYY-MM-DD (no UTC shift)', () => {
    TestBed.configureTestingModule({
      imports: [PeriodSelectorComponent],
    });
    const fixture = TestBed.createComponent(PeriodSelectorComponent);
    const component = fixture.componentInstance;
    const expectedLocalToday = toLocalDateString(new Date());

    expect(component.today).toBe(expectedLocalToday);
    expect(component.customStartDate()).toBe(expectedLocalToday);
    expect(component.customEndDate()).toBe(expectedLocalToday);
  });

  it('clamps end date >= start date and emits custom period only once on Apply', () => {
    TestBed.configureTestingModule({
      imports: [PeriodSelectorComponent],
    });
    const fixture = TestBed.createComponent(PeriodSelectorComponent);
    const component = fixture.componentInstance;

    const emitted: Period[] = [];
    component.periodChange.subscribe((p) => emitted.push(p));

    component.onCustomDateChange(
      { target: { value: '2026-12-20' } } as unknown as Event,
      'start'
    );
    component.onCustomDateChange(
      { target: { value: '2026-12-10' } } as unknown as Event,
      'end'
    );

    // End date must clamp to start date (never < start) and not emit before Apply
    expect(component.customEndDate()).toBe('2026-12-20');
    expect(emitted.length).toBe(0);

    component.onCustomDateChange(
      { target: { value: '2026-12-24' } } as unknown as Event,
      'end'
    );
    component.applyCustomRange();

    expect(emitted.length).toBe(1);
    expect(emitted[0].option).toBe('custom');
    expect(toLocalDateString(emitted[0].startDate)).toBe('2026-12-20');
    expect(toLocalDateString(emitted[0].endDate)).toBe('2026-12-24');
  });

  it('applies custom date range from M3DateRangeDialogComponent cleanly', () => {
    TestBed.configureTestingModule({
      imports: [PeriodSelectorComponent],
    });
    const fixture = TestBed.createComponent(PeriodSelectorComponent);
    const component = fixture.componentInstance;

    const emitted: Period[] = [];
    component.periodChange.subscribe((p) => emitted.push(p));

    component.onDateRangeApplied({ start: '2026-12-01', end: '2026-12-25' });

    expect(component.selectedPeriod()).toBe('custom');
    expect(component.showCustomPicker()).toBe(false);
    expect(emitted).toHaveLength(1);
    expect(toLocalDateString(emitted[0].startDate)).toBe('2026-12-01');
    expect(toLocalDateString(emitted[0].endDate)).toBe('2026-12-25');
  });
});
