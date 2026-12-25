import { ChangeDetectionStrategy, Component, computed, output, signal } from '@angular/core';
import { toLocalDateString } from '../../../core/utils/date.utils';
import {
  M3ButtonGroupComponent,
  M3ButtonGroupOption,
} from '../../components/button/button-group.component';
import { M3ButtonComponent } from '../../components/button/button.component';
import { ClickOutsideDirective } from '../../directives/click-outside/click-outside.component';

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
  imports: [M3ButtonGroupComponent, M3ButtonComponent, ClickOutsideDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="relative inline-flex items-center gap-1.5 max-w-full"
      appClickOutside
      (clickedOutside)="showCustomPicker.set(false)"
    >
      <m3-button-group
        variant="connected"
        size="sm"
        ariaLabel="Período del dashboard"
        [options]="groupOptions"
        [value]="[selectedPeriod()]"
        (selectionChange)="onGroupSelection($event)"
      />

      <button
        type="button"
        (click)="toggleCustomDate()"
        [attr.aria-expanded]="showCustomPicker()"
        aria-label="Seleccionar rango de fechas personalizado"
        title="Rango personalizado"
        class="h-8 w-8 sm:h-9 sm:w-9 shrink-0 rounded-full grid place-items-center border state-layer focus-ring-m3 cursor-pointer m3-transition-fast"
        [class]="selectedPeriod() === 'custom' || showCustomPicker()
          ? 'bg-sec-box text-on-sec-box border-primary/40'
          : 'bg-surface-low text-muted hover:text-main hover:bg-surface-high border-outline-sub/70'"
      >
        <span class="material-symbols-rounded text-[18px]" aria-hidden="true">calendar_month</span>
      </button>

      @if (showCustomPicker()) {
        <div
          class="absolute top-full right-0 mt-2 w-[min(320px,calc(100vw-2rem))] p-4 rounded-m3-xl bg-surface-lowest/95 dark:bg-surface-box/95 backdrop-blur-md border border-outline-sub/70 shadow-m3-level3 z-50 space-y-3 m3-anim-item-in"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-semibold text-main">Rango personalizado</span>
            <span class="text-[11px] text-muted font-mono">{{ customRangePreview() }}</span>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label class="flex flex-col gap-1">
              <span class="text-[10px] font-bold text-muted uppercase tracking-wider px-0.5">
                Inicio
              </span>
              <input
                type="date"
                [value]="customStartDate()"
                [max]="today"
                (change)="onCustomDateChange($event, 'start')"
                class="px-3 py-2 rounded-m3-md bg-surface-low border border-outline-sub/80 text-xs text-main outline-none focus:border-primary cursor-pointer"
              />
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-[10px] font-bold text-muted uppercase tracking-wider px-0.5">
                Fin
              </span>
              <input
                type="date"
                [value]="customEndDate()"
                [min]="customStartDate()"
                [max]="today"
                (change)="onCustomDateChange($event, 'end')"
                class="px-3 py-2 rounded-m3-md bg-surface-low border border-outline-sub/80 text-xs text-main outline-none focus:border-primary cursor-pointer"
              />
            </label>
          </div>

          <div class="flex items-center justify-end gap-2 pt-1 border-t border-outline-sub/50">
            <m3-button variant="text" size="xs" (action)="showCustomPicker.set(false)">
              Cancelar
            </m3-button>
            <m3-button variant="filled" size="xs" icon="check" (action)="applyCustomRange()">
              Aplicar
            </m3-button>
          </div>
        </div>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: inline-block;
      }
      input[type='date']::-webkit-calendar-picker-indicator {
        cursor: pointer;
        opacity: 0.65;
      }
      input[type='date']::-webkit-calendar-picker-indicator:hover {
        opacity: 1;
      }
    `,
  ],
})
export class PeriodSelectorComponent {
  readonly selectedPeriod = signal<PeriodOption>('week');
  readonly periodChange = output<Period>();
  readonly showCustomPicker = signal(false);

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
    this.showCustomPicker.update((open) => !open);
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
    const start = new Date(`${this.customStartDate()}T00:00:00`);
    const end = new Date(`${this.customEndDate()}T23:59:59`);
    this.periodChange.emit({
      option: 'custom',
      label: this.customRangePreview(),
      startDate: start,
      endDate: end,
    });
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
