import { DOCUMENT } from '@angular/common';
import { ApplicationRef, Injectable, effect, inject, signal } from '@angular/core';
import { StorageService } from '../services/storage.service';

export type ContrastLevel = 'standard' | 'medium' | 'high';
export type MotionScheme = 'expressive' | 'standard';

export interface ThemeOption {
  readonly name: string;
  readonly hue: number;
  readonly chroma: number;
  readonly preview: string;
}

export const THEME_OPTIONS: readonly ThemeOption[] = [
  { name: 'Iris Google (Default)', hue: 275, chroma: 0.16, preview: 'oklch(54% 0.17 275)' },
  { name: 'Azul Zafiro', hue: 235, chroma: 0.17, preview: 'oklch(54% 0.17 235)' },
  { name: 'Cian Pacífico', hue: 202, chroma: 0.14, preview: 'oklch(56% 0.14 202)' },
  { name: 'Salvia Pixel', hue: 158, chroma: 0.15, preview: 'oklch(54% 0.15 158)' },
  { name: 'Esmeralda Bosque', hue: 142, chroma: 0.16, preview: 'oklch(52% 0.16 142)' },
  { name: 'Ámbar Atelier', hue: 58, chroma: 0.15, preview: 'oklch(62% 0.15 58)' },
  { name: 'Coral Boutique', hue: 20, chroma: 0.16, preview: 'oklch(58% 0.16 20)' },
  { name: 'Vino Burdeos', hue: 350, chroma: 0.16, preview: 'oklch(50% 0.16 350)' },
  { name: 'Grafito Editorial', hue: 260, chroma: 0.025, preview: 'oklch(42% 0.025 260)' },
];

const DEFAULT_HUE = 275;
const DEFAULT_CHROMA = 0.16;

