import { Injectable, signal, effect, inject } from '@angular/core';
import { StorageService } from '../services/storage.service';

@Injectable({
  providedIn: 'root',
})
export class ThemeService {
  private storage = inject(StorageService);
  private hydrated = false;

  // Estado reactivo (lee de localStorage o detecta preferencia del sistema)
  darkMode = signal<boolean>(this.getInitialTheme());

  constructor() {
    // El effect aplica el tema inicial sin View Transition y transiciona solo en toggles posteriores
    effect(() => {
      const isDark = this.darkMode();
      const useTransition = this.hydrated;
      this.hydrated = true;
      this.applyTheme(isDark, useTransition);
    });
  }

  private getInitialTheme(): boolean {
    const stored = this.storage.get<string>('theme');
    if (stored) {
      return stored === 'dark';
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  private applyTheme(isDark: boolean, useTransition: boolean) {
    const root = document.documentElement;

    const applyClasses = () => {
      root.classList.toggle('dark', isDark);
      document.body.classList.toggle('dark', isDark);
      this.storage.set('theme', isDark ? 'dark' : 'light');
    };

    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => unknown;
    };

    if (useTransition && typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(() => applyClasses());
    } else {
      applyClasses();
    }
  }

  toggle() {
    this.darkMode.update((val) => !val);
  }
}