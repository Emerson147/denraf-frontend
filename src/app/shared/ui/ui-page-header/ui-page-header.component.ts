import { Component, input, ChangeDetectionStrategy } from '@angular/core';

@Component({
  selector: 'app-ui-page-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
      [class.mb-6]="!compact()"
    >
      <div class="flex items-center gap-3 min-w-0">
        @if (materialIcon()) {
          <div
            class="w-11 h-11 rounded-m3-lg bg-primary-box/75 text-on-primary-box grid place-items-center shrink-0"
            aria-hidden="true"
          >
            <span class="material-symbols-rounded text-[22px]">{{ materialIcon() }}</span>
          </div>
        } @else if (icon()) {
          <div class="text-3xl sm:text-4xl shrink-0" aria-hidden="true">{{ icon() }}</div>
        }
        <div class="min-w-0">
          <h1 class="text-2xl sm:text-[26px] font-display font-bold tracking-tight text-main leading-tight truncate">
            {{ title() }}
          </h1>
          @if (subtitle()) {
            <p class="text-muted text-xs sm:text-sm mt-0.5 truncate">
              {{ subtitle() }}
            </p>
          }
        </div>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <ng-content></ng-content>
      </div>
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
export class UiPageHeaderComponent {
  readonly title = input.required<string>();
  readonly subtitle = input<string>();
  readonly icon = input<string>();
  readonly materialIcon = input<string>();
  readonly compact = input<boolean>(false);
}
