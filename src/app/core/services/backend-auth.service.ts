import { Injectable, inject, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { ApiService } from './api.service';

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthResponse {
  token: string;
  id: string;
  email: string;
  nombre: string;
  rol: string;
  expiresIn: number;
}

export interface UserDTO {
  id: string;
  nombre: string;
  email: string;
  rol: string;
  activo?: boolean;
  createdAt?: string | number[] | null;
}

export interface UserRegisterRequest {
  nombre: string;
  email: string;
  password: string;
  rol: 'ADMIN' | 'VENDOR';
}

export interface UserUpdateRequest {
  nombre?: string;
  email?: string;
  rol?: 'ADMIN' | 'VENDOR' | string;
  password?: string;
}

const TOKEN_STORAGE_KEY = 'denraf_token';
const USER_STORAGE_KEY = 'denraf_backend_user';

@Injectable({
  providedIn: 'root',
})
export class BackendAuthService {
  private api = inject(ApiService);

  // Estado del usuario autenticado (hidratado de forma segura si el token sigue vigente)
  currentUser = signal<AuthResponse | null>(this.loadValidSessionFromStorage());

  login(credentials: LoginRequest): Observable<AuthResponse> {
    return this.api.post<AuthResponse>('auth/login', credentials).pipe(
      tap((response) => {
        localStorage.setItem(TOKEN_STORAGE_KEY, response.token);
        localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(response));
        this.currentUser.set(response);
      })
    );
  }

  logout(): void {
    this.clearSession();
  }

  /**
   * Limpia de forma atómica el token, el usuario persistido y el estado reactivo.
   * Usado tanto por logout() manual como por el interceptor ante 401/403.
   */
  clearSession(): void {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
    this.currentUser.set(null);
  }

  getToken(): string | null {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  }

  isAuthenticated(): boolean {
    const token = this.getToken();
    if (!token || this.isTokenExpired(token)) {
      if (token || this.currentUser()) {
        this.clearSession();
      }
      return false;
    }

    if (!this.currentUser()) {
      const recovered = this.loadValidSessionFromStorage();
      if (!recovered) {
        this.clearSession();
        return false;
      }
      this.currentUser.set(recovered);
    }

    return true;
  }

  isAdmin(): boolean {
    return this.isAuthenticated() && this.currentUser()?.rol === 'ADMIN';
  }

  // ============================================
  // GESTIÓN DE USUARIOS (ADMINISTRACIÓN)
  // ============================================

  getUsers(includeInactive = false): Observable<UserDTO[]> {
    return includeInactive
      ? this.api.get<UserDTO[]>('auth/users', { includeInactive: true })
      : this.api.get<UserDTO[]>('auth/users');
  }

  registerUser(data: UserRegisterRequest): Observable<AuthResponse> {
    // Retorna AuthResponse pero no hacemos tap() para no sobreescribir la sesión actual del Admin
    return this.api.post<AuthResponse>('auth/register', data);
  }

  updateUser(id: string, data: UserUpdateRequest): Observable<UserDTO> {
    return this.api.put<UserDTO>(`auth/users/${id}`, data);
  }

  deleteUser(id: string): Observable<void> {
    return this.api.delete<void>(`auth/users/${id}`);
  }

  reactivateUser(id: string): Observable<void> {
    return this.api.patch<void>(`auth/users/${id}/reactivate`, {});
  }

  syncCurrentUserProfile(patch: { nombre?: string; email?: string }): void {
    const current = this.currentUser();
    if (!current) return;
    const updated: AuthResponse = {
      ...current,
      nombre: patch.nombre?.trim() || current.nombre,
      email: patch.email?.trim() || current.email,
    };
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(updated));
    this.currentUser.set(updated);
  }

  private loadValidSessionFromStorage(): AuthResponse | null {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    const stored = localStorage.getItem(USER_STORAGE_KEY);

    if (!token || !stored || this.isTokenExpired(token)) {
      if (token || stored) {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        localStorage.removeItem(USER_STORAGE_KEY);
      }
      return null;
    }

    try {
      const parsed = JSON.parse(stored) as AuthResponse;
      if (!parsed || typeof parsed !== 'object' || !parsed.id || !parsed.rol) {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        localStorage.removeItem(USER_STORAGE_KEY);
        return null;
      }
      return parsed;
    } catch {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(USER_STORAGE_KEY);
      return null;
    }
  }

  /**
   * Verifica el claim `exp` de un JWT sin dependencias externas.
   * Si el token no sigue formato JWT estándar (3 segmentos), delega la validación al backend.
   */
  private isTokenExpired(token: string): boolean {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return false;
    }

    try {
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
      const payload = JSON.parse(atob(padded)) as { exp?: number };
      if (typeof payload.exp !== 'number') {
        return false;
      }
      return Date.now() >= payload.exp * 1000;
    } catch {
      return true;
    }
  }
}