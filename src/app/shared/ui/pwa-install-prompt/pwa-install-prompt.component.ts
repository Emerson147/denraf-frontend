import { ChangeDetectionStrategy, Component, OnInit, signal } from '@angular/core';
import { M3ButtonComponent } from '../../components/button/button.component';

@Component({
  selector: 'app-pwa-install-prompt',
  standalone: true,
  imports: [M3ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (showPrompt()) {
      <aside
        aria-label="Instalar aplicación DenRaf"
        class="fixed bottom-20 md:bottom-5 left-4 right-4 md:left-auto md:right-5 md:w-[360px] z-50 m3-anim-item-in"
      >
        <div class="rounded-m3-xl bg-surface-high border border-outline-sub/80 shadow-m3-level3 p-4 flex items-start gap-3.5">
          <div class="h-10 w-10 rounded-m3-md bg-primary-box text-on-primary-box grid place-items-center shrink-0">
            <span class="material-symbols-rounded text-xl" aria-hidden="true">install_desktop</span>
          </div>

          <div class="flex-1 min-w-0 space-y-2.5">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <h3 class="text-title-sm-emphasized text-main leading-tight">Instalar DenRaf</h3>
                <p class="text-body-sm text-muted mt-0.5 leading-snug">
                  Acceso directo desde el escritorio con soporte sin conexión.
                </p>
              </div>
              <button
                type="button"
                (click)="dismissPrompt()"
                aria-label="Cerrar sugerencia de instalación"
                class="h-7 w-7 rounded-full grid place-items-center text-muted hover:text-main hover:bg-surface state-layer focus-ring-m3 shrink-0 cursor-pointer"
              >
                <span class="material-symbols-rounded text-base" aria-hidden="true">close</span>
              </button>
            </div>

            <div class="flex items-center justify-end gap-2">
              <m3-button variant="text" size="sm" (action)="dismissPrompt()">
                Ahora no
              </m3-button>
              <m3-button variant="filled" size="sm" icon="download" [morph]="true" (action)="installPWA()">
                Instalar
              </m3-button>
            </div>
          </div>
        </div>
      </aside>
    }
  `,
})
export class PwaInstallPromptComponent implements OnInit {
  readonly showPrompt = signal(false);
  private deferredPrompt: any = null;

  ngOnInit(): void {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredPrompt = e;

      const dismissedUntil = Number(localStorage.getItem('pwa-prompt-dismissed') || '0');
      if (!Number.isFinite(dismissedUntil) || Date.now() > dismissedUntil) {
        setTimeout(() => {
          this.showPrompt.set(true);
        }, 5000);
      }
    });

    window.addEventListener('appinstalled', () => {
      this.showPrompt.set(false);
      this.deferredPrompt = null;
    });
  }

  async installPWA(): Promise<void> {
    if (!this.deferredPrompt) return;
    this.deferredPrompt.prompt();
    await this.deferredPrompt.userChoice;
    this.deferredPrompt = null;
    this.showPrompt.set(false);
  }

  dismissPrompt(): void {
    this.showPrompt.set(false);
    const dismissedUntil = Date.now() + 7 * 24 * 60 * 60 * 1000;
    localStorage.setItem('pwa-prompt-dismissed', dismissedUntil.toString());
  }
}
