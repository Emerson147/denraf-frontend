import { BusinessConfig } from '../../../core/services/settings.service';

export type SettingsSection = 'business' | 'appearance';

export interface SettingsValidationResult {
  readonly valid: boolean;
  readonly errors: Partial<Record<keyof BusinessConfig, string>>;
  readonly firstMessage: string | null;
}

export interface FiscalPreview {
  readonly sampleTotal: number;
  readonly taxPercent: number;
  readonly subtotal: number;
  readonly tax: number;
  readonly currencySymbol: string;
}

const HTTP_URL_PATTERN = /^https?:\/\/\S+$/i;

export function isValidOptionalHttpUrl(raw: string | null | undefined): boolean {
  const clean = (raw || '').trim();
  if (!clean) return true;
  return HTTP_URL_PATTERN.test(clean);
}

export function currencyToSymbol(currency: string | null | undefined): string {
  switch ((currency || 'PEN').toUpperCase()) {
    case 'USD':
      return '$';
    case 'EUR':
      return '€';
    default:
      return 'S/';
  }
}

export function computeFiscalPreview(
  taxPercent: number,
  currency: string,
  sampleTotal = 100
): FiscalPreview {
  const safeTax = Number.isFinite(taxPercent) ? Math.min(100, Math.max(0, taxPercent)) : 18;
  const rate = safeTax / 100;
  const subtotal = rate > 0 ? Math.round((sampleTotal / (1 + rate)) * 100) / 100 : sampleTotal;
  const tax = Math.round((sampleTotal - subtotal) * 100) / 100;

  return {
    sampleTotal,
    taxPercent: safeTax,
    subtotal,
    tax,
    currencySymbol: currencyToSymbol(currency),
  };
}

export function validateSettingsForm(draft: BusinessConfig): SettingsValidationResult {
  const errors: Partial<Record<keyof BusinessConfig, string>> = {};

  if (!draft.businessName?.trim()) {
    errors.businessName = 'El nombre comercial es obligatorio.';
  } else if (draft.businessName.trim().length > 150) {
    errors.businessName = 'El nombre comercial no puede exceder 150 caracteres.';
  }

  if ((draft.ruc || '').trim().length > 30) {
    errors.ruc = 'El RUC no puede exceder 30 caracteres.';
  }

  if ((draft.address || '').trim().length > 255) {
    errors.address = 'La dirección no puede exceder 255 caracteres.';
  }

  if ((draft.phone || '').trim().length > 30) {
    errors.phone = 'El teléfono no puede exceder 30 caracteres.';
  }

  if ((draft.ticketFooterMessage || '').trim().length > 300) {
    errors.ticketFooterMessage = 'El mensaje de pie de ticket no puede exceder 300 caracteres.';
  }

  if (!isValidOptionalHttpUrl(draft.logoUrl)) {
    errors.logoUrl = 'La URL del logo debe comenzar con http:// o https://.';
  }

  if (!isValidOptionalHttpUrl(draft.yapeQrUrl)) {
    errors.yapeQrUrl = 'La URL del QR de Yape debe comenzar con http:// o https://.';
  }

  if (!isValidOptionalHttpUrl(draft.plinQrUrl)) {
    errors.plinQrUrl = 'La URL del QR de Plin debe comenzar con http:// o https://.';
  }

  if (!Number.isFinite(draft.taxPercent) || draft.taxPercent < 0 || draft.taxPercent > 100) {
    errors.taxPercent = 'El IGV debe estar entre 0% y 100%.';
  }

  if (!Number.isFinite(draft.lowStockThreshold) || draft.lowStockThreshold < 0) {
    errors.lowStockThreshold = 'El umbral de stock bajo no puede ser negativo.';
  }

  const firstMessage = Object.values(errors)[0] ?? null;
  return {
    valid: firstMessage === null,
    errors,
    firstMessage,
  };
}

const COMPARABLE_KEYS: readonly (keyof BusinessConfig)[] = [
  'businessName',
  'ruc',
  'address',
  'phone',
  'currency',
  'taxPercent',
  'ticketFooterMessage',
  'logoUrl',
  'autoPrint',
  'lowStockAlerts',
  'lowStockThreshold',
  'yapeQrUrl',
  'plinQrUrl',
  'yapePhone',
  'plinPhone',
];

export const DEFAULT_BUSINESS_CONFIG: BusinessConfig = {
  businessName: 'Importaciones DenRaf',
  ruc: '',
  address: '',
  phone: '',
  currency: 'PEN',
  taxPercent: 18,
  ticketFooterMessage: '',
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
  yapePhone: '',
  plinPhone: '',
  moduleSizes: true,
  moduleColors: true,
  moduleBrand: true,
  moduleExpiration: false,
  moduleSerial: false,
  moduleWarranty: false,
};

/**
 * Coalesces nullable fields returned by Spring Boot/JPA into safe non-null primitives.
 */
