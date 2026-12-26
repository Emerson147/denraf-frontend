import { describe, it, expect } from 'vitest';
import { BusinessConfig } from '../../../core/services/settings.service';
import {
  computeFiscalPreview,
  hasSettingsChanged,
  isValidOptionalHttpUrl,
  sanitizeSettingsPayload,
  validateSettingsForm,
} from './settings.rules';

const baseConfig: BusinessConfig = {
  businessName: 'Importaciones DenRaf',
  ruc: '20123456789',
  address: 'Jr. La Moda 123',
  phone: '+51 987 654 321',
  currency: 'PEN',
  taxPercent: 18,
  ticketFooterMessage: 'Gracias por tu compra',
  logoUrl: 'https://cdn.denraf.pe/logo.png',
  ticketPrinter: '',
  autoPrint: false,
  emailNotifications: false,
  lowStockAlerts: true,
  lowStockThreshold: 5,
  allowNegativeStock: false,
  exchangeRateUSD: 3.75,
  exchangeRateEUR: 4.1,
  yapeQrUrl: 'https://cdn.denraf.pe/yape.png',
  plinQrUrl: '',
  yapePhone: '+51 999 888 777',
  plinPhone: '',
  moduleSizes: true,
  moduleColors: true,
  moduleBrand: true,
  moduleExpiration: false,
  moduleSerial: false,
  moduleWarranty: false,
};

describe('settings.rules', () => {
  it('validates optional HTTP/HTTPS URLs and rejects unsafe schemes', () => {
    expect(isValidOptionalHttpUrl('')).toBe(true);
    expect(isValidOptionalHttpUrl('https://cdn.denraf.pe/qr.png')).toBe(true);
    expect(isValidOptionalHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isValidOptionalHttpUrl('ftp://invalid.com/logo.png')).toBe(false);
  });

  it('computes IGV-inclusive fiscal breakdown accurately including 0% tax', () => {
    const standard = computeFiscalPreview(18, 'PEN', 118);
    expect(standard.subtotal).toBe(100);
    expect(standard.tax).toBe(18);
    expect(standard.currencySymbol).toBe('S/');

    const exempt = computeFiscalPreview(0, 'USD', 100);
    expect(exempt.subtotal).toBe(100);
    expect(exempt.tax).toBe(0);
    expect(exempt.currencySymbol).toBe('$');
  });

  it('validates required businessName, IGV bounds, URLs, and lowStockThreshold', () => {
    expect(validateSettingsForm(baseConfig).valid).toBe(true);

    const invalid = validateSettingsForm({
      ...baseConfig,
      businessName: '   ',
      taxPercent: 120,
      logoUrl: 'notaurl',
      lowStockThreshold: -2,
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.businessName).toBeDefined();
    expect(invalid.errors.taxPercent).toBeDefined();
    expect(invalid.errors.logoUrl).toBeDefined();
    expect(invalid.errors.lowStockThreshold).toBeDefined();
  });

  it('detects unsaved changes cleanly and sanitizes payload before PUT /api/settings', () => {
    expect(hasSettingsChanged({ ...baseConfig }, baseConfig)).toBe(false);
    expect(hasSettingsChanged({ ...baseConfig, taxPercent: 0 }, baseConfig)).toBe(true);

    const sanitized = sanitizeSettingsPayload({
      ...baseConfig,
      businessName: '  DenRaf Atelier  ',
      lowStockThreshold: 4.6,
    });
    expect(sanitized.businessName).toBe('DenRaf Atelier');
    expect(sanitized.lowStockThreshold).toBe(5);
  });
});
