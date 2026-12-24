import { Injectable, inject, signal, effect, untracked } from '@angular/core';
import { catchError, of, tap } from 'rxjs';
import { BackendAuthService } from './backend-auth.service';
import { ApiService } from './api.service';

export interface BusinessConfig {
  id?: string;
  // === EMPRESA ===
  businessName: string;
  ruc: string;
  address: string;
  phone: string;
  currency: string;
  taxPercent: number;
  ticketFooterMessage: string;
  logoUrl: string;

  // === POS ===
  ticketPrinter: string;
  autoPrint: boolean;
  emailNotifications: boolean;
  lowStockAlerts: boolean;
  lowStockThreshold: number;
  allowNegativeStock: boolean;

  // === MULTI-MONEDA ===
  exchangeRateUSD: number;
  exchangeRateEUR: number;

  // === QR PAGOS ===
  yapeQrUrl: string;
  plinQrUrl: string;
  yapePhone: string;
  plinPhone: string;

  // === MÓDULOS ===
  moduleSizes: boolean;
  moduleColors: boolean;
  moduleBrand: boolean;
  moduleExpiration: boolean;
  moduleSerial: boolean;
  moduleWarranty: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class SettingsService {
  private api = inject(ApiService);
  private authService = inject(BackendAuthService);

  // Estado reactivo global accesible en cualquier componente
  config = signal<BusinessConfig | null>(null);

  constructor() {
    effect(() => {
      const user = this.authService.currentUser();
      untracked(() => {
        if (user) {
          this.loadConfig().subscribe();
        } else {
          this.config.set(null);
        }
      });
    });
  }

  loadConfig() {
    return this.api.get<BusinessConfig>('settings').pipe(
      tap((data) => this.config.set(data)),
      catchError(() => of(null))
    );
  }

  updateConfig(newConfig: BusinessConfig) {
    return this.api.put<BusinessConfig>('settings', newConfig).pipe(
      tap((data) => this.config.set(data))
    );
  }

  // Helpers rápidos para usar en otros módulos
  get taxRate(): number {
    return (this.config()?.taxPercent ?? 18) / 100;
  }

  get currencySymbol(): string {
    return this.config()?.currency === 'USD' ? '$' : 'S/';
  }

  get exchangeRateUSD(): number {
    return this.config()?.exchangeRateUSD ?? 3.75;
  }
}
