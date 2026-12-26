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

export interface DateRangeSelection {
  readonly start: string;
  readonly end: string;
}

type DatePresetId = 'today' | 'last7' | 'last30' | 'thisMonth' | 'prevMonth' | 'custom';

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

function parseLocalIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map((n) => Number.parseInt(n, 10));
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

function formatNumericDate(iso: string | null): string {
  if (!iso) return '—';
  const dt = parseLocalIso(iso);
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${dt.getFullYear()}`;
}

function formatCompactDate(iso: string | null): string {
  if (!iso) return '—';
  const dt = parseLocalIso(iso);
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

/**
 * Material 3 Expressive Date Range Picker Dialog.
 * Built natively on `<m3-dialog variant="expressive" [aurora]="true">` with
 * OKLCH aurora, preset rail with active state, continuous tonal range bands,
 * full keyboard navigation, and Container Transform support.
 */
@Component({
  selector: 'app-m3-date-range-dialog',
  standalone: true,
  imports: [CommonModule, M3DialogComponent, M3ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host ::ng-deep dialog.m3-dialog.m3-date-range-dialog {
        width: min(560px, calc(100vw - 1.5rem));
      }

      .preset-btn {
        display: flex;
        align-items: center;
        gap: 0.55rem;
        padding: 0.55rem 0.8rem;
        border-radius: 1rem;
        font-size: 0.8rem;
        font-weight: 600;
        color: var(--md-sys-color-on-surface-variant);
        white-space: nowrap;
        cursor: pointer;
        outline: none;
        transition: background-color 160ms ease, color 160ms ease, transform 160ms ease;
      }

      .preset-btn:focus-visible {
        outline: 2px solid var(--md-sys-color-primary);
        outline-offset: 2px;
      }

      .preset-btn:hover {
        background: color-mix(in oklch, var(--md-sys-color-on-surface) 7%, transparent);
        color: var(--md-sys-color-on-surface);
      }

      .preset-btn.is-active {
        background: var(--md-sys-color-primary-container);
        color: var(--md-sys-color-on-primary-container);
      }

      .preset-btn .preset-icon {
        font-size: 17px;
        opacity: 0.8;
      }

      .preset-btn.is-active .preset-icon {
        opacity: 1;
      }
    `,
  ],
  template: `
    <m3-dialog
      variant="expressive"
      size="md"
      tone="primary"
      icon="calendar_month"
      [aurora]="false"
      [open]="isOpen()"
      [managedClose]="true"
      [viewTransitionName]="viewTransitionName()"
      customClass="m3-date-range-dialog"
      [headline]="headerRangeLabel()"
      [subtitle]="selectionHint()"
      closeLabel="Cerrar selector de fechas"
      (closeRequested)="closed.emit()"
    >
      <div class="grid grid-cols-1 sm:grid-cols-[164px_1fr] gap-4 items-stretch">
        <!-- Quick Presets Rail (Horizontal Pills on Mobile, Expressive Vertical Rail on Desktop) -->
        <aside
          aria-label="Rangos rápidos"
          class="flex sm:flex-col gap-1.5 sm:pr-4 sm:border-r border-outline-sub/45 overflow-x-auto sm:overflow-visible no-scrollbar"
        >
          <button
            type="button"
            class="preset-btn"
            [class.is-active]="activePreset() === 'today'"
            (click)="selectToday()"
          >
            <span class="material-symbols-rounded preset-icon" aria-hidden="true">today</span>
            <span>Hoy</span>
          </button>

          <button
            type="button"
            class="preset-btn"
            [class.is-active]="activePreset() === 'last7'"
            (click)="applyPreset(7)"
          >
            <span class="material-symbols-rounded preset-icon" aria-hidden="true">date_range</span>
            <span>Últimos 7 días</span>
          </button>

          <button
            type="button"
            class="preset-btn"
            [class.is-active]="activePreset() === 'last30'"
            (click)="applyPreset(30)"
          >
            <span class="material-symbols-rounded preset-icon" aria-hidden="true">calendar_view_month</span>
            <span>Últimos 30 días</span>
          </button>

          <button
            type="button"
            class="preset-btn"
            [class.is-active]="activePreset() === 'thisMonth'"
            (click)="applyCurrentMonth()"
          >
            <span class="material-symbols-rounded preset-icon" aria-hidden="true">event_note</span>
            <span>Este mes</span>
          </button>

          <button
            type="button"
            class="preset-btn"
            [class.is-active]="activePreset() === 'prevMonth'"
            (click)="applyPreviousMonth()"
          >
            <span class="material-symbols-rounded preset-icon" aria-hidden="true">history</span>
            <span>Mes anterior</span>
          </button>
        </aside>

        <!-- Pure Solid M3 Tonal Calendar Surface (surface-low inside surface-high — zero glassmorphism) -->
        <div class="rounded-[22px] bg-surface-low p-3.5 sm:p-4 space-y-3">
          <!-- Month Stepper -->
          <div class="flex items-center justify-between gap-2">
            <button
              type="button"
              (click)="shiftMonth(-1)"
              aria-label="Mes anterior"
              class="h-8 w-8 rounded-full grid place-items-center text-muted hover:text-main hover:bg-surface-high/60 focus-ring-m3 cursor-pointer"
            >
              <span class="material-symbols-rounded text-[19px]" aria-hidden="true">chevron_left</span>
            </button>

            <span class="text-sm font-display font-bold text-main capitalize">
              {{ viewMonthLabel() }}
            </span>

            <button
              type="button"
              (click)="shiftMonth(1)"
              aria-label="Mes siguiente"
              class="h-8 w-8 rounded-full grid place-items-center text-muted hover:text-main hover:bg-surface-high/60 focus-ring-m3 cursor-pointer"
            >
              <span class="material-symbols-rounded text-[19px]" aria-hidden="true">chevron_right</span>
            </button>
          </div>

          <!-- Weekday Labels -->
          <div class="grid grid-cols-7 text-center">
            @for (day of weekdays; track $index) {
              <span class="text-[11px] font-bold text-muted py-1">{{ day }}</span>
            }
          </div>

          <!-- Interactive Days Grid with Continuous Tonal Range Band -->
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
                [class.bg-primary-box/55]="inRange"
              >
                @if (hasBand && isStart && !isEnd) {
                  <span class="absolute inset-y-0 right-0 w-1/2 bg-primary-box/55 pointer-events-none" aria-hidden="true"></span>
                }
                @if (hasBand && isEnd && !isStart) {
                  <span class="absolute inset-y-0 left-0 w-1/2 bg-primary-box/55 pointer-events-none" aria-hidden="true"></span>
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
                            : 'text-muted/35 hover:bg-surface-high/60'))"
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

      <ng-container dialog-actions-start>
        <span class="text-xs text-muted hidden sm:inline">
          Usa flechas o clic para elegir rango
        </span>
      </ng-container>

      <ng-container dialog-actions>
        <m3-button variant="text" size="sm" (action)="closed.emit()">
          Cancelar
        </m3-button>
        <m3-button
          variant="filled"
          size="sm"
          icon="check"
          [morph]="true"
          [disabled]="!draftStart()"
          (action)="confirm()"
        >
          Aplicar rango
        </m3-button>
      </ng-container>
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
    if (!end || start === end) return formatNumericDate(start);
    const sameYear = start.slice(0, 4) === end.slice(0, 4);
    return sameYear
      ? `${formatCompactDate(start)} – ${formatNumericDate(end)}`
      : `${formatNumericDate(start)} – ${formatNumericDate(end)}`;
  });

  readonly selectionHint = computed(() => {
    const start = this.draftStart();
    const end = this.draftEnd();
    if (!start) return 'Toca el día de inicio';
    if (!end) return 'Toca el día final o aplica un solo día';
    const diffDays =
      Math.round(
        (parseLocalIso(end).getTime() - parseLocalIso(start).getTime()) / (1000 * 60 * 60 * 24)
      ) + 1;
    return diffDays === 1 ? '1 día seleccionado' : `${diffDays} días seleccionados`;
  });

  readonly activePreset = computed<DatePresetId>(() => {
    const s = this.draftStart();
    const e = this.effectiveEnd();
    if (!s || !e) return 'custom';

    const now = new Date();
    const todayIso = toLocalDateString(now);
    if (s === todayIso && e === todayIso) return 'today';

    const last7Start = toLocalDateString(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)
    );
    if (s === last7Start && e === todayIso) return 'last7';

    const last30Start = toLocalDateString(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29)
    );
    if (s === last30Start && e === todayIso) return 'last30';

    const thisMonthStart = toLocalDateString(new Date(now.getFullYear(), now.getMonth(), 1));
    if (s === thisMonthStart && e === todayIso) return 'thisMonth';

    const prevMonthStart = toLocalDateString(new Date(now.getFullYear(), now.getMonth() - 1, 1));
    const prevMonthEnd = toLocalDateString(new Date(now.getFullYear(), now.getMonth(), 0));
    if (s === prevMonthStart && e === prevMonthEnd) return 'prevMonth';

    return 'custom';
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
