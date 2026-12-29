import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject } from '@angular/core';
import {
  ActivatedRouteSnapshot,
  GuardsCheckEnd,
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  Router,
  ViewTransitionInfo,
} from '@angular/router';

export type RouteTransitionDirection = 'forward' | 'backward' | 'top-level' | 'auth-boundary';

const ROUTE_VT_CLASSES = [
  'vt-route-nav',
  'vt-nav-forward',
  'vt-nav-backward',
  'vt-nav-top-level',
] as const;

/** Ordered sibling routes that move along a Shared-Axis X (Forward / Backward). */
export const SEQUENTIAL_ROUTE_GROUPS: readonly (readonly string[])[] = [
  ['inventario/productos', 'inventario/analisis', 'inventario/compras'],
];

const cleanPath = (url: string): string => url.split(/[?#]/)[0].replace(/^\/+|\/+$/g, '');

const snapshotPath = (snapshot: ActivatedRouteSnapshot): string => {
  const segments: string[] = [];
  for (
    let current: ActivatedRouteSnapshot | null = snapshot.root ?? snapshot;
    current;
    current = current.firstChild
  ) {
    for (const seg of current.url) {
      if (seg.path) segments.push(seg.path);
    }
  }
  return segments.join('/');
};

export function classifyRouteDirection(fromUrl: string, toUrl: string): RouteTransitionDirection {
  const from = cleanPath(fromUrl);
  const to = cleanPath(toUrl);

  if (from === 'login' || to === 'login') {
    return 'auth-boundary';
  }

  for (const group of SEQUENTIAL_ROUTE_GROUPS) {
    const fromIdx = group.indexOf(from);
    const toIdx = group.indexOf(to);
    if (fromIdx !== -1 && toIdx !== -1 && fromIdx !== toIdx) {
      return toIdx > fromIdx ? 'forward' : 'backward';
    }
  }

  return 'top-level';
}

/**
 * Coordinates isolated `#route-stage` View Transitions so Navigation Chrome
 * (Rail/Drawer and Bottom Bar) stays pinned and interactive while only the
 * active route content animates using M3 Fade Through or Shared-Axis X.
 */
@Injectable()
export class RouteTransitionCoordinator {
  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  private booted = false;
  private preparedNavId: number | null = null;
  private transitionActive = false;
  private transitionRunId = 0;

  init(): void {
    const rootEl = this.doc.documentElement;
    const sub = this.router.events.subscribe((event) => {
      if (!rootEl) return;

      if (event instanceof GuardsCheckEnd) {
        if (!event.shouldActivate || !this.booted || !this.canTransition()) return;
        const from = cleanPath(this.router.url);
        const to = cleanPath(event.urlAfterRedirects);
        if (from === to) {
          this.reset(rootEl);
          return;
        }
        const direction = classifyRouteDirection(from, to);
        if (direction === 'auth-boundary') {
          this.reset(rootEl);
          return;
        }
        this.preparedNavId = event.id;
        this.transitionActive = false;
        this.mark(rootEl, direction);
        return;
      }

      if (event instanceof NavigationEnd) {
        this.booted = true;
        if (this.preparedNavId === event.id) {
          if (!this.transitionActive) rootEl.classList.remove(...ROUTE_VT_CLASSES);
          this.preparedNavId = null;
        }
        return;
      }

      if (
        (event instanceof NavigationCancel ||
          event instanceof NavigationError ||
          event instanceof NavigationSkipped) &&
        this.preparedNavId === event.id
      ) {
        this.reset(rootEl);
      }
    });

    this.destroyRef.onDestroy(() => {
      sub.unsubscribe();
      rootEl?.classList.remove(...ROUTE_VT_CLASSES);
    });
  }

  onViewTransitionCreated(info: ViewTransitionInfo): void {
    const rootEl = this.doc.documentElement;
    if (!rootEl) return;

    const from = snapshotPath(info.from);
    const to = snapshotPath(info.to);
    if (from === to) {
      this.reset(rootEl);
      info.transition.skipTransition?.();
      return;
    }

    const direction = classifyRouteDirection(from, to);
    if (direction === 'auth-boundary') {
      // Login sits outside MainLayout (#route-stage does not exist on both sides):
      // allow standard root crossfade without isolating #route-stage.
      this.reset(rootEl);
      return;
    }

    const runId = ++this.transitionRunId;
    this.transitionActive = true;
    if (this.canTransition()) {
      this.mark(rootEl, direction);
      const vt = info.transition as ViewTransition & { types?: Set<string> };
      vt.types?.add('route-nav');
      vt.types?.add(direction);
    }

    info.transition.finished
      ?.finally(() => {
        if (this.transitionRunId !== runId) return;
        this.transitionActive = false;
        rootEl.classList.remove(...ROUTE_VT_CLASSES);
      })
      .catch(() => {});
  }

  private canTransition(): boolean {
    const hasApi =
      typeof (this.doc as unknown as { startViewTransition?: unknown }).startViewTransition ===
      'function';
    return (
      hasApi &&
      !this.doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    );
  }

  private mark(rootEl: HTMLElement, direction: Exclude<RouteTransitionDirection, 'auth-boundary'>): void {
    rootEl.classList.remove(...ROUTE_VT_CLASSES);
    rootEl.classList.add('vt-route-nav', `vt-nav-${direction}`);
  }

  private reset(rootEl: HTMLElement): void {
    this.preparedNavId = null;
    this.transitionActive = false;
    rootEl.classList.remove(...ROUTE_VT_CLASSES);
  }
}
