import { Component, signal, inject, HostListener } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { BackendAuthService } from './core/services/backend-auth.service';
import { SearchService } from './core/services/search.service';
import { UiCommandPaletteComponent } from './shared/ui/ui-command-palette/ui-command-palette.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, UiCommandPaletteComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly title = signal('DenRaf');
  private authService = inject(BackendAuthService);
  searchService = inject(SearchService);

  @HostListener('document:keydown', ['$event'])
  handleGlobalKeydown(event: KeyboardEvent) {
    // Cmd+K (Mac) o Ctrl+K (Windows/Linux) solo con sesión activa
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      if (!this.authService.isAuthenticated()) return;
      event.preventDefault();
      this.searchService.toggle();
    }
  }
}
