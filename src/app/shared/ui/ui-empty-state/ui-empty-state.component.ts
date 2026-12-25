import { Component, input, output, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { M3ButtonComponent } from '../../components/button/button.component';

@Component({
  selector: 'app-ui-empty-state',
  standalone: true,
  imports: [CommonModule, M3ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex flex-col items-center justify-center py-12 sm:py-16 px-4 text-center">
      <div class="h-16 w-16 sm:h-20 sm:w-20 rounded-m3-xl bg-surface-high text-muted grid place-items-center mb-4">
        <span class="material-symbols-rounded text-[32px] sm:text-[38px]" aria-hidden="true">
          {{ icon() }}
        </span>
      </div>
      <h3 class="text-base sm:text-lg font-display font-bold text-main tracking-tight">
        {{ title() }}
      </h3>
      <p class="text-xs sm:text-sm text-muted mt-1.5 mb-5 max-w-sm">
        {{ description() }}
      </p>
      @if (actionLabel()) {
        <m3-button
          variant="tonal"
          size="sm"
          [icon]="actionIcon()"
          (action)="actionClick.emit()"
        >
          {{ actionLabel() }}
        </m3-button>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
    `,
  ],
})
export class UiEmptyStateComponent {
  icon = input<string>('inbox');
  title = input.required<string>();
  description = input.required<string>();
  actionLabel = input<string>();
  actionIcon = input<string>('refresh');
  actionClick = output<void>();
}