@Injectable({
  providedIn: 'root',
})
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly storage = inject(StorageService);
  private readonly appRef = inject(ApplicationRef);

  // Estado reactivo M3 Expressive + alias `darkMode` compatible con vistas DenRaf existentes
  readonly darkMode = signal<boolean>(this.loadInitialDarkMode());
  readonly isDarkMode = this.darkMode;
  /** Deferred dark-mode signal updated after theme circle reveal finishes (prevents heavy chart SVG rebuilds mid-reveal) */
  readonly settledDarkMode = signal<boolean>(this.darkMode());

  readonly currentHue = signal<number>(this.loadInitialHue());
  readonly seedChroma = signal<number>(this.loadInitialChroma());
  readonly contrastLevel = signal<ContrastLevel>(this.loadInitialContrast());
  readonly motionScheme = signal<MotionScheme>(this.loadInitialMotion());
  readonly themes = THEME_OPTIONS;

  private lastSyncedDark: boolean | null = null;
  private themeTransitionId = 0;

  constructor() {
    // Hidratación inicial inmediata sin animaciones de transición en primer render
    this.syncDomTheme(this.darkMode());
    this.applySeedToDom(this.currentHue(), this.seedChroma());
    this.applyContrastToDom(this.contrastLevel());
    this.applyMotionToDom(this.motionScheme());

    // Mantener sincronizado si algún componente actualiza `darkMode.set(...)` directamente
    effect(() => {
      const isDark = this.darkMode();
      this.syncDomTheme(isDark);
    });
  }

  setDarkMode(isDark: boolean, event?: MouseEvent): void {
    if (isDark === this.darkMode()) return;
    this.transitionThemeMode(isDark, event);
  }

  toggle(event?: MouseEvent): void {
    this.toggleThemeMode(event);
  }

  toggleThemeMode(event?: MouseEvent): void {
    this.transitionThemeMode(!this.darkMode(), event);
  }

  applyThemePreset(preset: ThemeOption): void {
    this.setThemeHue(preset.hue);
    this.setSeedChroma(preset.chroma);
  }

  setThemeHue(hue: number): void {
    if (!Number.isFinite(hue)) return;
    const normalized = ((Math.round(hue) % 360) + 360) % 360;
    this.currentHue.set(normalized);
    this.storage.set('m3-seed-hue', normalized);
    this.applySeedToDom(normalized, this.seedChroma());
  }

  setSeedChroma(chroma: number): void {
    if (!Number.isFinite(chroma)) return;
    const clamped = Math.min(0.22, Math.max(0, Number(chroma.toFixed(3))));
    this.seedChroma.set(clamped);
    this.storage.set('m3-seed-chroma', clamped);
    this.applySeedToDom(this.currentHue(), clamped);
  }

  setContrastLevel(level: ContrastLevel): void {
    this.contrastLevel.set(level);
    this.storage.set('m3-contrast', level);
    this.applyContrastToDom(level);
  }

  setMotionScheme(scheme: MotionScheme): void {
    this.motionScheme.set(scheme);
    this.storage.set('m3-motion-scheme', scheme);
    this.applyMotionToDom(scheme);
  }

  hasViewTransitions(): boolean {
    return typeof (this.document as Document & { startViewTransition?: unknown }).startViewTransition === 'function';
  }

  private transitionThemeMode(nextDark: boolean, event?: MouseEvent): void {
    if (this.prefersReducedMotion() || !event) {
      this.applyThemeState(nextDark);
      return;
    }
    if (this.hasViewTransitions()) {
      this.runNativeThemeTransition(nextDark, event);
      return;
    }
    this.runRippleThemeTransition(nextDark, event);
  }

  private applyThemeState(isDark: boolean, deferSettled = false): void {
    this.syncDomTheme(isDark);
    this.darkMode.set(isDark);
    if (!deferSettled) {
      this.settledDarkMode.set(isDark);
    }
  }

  private syncDomTheme(isDark: boolean): void {
    if (this.lastSyncedDark === isDark) return;
    this.lastSyncedDark = isDark;

    const docEl = this.document.documentElement;
    if (isDark) {
      docEl.setAttribute('data-theme', 'dark');
    } else {
      docEl.removeAttribute('data-theme');
    }
    // Puente para clases `dark:*` legacy durante migración incremental
    docEl.classList.toggle('dark', isDark);
    this.document.body?.classList.toggle('dark', isDark);
    this.storage.set('theme', isDark ? 'dark' : 'light');
  }

  private applySeedToDom(hue: number, chroma: number): void {
    const docEl = this.document.documentElement;
    docEl.style.setProperty('--seed-hue', hue.toString());
    docEl.style.setProperty('--seed-chroma', chroma.toString());
  }

  private applyContrastToDom(level: ContrastLevel): void {
    const docEl = this.document.documentElement;
    if (level === 'standard') {
      docEl.removeAttribute('data-contrast');
    } else {
      docEl.setAttribute('data-contrast', level);
    }
  }

  private applyMotionToDom(scheme: MotionScheme): void {
    const docEl = this.document.documentElement;
    if (scheme === 'standard') {
      docEl.setAttribute('data-motion-scheme', 'standard');
    } else {
      docEl.removeAttribute('data-motion-scheme');
    }
  }

  private loadInitialDarkMode(): boolean {
    const stored = this.storage.get<string>('theme');
    if (stored === 'dark' || stored === 'light') {
      return stored === 'dark';
    }
    return !!this.document.defaultView?.matchMedia?.('(prefers-color-scheme: dark)')?.matches;
  }

  private loadInitialHue(): number {
    const stored = this.storage.get<number>('m3-seed-hue');
    return typeof stored === 'number' && Number.isFinite(stored) ? stored : DEFAULT_HUE;
  }

  private loadInitialChroma(): number {
    const stored = this.storage.get<number>('m3-seed-chroma');
    return typeof stored === 'number' && Number.isFinite(stored) ? stored : DEFAULT_CHROMA;
  }

  private loadInitialContrast(): ContrastLevel {
    const stored = this.storage.get<ContrastLevel>('m3-contrast');
    return stored === 'medium' || stored === 'high' ? stored : 'standard';
  }

  private loadInitialMotion(): MotionScheme {
    const stored = this.storage.get<MotionScheme>('m3-motion-scheme');
    return stored === 'standard' ? 'standard' : 'expressive';
  }

  private prefersReducedMotion(): boolean {
    return !!this.document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  }

  private getRadialGeometry(event: MouseEvent): { x: number; y: number; endRadius: number } {
    const view = this.document.defaultView;
    const width = view?.innerWidth ?? 1280;
    const height = view?.innerHeight ?? 800;

    // Anchor to exact icon/button center so the retracting circle vanishes cleanly inside the icon
    const targetEl =
      (event.currentTarget instanceof HTMLElement ? event.currentTarget : null) ??
      (event.target instanceof Element ? event.target.closest('button, [role="button"]') : null);

    let x = event.clientX;
    let y = event.clientY;
    if (targetEl && typeof targetEl.getBoundingClientRect === 'function') {
      const rect = targetEl.getBoundingClientRect();
      // For wide pill buttons (e.g. "Modo claro [moon]"), anchor directly on the sun/moon icon
      const iconAnchor =
        rect.width > 64
          ? (targetEl.querySelector('[data-theme-origin], .material-symbols-rounded') as HTMLElement | null)
          : null;
      const anchorRect =
        iconAnchor && typeof iconAnchor.getBoundingClientRect === 'function'
          ? iconAnchor.getBoundingClientRect()
          : rect;
      if (anchorRect.width > 0 && anchorRect.height > 0) {
        x = anchorRect.left + anchorRect.width / 2;
        y = anchorRect.top + anchorRect.height / 2;
      }
    }

    const endRadius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
    return { x, y, endRadius };
  }

  private runNativeThemeTransition(nextDark: boolean, event: MouseEvent): void {
    const { x, y, endRadius } = this.getRadialGeometry(event);
    const docEl = this.document.documentElement;
    const directionClass = nextDark ? 'theme-to-dark' : 'theme-to-light';
    const runId = ++this.themeTransitionId;

    docEl.style.setProperty('--theme-x', `${x}px`);
    docEl.style.setProperty('--theme-y', `${y}px`);
    docEl.style.setProperty('--theme-r', `${endRadius}px`);
    docEl.classList.remove('theme-to-dark', 'theme-to-light');
    docEl.classList.add('theme-transition', directionClass);

    const startVT = (this.document as Document & {
      startViewTransition?: (cb: () => void) => { finished?: Promise<void> };
    }).startViewTransition;

    const transition = startVT?.call(this.document, () => {
      // Flip CSS tokens + lightweight icon signal synchronously; defer heavy chart SVG rebuilds until finished
      this.applyThemeState(nextDark, true);
      this.appRef.tick();
    });

    const cleanup = () => {
      if (this.themeTransitionId !== runId) return;
      docEl.classList.remove('theme-transition', 'theme-to-dark', 'theme-to-light');
      this.settledDarkMode.set(this.darkMode());
    };

    if (transition?.finished) {
      transition.finished.finally(cleanup).catch(() => { });
    } else {
      cleanup();
    }
  }

  private runRippleThemeTransition(nextDark: boolean, event: MouseEvent): void {
    const ripple = this.document.createElement('div');
    if (typeof ripple.animate !== 'function') {
      this.applyThemeState(nextDark);
      return;
    }

    const { x, y, endRadius } = this.getRadialGeometry(event);
    ripple.className = 'fixed inset-0 pointer-events-none z-[9999]';

    const previousSurface = this.document.defaultView
      ?.getComputedStyle(this.document.documentElement)
      .getPropertyValue('--md-sys-color-surface')
      .trim();

    this.applyThemeState(nextDark);

    if (nextDark) {
      ripple.style.backgroundColor = 'var(--md-sys-color-surface)';
      this.document.body.appendChild(ripple);
      const anim = ripple.animate(
        [
          { clipPath: `circle(0px at ${x}px ${y}px)` },
          { clipPath: `circle(${endRadius}px at ${x}px ${y}px)` },
        ],
        { duration: 540, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
      anim.onfinish = () => ripple.remove();
      return;
    }

    ripple.style.backgroundColor = previousSurface || '#111318';
    this.document.body.appendChild(ripple);
    const anim = ripple.animate(
      [
        { clipPath: `circle(${endRadius}px at ${x}px ${y}px)` },
        { clipPath: `circle(0px at ${x}px ${y}px)` },
      ],
      { duration: 500, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' }
    );
    anim.onfinish = () => ripple.remove();
  }
}
