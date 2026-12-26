import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  ViewChild,
  effect,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ToastService } from '../../../core/services/toast.service';

type PopoverEl = HTMLElement & {
  showPopover?: () => void;
  hidePopover?: () => void;
};

@Component({
  selector: 'app-ui-toast',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      #popoverHost
      popover="manual"
      class="snackbar-viewport"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      @for (toast of toastService.toasts$(); track toast.id) {
        <div
          class="snackbar-item pointer-events-auto"
          [class.snackbar-item--success]="toast.type === 'success'"
          [class.snackbar-item--error]="toast.type === 'error'"
          [class.snackbar-item--warning]="toast.type === 'warning'"
          [class.snackbar-item--info]="toast.type === 'info'"
        >
          <span class="snackbar-leading" aria-hidden="true">
            <span class="material-symbols-rounded text-[18px]">{{ getIcon(toast.type) }}</span>
          </span>

          <span class="flex-1 min-w-0 font-medium tracking-tight leading-snug">
            {{ toast.message }}
          </span>

          <button
            type="button"
            (click)="toastService.remove(toast.id)"
            aria-label="Cerrar aviso"
            class="m3-snackbar-close state-layer focus-ring-m3 shrink-0"
          >
            <span class="material-symbols-rounded text-lg" aria-hidden="true">close</span>
          </button>
        </div>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: contents;
      }

      /* Bottom-center Google M3 Snackbar viewport promoted to native Top Layer */
      .snackbar-viewport {
        position: fixed;
        inset: auto;
        bottom: 1.5rem;
        left: 50%;
        translate: -50% 0;
        margin: 0;
        padding: 0;
        border: 0;
        background: transparent;
        overflow: visible;
        z-index: 120;
        display: flex;
        flex-direction: column-reverse;
        align-items: center;
        gap: 0.5rem;
        pointer-events: none;
        max-width: calc(100vw - 2rem);
      }

      @media (max-width: 1023px) {
        .snackbar-viewport {
          bottom: 5.5rem;
        }
      }

      .snackbar-viewport:not(:popover-open) {
        display: flex;
      }

      .snackbar-item {
        display: flex;
        align-items: center;
        gap: 0.65rem;
        padding: 6px 8px 6px 14px;
        min-width: min(344px, calc(100vw - 2rem));
        max-width: min(540px, calc(100vw - 2rem));
        min-height: 48px;
        border-radius: var(--md-sys-shape-corner-small, 10px);
        background-color: var(--md-sys-color-inverse-surface);
        color: var(--md-sys-color-inverse-on-surface);
        box-shadow: var(--md-sys-elevation-level3, 0 12px 28px rgba(0, 0, 0, 0.32));
        font-size: var(--md-sys-typescale-body-medium-size, 0.875rem);
        animation: snackbar-rise 220ms var(--md-sys-motion-easing-emphasized-decelerate, cubic-bezier(0.05, 0.7, 0.1, 1)) both;
      }

      .snackbar-leading {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        color: var(--md-sys-color-inverse-primary);
      }

      .snackbar-item--success .snackbar-leading { color: #4ade80; }
      .snackbar-item--error .snackbar-leading { color: #fb7185; }
      .snackbar-item--warning .snackbar-leading { color: #fbbf24; }

      @keyframes snackbar-rise {
        from {
          opacity: 0;
          transform: translateY(16px) scale(0.97);
        }
        to {
          opacity: 1;
          transform: translateY(0) scale(1);
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .snackbar-item {
          animation: none;
        }
      }
    `,
  ],
})
export class UiToastComponent {
  readonly toastService = inject(ToastService);

  @ViewChild('popoverHost') popoverHost?: ElementRef<PopoverEl>;

  constructor() {
    effect(() => {
      const toasts = this.toastService.toasts$();
      queueMicrotask(() => this.syncTopLayer(toasts.length > 0));
    });
  }

  private syncTopLayer(hasToasts: boolean): void {
    const el = this.popoverHost?.nativeElement;
    if (!el || typeof el.showPopover !== 'function' || typeof el.hidePopover !== 'function') {
      return;
    }

    try {
      if (hasToasts) {
        if (el.matches(':popover-open')) {
          el.hidePopover();
        }
        el.showPopover();
      } else if (el.matches(':popover-open')) {
        el.hidePopover();
      }
    } catch {
      // Graceful fallback in non-browser/test environments
    }
  }

  getIcon(type: string): string {
    const icons: Record<string, string> = {
      success: 'check_circle',
      error: 'error',
      warning: 'warning',
      info: 'info',
    };
    return icons[type] || 'info';
  }
}
