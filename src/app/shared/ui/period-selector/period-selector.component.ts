import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { toLocalDateString } from '../../../core/utils/date.utils';
import { StageOverlayService } from '../../../core/dialog/stage-overlay.service';
import {
  M3ButtonGroupComponent,
  M3ButtonGroupOption,
} from '../../components/button/button-group.component';
import {
  DateRangeSelection,
  M3DateRangeDialogComponent,
} from '../m3-date-range-dialog/m3-date-range-dialog.component';

export type PeriodOption = 'today' | 'week' | 'month' | 'custom';

export interface Period {
  option: PeriodOption;
  label: string;
  startDate: Date;
  endDate: Date;
}

@Component({
  selector: 'app-period-selector',
  standalone: true,
  imports: [M3ButtonGroupComponent, M3DateRangeDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="relative inline-flex items-center gap-1.5 max-w-full">
      <m3-button-group
        variant="connected"
        size="sm"
        ariaLabel="Período de análisis"
        [options]="groupOptions"
        [value]="[selectedPeriod()]"
        (selectionChange)="onGroupSelection($event)"
      />

      <button
        type="button"
        (click)="toggleCustomDate()"
        [attr.aria-expanded]="showCustomPicker()"
        aria-label="Seleccionar rango de fechas personalizado"
        [title]="selectedPeriod() === 'custom' ? customRangePreview() : 'Rango personalizado'"
        [style.view-transition-name]="activeVt() === 'period-range-transform' && !showCustomPicker() ? 'period-range-transform' : null"
        [class.invisible]="showCustomPicker()"
        class="h-8 w-8 sm:h-9 sm:w-9 shrink-0 rounded-full grid place-items-center border state-layer focus-ring-m3 cursor-pointer m3-transition-fast"
        [class]="selectedPeriod() === 'custom' || showCustomPicker()
          ? 'bg-sec-box text-on-sec-box border-primary/40'
          : 'bg-surface-low text-muted hover:text-main hover:bg-surface-high border-outline-sub/70'"
      >
        <span class="material-symbols-rounded text-[18px]" aria-hidden="true">calendar_month</span>
      </button>

      <app-m3-date-range-dialog
        [isOpen]="showCustomPicker()"
        [startDate]="customStartDate()"
        [endDate]="customEndDate()"
        [viewTransitionName]="activeVt() === 'period-range-transform' && showCustomPicker() ? 'period-range-transform' : null"
        (applied)="onDateRangeApplied($event)"
        (closed)="closeCustomDate()"
      />
    </div>
  `,
  styles: [
    `
      :host {
        display: inline-block;
      }
    `,
  ],
})
export class PeriodSelectorComponent {
  private readonly appRef = inject(ApplicationRef);
  private readonly stageOverlay = inject(StageOverlayService);

  readonly selectedPeriod = signal<PeriodOption>('week');
  readonly periodChange = output<Period>();
  readonly showCustomPicker = signal(false);
  readonly activeVt = signal<string | null>(null);

  // Local timezone YYYY-MM-DD (avoids UTC next-day drift after 19:00 PET)
  readonly today = toLocalDateString(new Date());
  readonly customStartDate = signal<string>(this.today);
  readonly customEndDate = signal<string>(this.today);

  readonly groupOptions: M3ButtonGroupOption[] = [
    { id: 'today', label: 'Hoy' },
    { id: 'week', label: 'Semana' },
    { id: 'month', label: 'Mes' },
  ];

  readonly customRangePreview = computed(() => {
    const start = this.customStartDate();
    const end = this.customEndDate();
    return start === end ? start : `${start} → ${end}`;
  });

  onGroupSelection(ids: string[]): void {
    const option = ids[0] as PeriodOption | undefined;
    if (option === 'today' || option === 'week' || option === 'month') {
      this.selectPeriod(option);
    }
  }

  selectPeriod(option: PeriodOption): void {
    this.selectedPeriod.set(option);
    this.showCustomPicker.set(false);
    if (option !== 'custom') {
      this.periodChange.emit(this.calculatePeriod(option));
    }
  }

  toggleCustomDate(): void {
    if (this.showCustomPicker()) {
      this.closeCustomDate();
    } else {
      this.runContainerTransform(() => this.showCustomPicker.set(true), false);
    }
  }

  closeCustomDate(): void {
    if (!this.showCustomPicker()) return;
    this.runContainerTransform(() => this.showCustomPicker.set(false), true);
  }

  onDateRangeApplied(range: DateRangeSelection): void {
    const start = range.start;
    const end = range.end < start ? start : range.end;
    this.customStartDate.set(start);
    this.customEndDate.set(end);
    this.selectedPeriod.set('custom');
    this.runContainerTransform(() => this.showCustomPicker.set(false), true);
    this.emitCustomRange(start, end);
  }

  onCustomDateChange(event: Event, type: 'start' | 'end'): void {
    const value = (event.target as HTMLInputElement).value;
    if (!value) return;

    if (type === 'start') {
      this.customStartDate.set(value);
      if (value > this.customEndDate()) {
        this.customEndDate.set(value);
      }
    } else {
      const clamped = value < this.customStartDate() ? this.customStartDate() : value;
      this.customEndDate.set(clamped);
    }
  }

  applyCustomRange(): void {
    this.selectedPeriod.set('custom');
    this.showCustomPicker.set(false);
    this.emitCustomRange(this.customStartDate(), this.customEndDate());
  }

  private emitCustomRange(startIso: string, endIso: string): void {
    const start = new Date(`${startIso}T00:00:00`);
    const end = new Date(`${endIso}T23:59:59`);
    this.periodChange.emit({
      option: 'custom',
      label: startIso === endIso ? startIso : `${startIso} → ${endIso}`,
      startDate: start,
      endDate: end,
    });
  }

  private runContainerTransform(mutate: () => void, isClosing: boolean): void {
    this.activeVt.set('period-range-transform');
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      mutate,
      () => {
        this.activeVt.set(null);
      },
      { isExiting: isClosing }
    );
  }

  private calculatePeriod(option: Exclude<PeriodOption, 'custom'>): Period {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const day = now.getDate();

    switch (option) {
      case 'today':
        return {
          option,
          label: 'Hoy',
          startDate: new Date(year, month, day, 0, 0, 0, 0),
          endDate: new Date(year, month, day, 23, 59, 59, 999),
        };

      case 'week': {
        const dayOfWeek = now.getDay();
        const daysToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
        return {
          option,
          label: 'Esta semana',
          startDate: new Date(year, month, day - daysToMonday, 0, 0, 0, 0),
          endDate: new Date(year, month, day, 23, 59, 59, 999),
        };
      }

      case 'month':
        return {
          option,
          label: 'Este mes',
          startDate: new Date(year, month, 1, 0, 0, 0, 0),
          endDate: new Date(year, month, day, 23, 59, 59, 999),
        };
    }
  }
}
