import { Component, input, ChangeDetectionStrategy } from '@angular/core';

@Component({
  selector: 'app-ui-skeleton',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (item of skeletonArray(); track $index) {
      @if (variant() === 'card') {
        <div class="bg-surface-low rounded-m3-xl border border-outline-sub/60 p-6 animate-pulse">
          <div class="flex items-start justify-between mb-4">
            <div class="h-11 w-11 rounded-m3-lg bg-surface-high"></div>
            <div class="h-5 w-20 rounded-m3-full bg-surface-high"></div>
          </div>
          <div class="space-y-2.5">
            <div class="h-3.5 w-28 rounded-m3-xs bg-surface-high"></div>
            <div class="h-8 w-40 rounded-m3-sm bg-surface-high"></div>
          </div>
        </div>
      }

      @if (variant() === 'list') {
        <div class="flex items-center gap-3 p-4 animate-pulse">
          <div class="h-11 w-11 rounded-m3-md bg-surface-high"></div>
          <div class="flex-1 space-y-2">
            <div class="h-4 w-3/4 rounded-m3-xs bg-surface-high"></div>
            <div class="h-3 w-1/2 rounded-m3-xs bg-surface-high"></div>
          </div>
          <div class="h-4 w-16 rounded-m3-xs bg-surface-high"></div>
        </div>
      }

      @if (variant() === 'product') {
        <div class="bg-surface-low rounded-m3-lg border border-outline-sub/60 overflow-hidden animate-pulse">
          <div class="relative aspect-square bg-surface-high"></div>
          <div class="p-3 space-y-2">
            <div class="h-4 w-full rounded-m3-xs bg-surface-high"></div>
            <div class="h-3 w-2/3 rounded-m3-xs bg-surface-high"></div>
            <div class="h-5 w-20 rounded-m3-xs bg-surface-high"></div>
          </div>
        </div>
      }

      @if (variant() === 'text') {
        <div
          class="h-4 rounded-m3-xs bg-surface-high animate-pulse"
          [style.width]="width()"
        ></div>
      }

      @if (variant() === 'circle') {
        <div
          class="rounded-full bg-surface-high animate-pulse"
          [style.width]="width()"
          [style.height]="width()"
        ></div>
      }

      @if (variant() === 'table-row') {
        <tr class="animate-pulse">
          <td class="p-4"><div class="h-4 w-full rounded-m3-xs bg-surface-high"></div></td>
          <td class="p-4"><div class="h-4 w-full rounded-m3-xs bg-surface-high"></div></td>
          <td class="p-4"><div class="h-4 w-full rounded-m3-xs bg-surface-high"></div></td>
        </tr>
      }
    }
  `,
  styles: [
    `
      :host {
        display: contents;
      }
    `,
  ],
})
export class UiSkeletonComponent {
  readonly variant = input<'card' | 'list' | 'product' | 'text' | 'circle' | 'table-row'>('text');
  readonly repeat = input(1);
  readonly width = input('100%');

  skeletonArray(): number[] {
    return Array(this.repeat()).fill(0);
  }
}
