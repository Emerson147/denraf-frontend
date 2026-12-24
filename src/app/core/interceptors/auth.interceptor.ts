import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';

import { environment } from '../../../environments/environment';
import { BackendAuthService } from '../services/backend-auth.service';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  const authService = inject(BackendAuthService);
  const token = authService.getToken();

  // Solo adjunta credenciales a llamadas hacia el backend configurado, excluyendo login público
  const isBackendUrl = req.url.startsWith(environment.apiUrl);
  const isLoginUrl = req.url.endsWith('/auth/login');

  const authReq =
    token && isBackendUrl && !isLoginUrl
      ? req.clone({
          setHeaders: {
            Authorization: `Bearer ${token}`,
          },
        })
      : req;

  return next(authReq).pipe(
    catchError((error: HttpErrorResponse) => {
      if ((error.status === 401 || error.status === 403) && isBackendUrl && !isLoginUrl) {
        authService.clearSession();
        if (router.url !== '/login') {
          router.navigate(['/login']);
        }
      }
      return throwError(() => error);
    })
  );
};