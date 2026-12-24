import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'app-ui-toast',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="fixed top-4 right-4 z-[100] flex flex-col gap-2 pointer-events-none"
      role="status"
      aria-live="polite"
    >
      @for (toast of toastService.toasts$(); track toast.id) {
        <div
          class="toast-enter bg-white dark:bg-stone-900 border border-stone-100 dark:border-stone-800 border-l-4 rounded-xl shadow-xl p-4 min-w-[280px] max-w-[400px] flex items-start gap-3 pointer-events-auto"
          [ngClass]="{
            'border-l-emerald-500': toast.type === 'success',
            'border-l-rose-500': toast.type === 'error',
            'border-l-amber-500': toast.type === 'warning',
            'border-l-stone-400': toast.type === 'info',
          }"
        >
          <span
            class="material-symbols-outlined text-xl shrink-0"
            [ngClass]="{
              'text-emerald-600 dark:text-emerald-400': toast.type === 'success',
              'text-rose-600 dark:text-rose-400': toast.type === 'error',
              'text-amber-600 dark:text-amber-400': toast.type === 'warning',
              'text-stone-600 dark:text-stone-400': toast.type === 'info',
            }"
          >
            {{ getIcon(toast.type) }}
          </span>
          <div class="flex-1 min-w-0">
            <p class="font-medium text-stone-800 dark:text-stone-100 text-sm leading-relaxed">
              {{ toast.message }}
            </p>
          </div>
          <button
            type="button"
            (click)="toastService.remove(toast.id)"
            aria-label="Cerrar notificación"
            class="shrink-0 h-6 w-6 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-center text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 transition-colors"
          >
            <span class="material-symbols-outlined text-sm">close</span>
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

      .toast-enter {
        animation: toast-slide-in 250ms cubic-bezier(0.16, 1, 0.3, 1) both;
      }

      @keyframes toast-slide-in {
        from {
          opacity: 0;
          transform: translateX(24px);
        }
        to {
          opacity: 1;
          transform: translateX(0);
        }
      }
    `,
  ],
})
export class UiToastComponent {
  toastService = inject(ToastService);

  getIcon(type: string): string {
    const icons = {
      success: 'check_circle',
      error: 'error',
      warning: 'warning',
      info: 'info',
    };
    return icons[type as keyof typeof icons] || 'info';
  }
}
