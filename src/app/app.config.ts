import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideBrowserGlobalErrorListeners,
  provideEnvironmentInitializer,
} from '@angular/core';
import { provideRouter, withPreloading, withViewTransitions } from '@angular/router';
import { CustomPreloadingStrategy } from './core/routing/custom-preloading-strategy';
import { RouteTransitionCoordinator } from './core/routing/route-transition.coordinator';

import { routes } from './app.routes';
import { provideServiceWorker } from '@angular/service-worker';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { SalesPort } from './features/sales/domain/sales.port';
import { SalesHttpAdapter } from './features/sales/infrastructure/sales-http.adapter';
import { ProductPort } from './features/inventory/domain/product.port';
import { ProductHttpAdapter } from './features/inventory/infrastructure/product-http.adapter';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    RouteTransitionCoordinator,
    provideEnvironmentInitializer(() => inject(RouteTransitionCoordinator).init()),
    provideRouter(
      routes,
      withPreloading(CustomPreloadingStrategy),
      withViewTransitions({
        skipInitialTransition: true,
        onViewTransitionCreated: (info) =>
          inject(RouteTransitionCoordinator).onViewTransitionCreated(info),
      })
    ),

    // HttpClient con interceptor centralizado de autenticación
    provideHttpClient(withInterceptors([authInterceptor])),

    // Hexagonal Architecture — Ports & Adapters bindings
    { provide: SalesPort, useClass: SalesHttpAdapter },
    { provide: ProductPort, useClass: ProductHttpAdapter },

    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
