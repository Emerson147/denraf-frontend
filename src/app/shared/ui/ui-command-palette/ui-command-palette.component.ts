import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { SearchCategory, SearchResult, SearchService } from '../../../core/services/search.service';

@Component({
  selector: 'app-ui-command-palette',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './ui-command-palette.component.html',
  styleUrl: './ui-command-palette.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UiCommandPaletteComponent {
  readonly searchService = inject(SearchService);

  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');
  private readonly resultsList = viewChild<ElementRef<HTMLElement>>('resultsList');

  readonly query = signal('');
  readonly hoveredIndex = signal(-1);
  readonly selectedIndex = signal(0);

  readonly categories: readonly { key: SearchCategory; label: string }[] = [
    { key: 'command', label: 'Accesos rápidos' },
    { key: 'product', label: 'Productos' },
    { key: 'client', label: 'Clientes' },
    { key: 'sale', label: 'Ventas' },
  ];

  constructor() {
    effect(() => {
      if (this.searchService.isOpen()) {
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => this.searchInput()?.nativeElement.focus());
        } else {
          this.searchInput()?.nativeElement.focus();
        }
      } else {
        this.query.set('');
        this.searchService.searchQuery.set('');
        this.selectedIndex.set(0);
        this.hoveredIndex.set(-1);
      }
    });
  }

  @HostListener('document:keydown', ['$event'])
  handleKeydown(event: KeyboardEvent): void {
    if (!this.searchService.isOpen()) return;

    const results = this.searchService.searchResults();
    const maxIndex = Math.max(0, results.length - 1);

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.selectedIndex.update((i) => Math.min(i + 1, maxIndex));
        this.hoveredIndex.set(-1);
        this.scrollSelectedIntoView();
        break;

      case 'ArrowUp':
        event.preventDefault();
        this.selectedIndex.update((i) => Math.max(i - 1, 0));
        this.hoveredIndex.set(-1);
        this.scrollSelectedIntoView();
        break;

      case 'Enter': {
        event.preventDefault();
        const index = this.hoveredIndex() >= 0 ? this.hoveredIndex() : this.selectedIndex();
        const result = results[index];
        if (result) {
          this.selectResult(result);
        }
        break;
      }

      case 'Escape':
        event.preventDefault();
        this.searchService.close();
        break;
    }
  }

  onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.query.set(value);
    this.searchService.searchQuery.set(value);
    this.selectedIndex.set(0);
    this.hoveredIndex.set(-1);
  }

  clearQuery(): void {
    this.query.set('');
    this.searchService.searchQuery.set('');
    this.selectedIndex.set(0);
    this.hoveredIndex.set(-1);
    this.searchInput()?.nativeElement.focus();
  }

  getResultsByCategory(category: SearchCategory): SearchResult[] {
    return this.searchService.groupedResults()[category] || [];
  }

  getGlobalIndex(result: SearchResult): number {
    return this.searchService.searchResults().findIndex((r) => r.id === result.id);
  }

  isSelected(result: SearchResult): boolean {
    const globalIndex = this.getGlobalIndex(result);
    return this.hoveredIndex() >= 0
      ? this.hoveredIndex() === globalIndex
      : this.selectedIndex() === globalIndex;
  }

  getIconToneClass(category: SearchCategory, selected: boolean): string {
    if (selected) {
      return 'bg-surface/80 text-primary';
    }
    const tones: Record<SearchCategory, string> = {
      command: 'bg-primary-box/70 text-on-primary-box',
      product: 'bg-sec-box text-on-sec-box',
      client: 'bg-tertiary-box text-on-tertiary-box',
      sale: 'bg-warning-box/80 text-on-warning-box',
      navigation: 'bg-surface-high text-muted',
    };
    return tones[category];
  }

  selectResult(result: SearchResult): void {
    this.searchService.executeResult(result);
  }

  formatPrice(value: number): string {
    const formatted = new Intl.NumberFormat('es-PE', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
    return `S/ ${formatted}`;
  }

  private scrollSelectedIntoView(): void {
    if (typeof requestAnimationFrame !== 'function') return;
    requestAnimationFrame(() => {
      const active = this.resultsList()?.nativeElement.querySelector<HTMLElement>(
        '[data-palette-selected="true"]'
      );
      active?.scrollIntoView({ block: 'nearest' });
    });
  }
}
