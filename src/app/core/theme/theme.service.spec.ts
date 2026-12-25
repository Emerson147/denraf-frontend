import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_OPTIONS, ThemeService } from './theme.service';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('ThemeService (M3 Expressive + Legacy Dark Bridge)', () => {
  let memoryStorage: Storage;

  beforeEach(() => {
    memoryStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', memoryStorage);
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-contrast');
    document.documentElement.removeAttribute('data-motion-scheme');
    document.documentElement.classList.remove('dark');
    document.body.classList.remove('dark');
    document.documentElement.style.removeProperty('--seed-hue');
    document.documentElement.style.removeProperty('--seed-chroma');
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('initializes with Google Iris default OKLCH seed (275 deg, 0.16 chroma)', () => {
    const service = TestBed.inject(ThemeService);

    expect(service.currentHue()).toBe(275);
    expect(service.seedChroma()).toBe(0.16);
    expect(service.contrastLevel()).toBe('standard');
    expect(service.motionScheme()).toBe('expressive');
    expect(document.documentElement.style.getPropertyValue('--seed-hue')).toBe('275');
    expect(document.documentElement.style.getPropertyValue('--seed-chroma')).toBe('0.16');
  });

  it('synchronizes both data-theme="dark" and legacy .dark class when toggling dark mode', () => {
    const service = TestBed.inject(ThemeService);

    service.setDarkMode(true);
    expect(service.darkMode()).toBe(true);
    expect(service.isDarkMode()).toBe(true);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.body.classList.contains('dark')).toBe(true);
    expect(JSON.parse(memoryStorage.getItem('denraf_theme') ?? '""')).toBe('dark');

    service.toggleThemeMode();
    expect(service.darkMode()).toBe(false);
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.body.classList.contains('dark')).toBe(false);
    expect(JSON.parse(memoryStorage.getItem('denraf_theme') ?? '""')).toBe('light');
  });

  it('applies presets, contrast levels, and motion schemes and persists them', () => {
    const service = TestBed.inject(ThemeService);
    const bluePreset = THEME_OPTIONS.find((t) => t.hue === 235)!;

    service.applyThemePreset(bluePreset);
    expect(service.currentHue()).toBe(bluePreset.hue);
    expect(service.seedChroma()).toBe(bluePreset.chroma);
    expect(document.documentElement.style.getPropertyValue('--seed-hue')).toBe(String(bluePreset.hue));

    service.setContrastLevel('high');
    expect(document.documentElement.getAttribute('data-contrast')).toBe('high');

    service.setMotionScheme('standard');
    expect(document.documentElement.getAttribute('data-motion-scheme')).toBe('standard');

    service.setContrastLevel('standard');
    expect(document.documentElement.hasAttribute('data-contrast')).toBe(false);

    service.setMotionScheme('expressive');
    expect(document.documentElement.hasAttribute('data-motion-scheme')).toBe(false);
  });

  it('applies bidirectional Telegram-style View Transition classes (theme-to-dark / theme-to-light) and cleans up', async () => {
    const service = TestBed.inject(ThemeService);
    const observedClasses: string[][] = [];
    let resolveFinished!: () => void;

    const mockStartVT = vi.fn((cb: () => void) => {
      observedClasses.push(Array.from(document.documentElement.classList));
      cb();
      return {
        finished: new Promise<void>((resolve) => {
          resolveFinished = resolve;
        }),
      };
    });

    const docWithVT = document as unknown as { startViewTransition?: unknown };
    const previousVT = docWithVT.startViewTransition;
    docWithVT.startViewTransition = mockStartVT;

    try {
      const clickEvent = new MouseEvent('click', { clientX: 900, clientY: 40 });
      service.setDarkMode(true, clickEvent);
      expect(observedClasses[0]).toContain('theme-transition');
      expect(observedClasses[0]).toContain('theme-to-dark');
      // Light UI flips immediately while heavy chart signal waits for circle reveal completion
      expect(service.darkMode()).toBe(true);
      expect(service.settledDarkMode()).toBe(false);
      resolveFinished();
      await Promise.resolve();
      await Promise.resolve();
      expect(document.documentElement.classList.contains('theme-transition')).toBe(false);
      expect(service.settledDarkMode()).toBe(true);

      service.setDarkMode(false, clickEvent);
      expect(observedClasses[1]).toContain('theme-transition');
      expect(observedClasses[1]).toContain('theme-to-light');
      expect(service.darkMode()).toBe(false);
      expect(service.settledDarkMode()).toBe(true);
      resolveFinished();
      await Promise.resolve();
      await Promise.resolve();
      expect(document.documentElement.classList.contains('theme-to-light')).toBe(false);
      expect(service.settledDarkMode()).toBe(false);
    } finally {
      if (previousVT === undefined) {
        delete docWithVT.startViewTransition;
      } else {
        docWithVT.startViewTransition = previousVT;
      }
    }
  });
});
