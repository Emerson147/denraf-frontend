import {
  Component,
  ChangeDetectionStrategy,
  ElementRef,
  computed,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { toLocalDateString } from '../../../core/utils/date.utils';
import { M3DialogComponent } from '../../components/dialog/dialog.component';
import { M3ButtonComponent } from '../../components/button/button.component';
import { M3ChipComponent } from '../../components/chip/chip.component';

export interface DateRangeSelection {
  readonly start: string;
  readonly end: string;
}

interface CalendarDayCell {
  readonly iso: string;
  readonly day: number;
  readonly inCurrentMonth: boolean;
  readonly isToday: boolean;
  readonly isFuture: boolean;
}

const WEEKDAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'] as const;
const MONTH_NAMES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
] as const;
const SHORT_MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
] as const;

function parseLocalIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map((n) => Number.parseInt(n, 10));
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

function formatShortSpanish(iso: string | null): string {
  if (!iso) return '—';
  const dt = parseLocalIso(iso);
  return `${String(dt.getDate()).padStart(2, '0')} ${SHORT_MONTHS[dt.getMonth()]} ${dt.getFullYear()}`;
}

/**
 * Reusable Material 3 Expressive Date Range Picker Dialog.
 * Zero external dependencies; renders a native OKLCH interactive calendar with
 * continuous tonal range bands, quick presets, and Container Transform support.
 */
