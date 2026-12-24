import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { StageOverlayService } from '../../../core/dialog/stage-overlay.service';
import { AuthResponse, BackendAuthService } from '../../../core/services/backend-auth.service';
import { StorageService } from '../../../core/services/storage.service';
import { ThemeOption, ThemeService } from '../../../core/theme/theme.service';
import { M3ButtonComponent } from '../../../shared/components/button/button.component';
import { M3ChipComponent } from '../../../shared/components/chip/chip.component';
import { M3DialogComponent } from '../../../shared/components/dialog/dialog.component';
import {
  M3_COOKIE4_PATH,
  M3_COOKIE9_PATH,
  M3_SOFT_BURST_PATH,
  M3_SUNNY_PATH,
  M3LoadingIndicatorComponent,
} from '../../../shared/components/progress/loading-indicator.component';
import { M3TextFieldComponent } from '../../../shared/components/text-field/text-field.component';

export interface RecentTerminalAccount {
  readonly nombre: string;
  readonly email: string;
  readonly rol: string;
}

const RECENT_ACCOUNTS_KEY = 'recent_terminal_accounts';
const MAX_RECENT_ACCOUNTS = 3;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SUCCESS_NAV_DELAY_MS = 280;

/** Uniform 180-segment M3 Expressive polygon paths that morph smoothly via CSS `d: path(...)`. */
const BRAND_MORPH_SHAPES: readonly string[] = [
  M3_SOFT_BURST_PATH,
  M3_COOKIE9_PATH,
  M3_SUNNY_PATH,
  M3_COOKIE4_PATH,
];

