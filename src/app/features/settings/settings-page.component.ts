import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  HostListener,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { CommonModule, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { UiPageHeaderComponent } from '../../shared/ui/ui-page-header/ui-page-header.component';
import { M3ButtonComponent } from '../../shared/components/button/button.component';
import {
  M3ButtonGroupComponent,
  M3ButtonGroupOption,
} from '../../shared/components/button/button-group.component';
import { M3TextFieldComponent } from '../../shared/components/text-field/text-field.component';
import { M3SwitchComponent } from '../../shared/components/switch/switch.component';
import { M3SliderComponent } from '../../shared/components/slider/slider.component';
import { M3TabsComponent, M3TabItem } from '../../shared/components/tabs/tabs.component';
import { M3LoadingIndicatorComponent } from '../../shared/components/progress/loading-indicator.component';
import { StageOverlayService } from '../../core/dialog/stage-overlay.service';
import { ContrastLevel, MotionScheme, ThemeOption, ThemeService } from '../../core/theme/theme.service';
import { ToastService } from '../../core/services/toast.service';
import { SettingsService, BusinessConfig } from '../../core/services/settings.service';
import {
  DEFAULT_BUSINESS_CONFIG,
  SettingsSection,
  computeFiscalPreview,
  extractSettingsErrorMessage,
  hasSettingsChanged,
  normalizeBusinessConfig,
  sanitizeSettingsPayload,
  validateSettingsForm,
} from './domain/settings.rules';

const SETTINGS_TABS: M3TabItem[] = [
  { id: 'business', label: 'Tienda y Caja', icon: 'store' },
  { id: 'appearance', label: 'Apariencia', icon: 'palette' },
];

const CONTRAST_OPTIONS: M3ButtonGroupOption[] = [
  { id: 'standard', label: 'Estándar', icon: 'contrast' },
  { id: 'medium', label: 'Medio', icon: 'tonality' },
  { id: 'high', label: 'Alto (AAA)', icon: 'visibility' },
];

const MOTION_OPTIONS: M3ButtonGroupOption[] = [
  { id: 'expressive', label: 'Expresivo (Spring)', icon: 'animation' },
  { id: 'standard', label: 'Estándar (Sutil)', icon: 'speed' },
];

@Component({
  selector: 'app-settings-page',
  standalone: true,
  imports: [
    CommonModule,
    DecimalPipe,
    FormsModule,
    UiPageHeaderComponent,
    M3ButtonComponent,
    M3ButtonGroupComponent,
    M3TextFieldComponent,
    M3SwitchComponent,
    M3SliderComponent,
    M3TabsComponent,
    M3LoadingIndicatorComponent,
  ],
  templateUrl: './settings-page.component.html',
  styleUrl: './settings-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsPageComponent {
  readonly themeService = inject(ThemeService);
  readonly settingsService = inject(SettingsService);
  private readonly toast = inject(ToastService);
  private readonly stageOverlay = inject(StageOverlayService);
  private readonly appRef = inject(ApplicationRef);

  readonly tabs = SETTINGS_TABS;
  readonly contrastGroupOptions = CONTRAST_OPTIONS;
  readonly motionGroupOptions = MOTION_OPTIONS;
  readonly taxPresets = [
    { value: 0, label: '0% Exonerado' },
    { value: 10, label: '10% MYPE' },
    { value: 18, label: '18% General' },
  ] as const;
  readonly stockPresets = [3, 5, 10, 15] as const;

  readonly activeTab = signal<SettingsSection>('business');
  readonly activeStageVt = signal<'settings-stage' | null>(null);
  readonly isSaving = signal<boolean>(false);
  readonly isReloading = signal<boolean>(false);
  readonly saveError = signal<string | null>(null);
  readonly morphPreviewActive = signal<boolean>(false);

  readonly form = signal<BusinessConfig>({ ...DEFAULT_BUSINESS_CONFIG });

  readonly validation = computed(() => validateSettingsForm(this.form()));

  readonly isPersistentTab = computed(() => this.activeTab() !== 'appearance');

  readonly hasUnsavedChanges = computed(() =>
    hasSettingsChanged(this.form(), this.settingsService.config())
  );

  readonly fiscalPreview = computed(() =>
    computeFiscalPreview(this.form().taxPercent, 'PEN', 100)
  );

  readonly ticketPreviewSubtotal = computed(() =>
    computeFiscalPreview(this.form().taxPercent, 'PEN', 149)
  );

  readonly headerSubtitle = computed(() => {
    const f = this.form();
    const name = (f.businessName || '').trim() || 'DenRaf';
    return `${name} · Soles (S/) · IGV ${f.taxPercent ?? 18}% · Stock mín. ${f.lowStockThreshold ?? 5} u.`;
  });

  readonly configuredQrCount = computed(() => {
    const f = this.form();
    let count = 0;
    if (f.yapeQrUrl?.trim() || f.yapePhone?.trim()) count++;
    if (f.plinQrUrl?.trim() || f.plinPhone?.trim()) count++;
    return count;
  });

  readonly chromaPercent = computed(() => Math.round(this.themeService.seedChroma() * 100));

  constructor() {
    effect(() => {
      const config = this.settingsService.config();
      if (config) {
        this.form.set(normalizeBusinessConfig(config));
      }
    });
  }

  @HostListener('window:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      if (this.isPersistentTab() && this.hasUnsavedChanges()) {
        event.preventDefault();
        void this.saveSettings();
      }
    }
  }

  onTabChange(tabId: string): void {
    const next = tabId as SettingsSection;
    if (this.activeTab() === next) return;
    this.activeStageVt.set('settings-stage');
    this.appRef.tick();
    this.stageOverlay.runViewTransition(
      () => this.activeTab.set(next),
      () => this.activeStageVt.set(null),
      { rootClass: 'vt-view-switch' }
    );
  }

  updateField<K extends keyof BusinessConfig>(field: K, value: BusinessConfig[K]): void {
    this.saveError.set(null);
    this.form.update((f) => ({ ...f, [field]: value }));
  }

  updateNumberField<K extends keyof BusinessConfig>(field: K, value: string | number): void {
    this.saveError.set(null);
    const parsed = Number(value);
    this.form.update((f) => ({ ...f, [field]: Number.isFinite(parsed) ? parsed : 0 }));
  }

  discardChanges(): void {
    const saved = this.settingsService.config();
    if (saved) {
      this.form.set(normalizeBusinessConfig(saved));
      this.saveError.set(null);
      this.toast.info('Cambios descartados');
    }
  }

  async reloadFromServer(): Promise<void> {
    this.isReloading.set(true);
    try {
      await firstValueFrom(this.settingsService.loadConfig());
      this.saveError.set(null);
    } finally {
      this.isReloading.set(false);
    }
  }

  async saveSettings(): Promise<void> {
    if (this.isSaving()) return;

    const check = this.validation();
    if (!check.valid) {
      this.saveError.set(check.firstMessage);
      this.toast.error(check.firstMessage || 'Revisa los campos antes de guardar.');
      return;
    }

    this.saveError.set(null);
    this.isSaving.set(true);

    try {
      const payload = sanitizeSettingsPayload(this.form());
      const updated = await firstValueFrom(this.settingsService.updateConfig(payload));
      this.form.set(normalizeBusinessConfig(updated));
      this.toast.success('Ajustes guardados y sincronizados');
    } catch (err) {
      const msg = extractSettingsErrorMessage(
        err,
        'No se pudieron guardar los ajustes. Verifica tu conexión.'
      );
      this.saveError.set(msg);
      this.toast.error(msg);
    } finally {
      this.isSaving.set(false);
    }
  }

  // --- Appearance Studio (Live Local Preferences) ---
  selectDarkMode(isDark: boolean, event?: Event): void {
    this.themeService.setDarkMode(isDark, event instanceof MouseEvent ? event : undefined);
  }

  onContrastChange(selected: string[]): void {
    const level = selected[0] as ContrastLevel | undefined;
    if (level === 'standard' || level === 'medium' || level === 'high') {
      this.themeService.setContrastLevel(level);
    }
  }

  onMotionChange(selected: string[]): void {
    const scheme = selected[0] as MotionScheme | undefined;
    if (scheme === 'expressive' || scheme === 'standard') {
      this.themeService.setMotionScheme(scheme);
    }
  }

  onHueChange(hue: number): void {
    this.themeService.setThemeHue(hue);
  }

  onChromaPercentChange(percent: number): void {
    this.themeService.setSeedChroma(percent / 100);
  }

  isActivePreset(preset: ThemeOption): boolean {
    return (
      this.themeService.currentHue() === preset.hue &&
      Math.abs(this.themeService.seedChroma() - preset.chroma) < 0.005
    );
  }
}