@Component({
  selector: 'app-m3-date-range-dialog',
  standalone: true,
  imports: [CommonModule, M3DialogComponent, M3ButtonComponent, M3ChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host ::ng-deep dialog.m3-dialog.m3-date-range-dialog {
        width: min(392px, calc(100vw - 1.5rem));
        border: none;
      }

      :host ::ng-deep dialog.m3-dialog.m3-date-range-dialog .m3-dialog-inner {
        padding: 1.25rem;
        gap: 0.875rem;
      }
    `,
  ],
  template: `
    <m3-dialog
      variant="basic"
      size="sm"
      [open]="isOpen()"
      [managedClose]="true"
      [showCloseButton]="false"
      [viewTransitionName]="viewTransitionName()"
      customClass="m3-date-range-dialog"
      [headline]="''"
      (closeRequested)="closed.emit()"
    >
      <div class="space-y-4">
        <!-- M3 Expressive Date Range Header -->
        <div class="rounded-m3-xl bg-primary-box/55 px-4 py-3.5 flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="text-[10px] font-bold uppercase tracking-wider text-on-primary-box/75">
              Rango personalizado
            </p>
            <p class="text-base font-display font-bold text-on-primary-box mt-1 tabular-nums leading-tight">
              {{ headerRangeLabel() }}
            </p>
            <p class="text-[11px] text-on-primary-box/75 mt-0.5">
              {{ selectionHint() }}
            </p>
          </div>
          <m3-button
            [iconOnly]="true"
            variant="text"
            size="sm"
            icon="close"
            ariaLabel="Cerrar selector de fechas"
            (action)="closed.emit()"
          />
        </div>

        <!-- Quick Accounting Presets -->
        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <m3-chip type="assist" (action)="applyPreset(7)">Últimos 7 días</m3-chip>
          <m3-chip type="assist" (action)="applyPreset(30)">Últimos 30 días</m3-chip>
          <m3-chip type="assist" (action)="applyCurrentMonth()">Este mes</m3-chip>
          <m3-chip type="assist" (action)="applyPreviousMonth()">Mes anterior</m3-chip>
        </div>

        <!-- Interactive M3 Calendar Grid -->
        <div class="rounded-m3-xl bg-surface-lowest p-3.5 space-y-3">
          <!-- Month Navigation -->
          <div class="flex items-center justify-between gap-2">
            <m3-button
              [iconOnly]="true"
              variant="text"
              size="sm"
              icon="chevron_left"
              ariaLabel="Mes anterior"
              (action)="shiftMonth(-1)"
            />
            <span class="text-sm font-display font-bold text-main capitalize">
              {{ viewMonthLabel() }}
            </span>
            <m3-button
              [iconOnly]="true"
              variant="text"
              size="sm"
              icon="chevron_right"
              ariaLabel="Mes siguiente"
              (action)="shiftMonth(1)"
            />
          </div>

          <!-- Weekday Labels -->
          <div class="grid grid-cols-7 text-center">
            @for (day of weekdays; track $index) {
              <span class="text-[11px] font-bold text-muted py-1">{{ day }}</span>
            }
          </div>

          <!-- Days Matrix with Continuous Tonal Range Band & Full Keyboard Navigation -->
          <div
            #calendarGrid
            role="grid"
            aria-label="Calendario de selección de rango"
            class="grid grid-cols-7 gap-y-1"
            (keydown)="onGridKeydown($event)"
          >
            @for (cell of calendarCells(); track cell.iso) {
              @let isStart = draftStart() === cell.iso;
              @let isEnd = effectiveEnd() === cell.iso;
              @let inRange = isBetween(cell.iso);
              @let hasBand = (isStart && effectiveEnd() && effectiveEnd() !== draftStart()) || (isEnd && draftStart() && effectiveEnd() !== draftStart()) || inRange;
              <div
                role="gridcell"
                class="relative h-9 flex items-center justify-center"
                [class.bg-primary-box/65]="inRange"
              >
                @if (hasBand && isStart && !isEnd) {
                  <span class="absolute inset-y-0 right-0 w-1/2 bg-primary-box/65 pointer-events-none" aria-hidden="true"></span>
                }
                @if (hasBand && isEnd && !isStart) {
                  <span class="absolute inset-y-0 left-0 w-1/2 bg-primary-box/65 pointer-events-none" aria-hidden="true"></span>
                }

                <button
                  type="button"
                  [attr.data-iso]="cell.iso"
                  [attr.tabindex]="focusedIso() === cell.iso ? 0 : -1"
                  (focus)="focusedIso.set(cell.iso)"
                  (click)="selectDay(cell.iso)"
                  [attr.aria-label]="cell.iso"
                  [attr.aria-pressed]="isStart || isEnd"
                  class="relative z-10 h-9 w-9 rounded-full text-xs font-semibold tabular-nums grid place-items-center m3-transition-fast focus-ring-m3 cursor-pointer"
                  [class]="isStart || isEnd
                    ? 'bg-primary text-on-primary font-bold shadow-xs'
                    : (inRange
                        ? 'text-on-primary-box hover:bg-primary/15'
                        : (cell.inCurrentMonth
                            ? 'text-main hover:bg-surface-high'
                            : 'text-muted/45 hover:bg-surface-high/60'))"
                  [class.ring-1]="cell.isToday && !isStart && !isEnd"
                  [class.ring-primary]="cell.isToday && !isStart && !isEnd"
                >
                  {{ cell.day }}
                </button>
              </div>
            }
          </div>
        </div>
      </div>

      <div dialog-actions class="flex items-center justify-between gap-2 w-full">
        <m3-button variant="text" size="sm" icon="today" (action)="selectToday()">
          Hoy
        </m3-button>
        <div class="flex items-center gap-2">
          <m3-button variant="text" size="sm" (action)="closed.emit()">
            Cancelar
          </m3-button>
          <m3-button
            variant="filled"
            size="sm"
            icon="check"
            [disabled]="!draftStart()"
            (action)="confirm()"
          >
            Aplicar
          </m3-button>
        </div>
      </div>
    </m3-dialog>
  `,
})
export class M3DateRangeDialogComponent {
  readonly isOpen = input.required<boolean>();
  readonly startDate = input<string>(toLocalDateString(new Date()));
  readonly endDate = input<string>(toLocalDateString(new Date()));
  readonly viewTransitionName = input<string | null>(null);

  readonly applied = output<DateRangeSelection>();
  readonly closed = output<void>();

  readonly weekdays = WEEKDAYS;
  readonly draftStart = signal<string | null>(null);
  readonly draftEnd = signal<string | null>(null);
  readonly focusedIso = signal<string>(toLocalDateString(new Date()));
  readonly viewYear = signal<number>(new Date().getFullYear());
  readonly viewMonth = signal<number>(new Date().getMonth());
  private readonly calendarGrid = viewChild<ElementRef<HTMLElement>>('calendarGrid');

  readonly effectiveEnd = computed(() => this.draftEnd() ?? this.draftStart());

  readonly viewMonthLabel = computed(
    () => `${MONTH_NAMES[this.viewMonth()]} ${this.viewYear()}`
  );

  readonly headerRangeLabel = computed(() => {
    const start = this.draftStart();
    const end = this.draftEnd();
    if (!start) return 'Selecciona una fecha';
    if (!end || start === end) return formatShortSpanish(start);
    return `${formatShortSpanish(start)} – ${formatShortSpanish(end)}`;
  });

  readonly selectionHint = computed(() => {
    const start = this.draftStart();
    const end = this.draftEnd();
    if (!start) return 'Toca el día de inicio en el calendario';
    if (!end) return 'Ahora toca el día final (o aplica un solo día)';
    const diffDays =
      Math.round(
        (parseLocalIso(end).getTime() - parseLocalIso(start).getTime()) / (1000 * 60 * 60 * 24)
      ) + 1;
    return diffDays === 1 ? '1 día seleccionado' : `${diffDays} días seleccionados`;
  });

  readonly calendarCells = computed<CalendarDayCell[]>(() => {
    const year = this.viewYear();
    const month = this.viewMonth();
    const todayIso = toLocalDateString(new Date());

    const firstOfMonth = new Date(year, month, 1);
    const startWeekday = (firstOfMonth.getDay() + 6) % 7; // Monday = 0
    const gridStart = new Date(year, month, 1 - startWeekday);

    const cells: CalendarDayCell[] = [];
    for (let i = 0; i < 42; i++) {
      const dt = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const iso = toLocalDateString(dt);
      cells.push({
        iso,
        day: dt.getDate(),
        inCurrentMonth: dt.getMonth() === month,
        isToday: iso === todayIso,
        isFuture: iso > todayIso,
      });
    }
    return cells;
  });

  constructor() {
    effect(() => {
      if (this.isOpen()) {
        const s = this.startDate() || toLocalDateString(new Date());
        const e = this.endDate() >= s ? this.endDate() : s;
        this.draftStart.set(s);
        this.draftEnd.set(e);
        const focus = parseLocalIso(e);
        this.focusedIso.set(e);
        this.viewYear.set(focus.getFullYear());
        this.viewMonth.set(focus.getMonth());
      }
    });
  }

  onGridKeydown(event: KeyboardEvent): void {
    const current = parseLocalIso(this.focusedIso());
    let next: Date | null = null;

    switch (event.key) {
      case 'ArrowLeft':
        next = new Date(current.getFullYear(), current.getMonth(), current.getDate() - 1);
        break;
      case 'ArrowRight':
        next = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1);
        break;
      case 'ArrowUp':
        next = new Date(current.getFullYear(), current.getMonth(), current.getDate() - 7);
        break;
      case 'ArrowDown':
        next = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 7);
        break;
      case 'PageUp':
        next = new Date(current.getFullYear(), current.getMonth() - 1, current.getDate());
        break;
      case 'PageDown':
        next = new Date(current.getFullYear(), current.getMonth() + 1, current.getDate());
        break;
      case 'Home': {
        const offset = (current.getDay() + 6) % 7;
        next = new Date(current.getFullYear(), current.getMonth(), current.getDate() - offset);
        break;
      }
      case 'End': {
        const offset = 6 - ((current.getDay() + 6) % 7);
        next = new Date(current.getFullYear(), current.getMonth(), current.getDate() + offset);
        break;
      }
      default:
        return;
    }

    event.preventDefault();
    const nextIso = toLocalDateString(next);
    this.focusedIso.set(nextIso);
    this.viewYear.set(next.getFullYear());
    this.viewMonth.set(next.getMonth());

    setTimeout(() => {
      const btn = this.calendarGrid()?.nativeElement?.querySelector<HTMLButtonElement>(
        `button[data-iso="${nextIso}"]`
      );
      btn?.focus();
    }, 0);
  }

  shiftMonth(delta: number): void {
    const dt = new Date(this.viewYear(), this.viewMonth() + delta, 1);
    this.viewYear.set(dt.getFullYear());
    this.viewMonth.set(dt.getMonth());
  }

  selectDay(iso: string): void {
    const start = this.draftStart();
    const end = this.draftEnd();

    if (!start || end) {
      this.draftStart.set(iso);
      this.draftEnd.set(null);
      return;
    }

    if (iso < start) {
      this.draftStart.set(iso);
      this.draftEnd.set(start);
    } else {
      this.draftEnd.set(iso);
    }
  }

  isBetween(iso: string): boolean {
    const start = this.draftStart();
    const end = this.draftEnd();
    if (!start || !end) return false;
    return iso > start && iso < end;
  }

  selectToday(): void {
    const today = toLocalDateString(new Date());
    const now = new Date();
    this.draftStart.set(today);
    this.draftEnd.set(today);
    this.viewYear.set(now.getFullYear());
    this.viewMonth.set(now.getMonth());
  }

  applyPreset(days: number): void {
    const end = new Date();
    const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - (days - 1));
    const startIso = toLocalDateString(start);
    const endIso = toLocalDateString(end);
    this.draftStart.set(startIso);
    this.draftEnd.set(endIso);
    this.viewYear.set(end.getFullYear());
    this.viewMonth.set(end.getMonth());
  }

  applyCurrentMonth(): void {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    this.draftStart.set(toLocalDateString(start));
    this.draftEnd.set(toLocalDateString(now));
    this.viewYear.set(now.getFullYear());
    this.viewMonth.set(now.getMonth());
  }

  applyPreviousMonth(): void {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0);
    this.draftStart.set(toLocalDateString(start));
    this.draftEnd.set(toLocalDateString(end));
    this.viewYear.set(start.getFullYear());
    this.viewMonth.set(start.getMonth());
  }

  confirm(): void {
    const start = this.draftStart();
    if (!start) return;
    const end = this.draftEnd() ?? start;
    this.applied.emit(end < start ? { start: end, end: start } : { start, end });
  }
}