export function resolveTimeGreeting(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Buenos días';
  if (hour >= 12 && hour < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

function formatTerminalClock(now: Date): string {
  const time = new Intl.DateTimeFormat('es-PE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
  const date = new Intl.DateTimeFormat('es-PE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(now);
  return `${time} · ${date.replace(/\.$/, '')}`;
}

@Component({
  selector: 'app-login-page',
  standalone: true,
  imports: [
    M3ButtonComponent,
    M3ChipComponent,
    M3DialogComponent,
    M3LoadingIndicatorComponent,
    M3TextFieldComponent,
  ],
  templateUrl: './login-page.component.html',
  styleUrl: './login-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginPageComponent {
  private readonly backendAuthService = inject(BackendAuthService);
  private readonly router = inject(Router);
  private readonly storage = inject(StorageService);
  private readonly stageOverlay = inject(StageOverlayService);
  private readonly appRef = inject(ApplicationRef);
  private readonly destroyRef = inject(DestroyRef);
  readonly themeService = inject(ThemeService);

  private readonly passwordField = viewChild<M3TextFieldComponent>('passwordField');
  private navTimer: ReturnType<typeof setTimeout> | null = null;

  readonly email = signal<string>('');
  readonly password = signal<string>('');
  readonly emailError = signal<string | null>(null);
  readonly passwordError = signal<string | null>(null);
  readonly error = signal<string>('');
  readonly isLoggingIn = signal(false);
  readonly loginSuccess = signal(false);
  readonly capsLockOn = signal(false);
  readonly paletteOpen = signal(false);
  readonly accessHelpOpen = signal(false);
  readonly accessHelpTransitioning = signal(false);
  readonly brandShapeIndex = signal(0);
  readonly brandRotationDeg = signal(0);
  readonly recentAccounts = signal<RecentTerminalAccount[]>(this.loadRecentAccounts());

  private readonly now = signal<Date>(new Date());

  readonly greeting = computed(() => resolveTimeGreeting(this.now().getHours()));
  readonly terminalClock = computed(() => formatTerminalClock(this.now()));

  readonly activeBrandPath = computed(
    () => BRAND_MORPH_SHAPES[this.brandShapeIndex() % BRAND_MORPH_SHAPES.length]
  );

  readonly brandShapeTransform = computed(() => `rotate(${this.brandRotationDeg()}deg)`);

  constructor() {
    const clockInterval = setInterval(() => this.now.set(new Date()), 30_000);
    this.destroyRef.onDestroy(() => {
      clearInterval(clockInterval);
      if (this.navTimer !== null) {
        clearTimeout(this.navTimer);
      }
    });
  }

  onEmailChange(value: string): void {
    this.email.set(value);
    if (this.emailError()) this.emailError.set(null);
    if (this.error()) this.error.set('');
  }

  onPasswordChange(value: string): void {
    this.password.set(value);
    if (this.passwordError()) this.passwordError.set(null);
    if (this.error()) this.error.set('');
  }

  onPasswordKeyEvent(event: KeyboardEvent): void {
    if (typeof event.getModifierState === 'function') {
      this.capsLockOn.set(event.getModifierState('CapsLock'));
    }
  }

  selectRecentAccount(account: RecentTerminalAccount): void {
    this.email.set(account.email);
    this.emailError.set(null);
    this.error.set('');
    this.passwordField()?.focus();
  }

  removeRecentAccount(email: string): void {
    const normalized = email.trim().toLowerCase();
    const updated = this.recentAccounts().filter(
      (acc) => acc.email.trim().toLowerCase() !== normalized
    );
    this.recentAccounts.set(updated);
    this.storage.set(RECENT_ACCOUNTS_KEY, updated);
  }

  cycleBrandShape(): void {
    this.brandShapeIndex.update((i) => (i + 1) % BRAND_MORPH_SHAPES.length);
    this.brandRotationDeg.update((deg) => deg + 45);
  }

  togglePalette(): void {
    this.paletteOpen.update((open) => !open);
  }

  selectThemePreset(preset: ThemeOption): void {
    this.themeService.applyThemePreset(preset);
    this.cycleBrandShape();
  }

  isActivePreset(preset: ThemeOption): boolean {
    return (
      this.themeService.currentHue() === preset.hue &&
      Math.abs(this.themeService.seedChroma() - preset.chroma) < 0.005
    );
  }

  openAccessHelp(): void {
    if (this.accessHelpOpen()) return;
    this.accessHelpTransitioning.set(true);
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.accessHelpOpen.set(true),
      () => this.accessHelpTransitioning.set(false)
    );
  }

  closeAccessHelp(): void {
    if (!this.accessHelpOpen()) return;
    this.accessHelpTransitioning.set(true);
    this.appRef.tick();

    this.stageOverlay.runViewTransition(
      () => this.accessHelpOpen.set(false),
      () => this.accessHelpTransitioning.set(false),
      { isExiting: true }
    );
  }

  onSubmit(event: Event): void {
    event.preventDefault();
    this.login();
  }

  login(): void {
    if (this.isLoggingIn() || this.loginSuccess()) return;

    this.error.set('');
    this.emailError.set(null);
    this.passwordError.set(null);

    const normalizedEmail = this.email().trim();
    const rawPassword = this.password();

    let hasError = false;
    if (!normalizedEmail) {
      this.emailError.set('Ingresa tu correo electrónico.');
      hasError = true;
    } else if (!EMAIL_PATTERN.test(normalizedEmail)) {
      this.emailError.set('Ingresa un correo electrónico válido.');
      hasError = true;
    }

    if (!rawPassword.trim()) {
      this.passwordError.set('Ingresa tu contraseña.');
      hasError = true;
    }

    if (hasError) {
      return;
    }

    this.isLoggingIn.set(true);

    this.backendAuthService.login({ email: normalizedEmail, password: rawPassword }).subscribe({
      next: (authResponse) => {
        this.rememberTerminalAccount(authResponse, normalizedEmail);
        this.isLoggingIn.set(false);
        this.loginSuccess.set(true);
        this.navTimer = setTimeout(() => {
          this.router.navigate(['/']);
        }, SUCCESS_NAV_DELAY_MS);
      },
      error: (err) => {
        console.error('Error de autenticación', err);
        this.isLoggingIn.set(false);
        this.error.set('Credenciales incorrectas o problema de conexión con el servidor.');
      },
    });
  }

  private loadRecentAccounts(): RecentTerminalAccount[] {
    const stored = this.storage.get<unknown>(RECENT_ACCOUNTS_KEY);
    if (!Array.isArray(stored)) return [];
    return stored
      .filter(
        (item): item is RecentTerminalAccount =>
          !!item &&
          typeof item === 'object' &&
          typeof (item as RecentTerminalAccount).email === 'string' &&
          typeof (item as RecentTerminalAccount).nombre === 'string'
      )
      .slice(0, MAX_RECENT_ACCOUNTS);
  }

  private rememberTerminalAccount(
    response: AuthResponse | null | undefined,
    fallbackEmail: string
  ): void {
    const email = (response?.email || fallbackEmail).trim();
    const nombre = (response?.nombre || email.split('@')[0] || 'Usuario').trim();
    const rol = (response?.rol || 'VENDEDOR').trim();
    if (!email) return;

    const normalized = email.toLowerCase();
    const next: RecentTerminalAccount[] = [
      { nombre, email, rol },
      ...this.recentAccounts().filter((acc) => acc.email.trim().toLowerCase() !== normalized),
    ].slice(0, MAX_RECENT_ACCOUNTS);

    this.recentAccounts.set(next);
    this.storage.set(RECENT_ACCOUNTS_KEY, next);
  }
}
