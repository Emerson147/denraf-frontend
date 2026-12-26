import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { SettingsPageComponent } from './settings-page.component';
import { BusinessConfig, SettingsService } from '../../core/services/settings.service';
import { ToastService } from '../../core/services/toast.service';
import { ThemeService } from '../../core/theme/theme.service';

describe('SettingsPageComponent', () => {
  let fixture: ComponentFixture<SettingsPageComponent>;
  let component: SettingsPageComponent;

  const initialConfig: BusinessConfig = {
    businessName: 'Importaciones DenRaf',
    ruc: '20123456789',
    address: 'Jr. La Moda 123',
    phone: '+51 987 654 321',
    currency: 'PEN',
    taxPercent: 18,
    ticketFooterMessage: 'Gracias por su compra',
    logoUrl: '',
    ticketPrinter: '',
    autoPrint: false,
    emailNotifications: false,
    lowStockAlerts: true,
    lowStockThreshold: 5,
    allowNegativeStock: false,
    exchangeRateUSD: 3.75,
    exchangeRateEUR: 4.1,
    yapeQrUrl: '',
    plinQrUrl: '',
    yapePhone: '+51 999 000 111',
    plinPhone: '',
    moduleSizes: true,
    moduleColors: true,
    moduleBrand: true,
    moduleExpiration: false,
    moduleSerial: false,
    moduleWarranty: false,
  };

  let settingsMock: {
    config: ReturnType<typeof signal<BusinessConfig | null>>;
    loadConfig: ReturnType<typeof vi.fn>;
    updateConfig: ReturnType<typeof vi.fn>;
  };

  let toastMock: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    const cfgSignal = signal<BusinessConfig | null>({ ...initialConfig });
    settingsMock = {
      config: cfgSignal,
      loadConfig: vi.fn().mockReturnValue(of({ ...initialConfig })),
      updateConfig: vi.fn().mockImplementation((payload: BusinessConfig) => {
        cfgSignal.set(payload);
        return of(payload);
      }),
    };

    toastMock = {
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
    };

    const themeMock = {
      darkMode: signal(false),
      currentHue: signal(250),
      seedChroma: signal(0.16),
      contrastLevel: signal('standard' as const),
      motionScheme: signal('expressive' as const),
      themes: [{ name: 'Indigo', hue: 250, chroma: 0.16, preview: '#4f46e5' }],
      setDarkMode: vi.fn(),
      setContrastLevel: vi.fn(),
      setMotionScheme: vi.fn(),
      setThemeHue: vi.fn(),
      setSeedChroma: vi.fn(),
      applyThemePreset: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [SettingsPageComponent],
      providers: [
        { provide: SettingsService, useValue: settingsMock },
        { provide: ToastService, useValue: toastMock },
        { provide: ThemeService, useValue: themeMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('tracks dirty state, supports 0% IGV live preview, and persists sanitized settings', async () => {
    expect(component.hasUnsavedChanges()).toBe(false);
    expect(component.configuredQrCount()).toBe(1);

    component.updateField('taxPercent', 0);
    component.updateField('businessName', '  DenRaf Atelier  ');
    expect(component.hasUnsavedChanges()).toBe(true);
    expect(component.fiscalPreview().tax).toBe(0);

    await component.saveSettings();
    expect(settingsMock.updateConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        businessName: 'DenRaf Atelier',
        taxPercent: 0,
      })
    );
    expect(toastMock.success).toHaveBeenCalled();
    expect(component.hasUnsavedChanges()).toBe(false);
  });

  it('blocks saving invalid URLs and supports discarding changes', async () => {
    component.updateField('logoUrl', 'javascript:alert(1)');
    await component.saveSettings();

    expect(settingsMock.updateConfig).not.toHaveBeenCalled();
    expect(component.saveError()).toContain('http://');

    component.discardChanges();
    expect(component.form().logoUrl).toBe('');
    expect(component.hasUnsavedChanges()).toBe(false);
  });

  it('hides server persistence controls when switching to Appearance studio', () => {
    expect(component.isPersistentTab()).toBe(true);
    component.onTabChange('appearance');
    expect(component.isPersistentTab()).toBe(false);
  });

  it('hydrates safely when backend returns null nullable columns without crashing template rendering', () => {
    settingsMock.config.set({
      ...initialConfig,
      ruc: null as unknown as string,
      address: null as unknown as string,
      phone: null as unknown as string,
      logoUrl: null as unknown as string,
      ticketFooterMessage: null as unknown as string,
      yapeQrUrl: null as unknown as string,
      plinQrUrl: null as unknown as string,
    });
    fixture.detectChanges();

    expect(component.form().ruc).toBe('');
    expect(component.form().address).toBe('');
    expect(component.hasUnsavedChanges()).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('RUC 20123456789');
  });
});