export function normalizeBusinessConfig(
  raw: Partial<BusinessConfig> | null | undefined
): BusinessConfig {
  const src = raw ?? {};
  const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
  const num = (v: unknown, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  const bool = (v: unknown, fallback: boolean): boolean =>
    typeof v === 'boolean' ? v : fallback;

  return {
    id: src.id,
    businessName: str(src.businessName, DEFAULT_BUSINESS_CONFIG.businessName),
    ruc: str(src.ruc),
    address: str(src.address),
    phone: str(src.phone),
    currency: str(src.currency, 'PEN') || 'PEN',
    taxPercent: num(src.taxPercent, DEFAULT_BUSINESS_CONFIG.taxPercent),
    ticketFooterMessage: str(src.ticketFooterMessage),
    logoUrl: str(src.logoUrl),
    ticketPrinter: str(src.ticketPrinter),
    autoPrint: bool(src.autoPrint, DEFAULT_BUSINESS_CONFIG.autoPrint),
    emailNotifications: bool(src.emailNotifications, DEFAULT_BUSINESS_CONFIG.emailNotifications),
    lowStockAlerts: bool(src.lowStockAlerts, DEFAULT_BUSINESS_CONFIG.lowStockAlerts),
    lowStockThreshold: num(src.lowStockThreshold, DEFAULT_BUSINESS_CONFIG.lowStockThreshold),
    allowNegativeStock: bool(src.allowNegativeStock, DEFAULT_BUSINESS_CONFIG.allowNegativeStock),
    exchangeRateUSD: num(src.exchangeRateUSD, DEFAULT_BUSINESS_CONFIG.exchangeRateUSD),
    exchangeRateEUR: num(src.exchangeRateEUR, DEFAULT_BUSINESS_CONFIG.exchangeRateEUR),
    yapeQrUrl: str(src.yapeQrUrl),
    plinQrUrl: str(src.plinQrUrl),
    yapePhone: str(src.yapePhone),
    plinPhone: str(src.plinPhone),
    moduleSizes: bool(src.moduleSizes, DEFAULT_BUSINESS_CONFIG.moduleSizes),
    moduleColors: bool(src.moduleColors, DEFAULT_BUSINESS_CONFIG.moduleColors),
    moduleBrand: bool(src.moduleBrand, DEFAULT_BUSINESS_CONFIG.moduleBrand),
    moduleExpiration: bool(src.moduleExpiration, DEFAULT_BUSINESS_CONFIG.moduleExpiration),
    moduleSerial: bool(src.moduleSerial, DEFAULT_BUSINESS_CONFIG.moduleSerial),
    moduleWarranty: bool(src.moduleWarranty, DEFAULT_BUSINESS_CONFIG.moduleWarranty),
  };
}

export function hasSettingsChanged(
  draft: BusinessConfig,
  saved: BusinessConfig | null
): boolean {
  if (!saved) return false;
  const normSaved = normalizeBusinessConfig(saved);
  return COMPARABLE_KEYS.some((key) => {
    const a = draft[key];
    const b = normSaved[key];
    if (typeof a === 'string' || typeof b === 'string') {
      return String(a ?? '').trim() !== String(b ?? '').trim();
    }
    return a !== b;
  });
}

export function sanitizeSettingsPayload(draft: BusinessConfig): BusinessConfig {
  return {
    ...draft,
    currency: 'PEN',
    businessName: (draft.businessName || '').trim(),
    ruc: (draft.ruc || '').trim(),
    address: (draft.address || '').trim(),
    phone: (draft.phone || '').trim(),
    ticketFooterMessage: (draft.ticketFooterMessage || '').trim(),
    logoUrl: (draft.logoUrl || '').trim(),
    yapeQrUrl: (draft.yapeQrUrl || '').trim(),
    plinQrUrl: (draft.plinQrUrl || '').trim(),
    yapePhone: (draft.yapePhone || '').trim(),
    plinPhone: (draft.plinPhone || '').trim(),
    taxPercent: Number.isFinite(draft.taxPercent) ? draft.taxPercent : 18,
    lowStockThreshold: Number.isFinite(draft.lowStockThreshold)
      ? Math.max(0, Math.round(draft.lowStockThreshold))
      : 5,
    exchangeRateUSD:
      Number.isFinite(draft.exchangeRateUSD) && draft.exchangeRateUSD > 0
        ? draft.exchangeRateUSD
        : 3.75,
    exchangeRateEUR:
      Number.isFinite(draft.exchangeRateEUR) && draft.exchangeRateEUR > 0
        ? draft.exchangeRateEUR
        : 4.1,
  };
}

export function extractSettingsErrorMessage(err: unknown, fallback: string): string {
  const errorObj = (err as { error?: Record<string, unknown> })?.error;
  if (!errorObj || typeof errorObj !== 'object') return fallback;

  const fieldErrors = errorObj['errores'];
  if (fieldErrors && typeof fieldErrors === 'object') {
    const first = Object.values(fieldErrors as Record<string, unknown>).find(
      (v) => typeof v === 'string' && v.trim().length > 0
    );
    if (typeof first === 'string') return first;
  }

  for (const key of ['mensaje', 'message', 'error']) {
    const val = errorObj[key];
    if (typeof val === 'string' && val.trim().length > 0) return val;
  }

  return fallback;
}
