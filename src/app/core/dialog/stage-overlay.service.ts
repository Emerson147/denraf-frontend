import { DOCUMENT } from '@angular/common';
import { ApplicationRef, Injector, TemplateRef, inject, Injectable, signal } from '@angular/core';

export interface ViewTransitionOptions {
  readonly isExiting?: boolean;
  readonly rootClass?: string;
}

@Injectable({
  providedIn: 'root'
})
export class StageOverlayService {
  private readonly document = inject(DOCUMENT);
  private readonly appRef = inject(ApplicationRef);
  private transitionRunId = 0;
  private activeRootClasses: string[] = [];
  private activeCleanup: (() => void) | null = null;

  readonly isOverlayOpen = signal<boolean>(false);
  readonly hasExternalHost = signal<boolean>(false);
  readonly overlayTemplate = signal<TemplateRef<unknown> | null>(null);
  readonly overlayInjector = signal<Injector | null>(null);

  registerHost(): void {
    this.hasExternalHost.set(true);
  }

  unregisterHost(): void {
    this.hasExternalHost.set(false);
    this.overlayTemplate.set(null);
    this.overlayInjector.set(null);
    this.isOverlayOpen.set(false);
  }

  mountOverlayTemplate(template: TemplateRef<unknown>, injector: Injector): void {
    this.overlayTemplate.set(template);
    this.overlayInjector.set(injector);
  }

  unmountOverlayTemplate(template: TemplateRef<unknown>): void {
    if (this.overlayTemplate() === template) {
      this.overlayTemplate.set(null);
      this.overlayInjector.set(null);
    }
    this.isOverlayOpen.set(false);
  }

  setOverlayOpen(open: boolean): void {
    this.isOverlayOpen.set(open);
  }

  hasViewTransitions(): boolean {
    const doc = this.document as unknown as { startViewTransition?: unknown };
    return typeof doc?.startViewTransition === 'function';
  }

  private prefersReducedMotion(): boolean {
    return !!this.document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  }

  runViewTransition(
    update: () => void,
    cleanup?: () => void,
    options: ViewTransitionOptions = {}
  ): void {
    const doc = this.document as unknown as {
      startViewTransition?: (cb: () => void) => { finished?: Promise<unknown> };
      documentElement?: HTMLElement;
    };

    if (typeof doc?.startViewTransition === 'function' && !this.prefersReducedMotion()) {
      const rootEl = doc.documentElement;
      const runId = ++this.transitionRunId;

      if (this.activeCleanup) {
        const previousCleanup = this.activeCleanup;
        this.activeCleanup = null;
        previousCleanup();
      }

      if (this.activeRootClasses.length > 0) {
        rootEl?.classList.remove(...this.activeRootClasses);
      }

      const classes = ['vt-running'];
      if (options.rootClass) classes.push(options.rootClass);
      if (options.isExiting) classes.push('vt-exiting');
      this.activeRootClasses = classes;
      this.activeCleanup = cleanup ?? null;

      rootEl?.classList.add(...classes);
      const transition = doc.startViewTransition(() => {
        update();
        this.appRef.tick();
      });

      const finalize = () => {
        if (this.transitionRunId !== runId) return;
        rootEl?.classList.remove(...this.activeRootClasses);
        this.activeRootClasses = [];
        const currentCleanup = this.activeCleanup;
        this.activeCleanup = null;
        currentCleanup?.();
        this.appRef.tick();
      };

      if (transition?.finished) {
        transition.finished.finally(finalize).catch(() => {});
      } else {
        finalize();
      }
      return;
    }

    update();
    this.appRef.tick();
    cleanup?.();
  }
}

