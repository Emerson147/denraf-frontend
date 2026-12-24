import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthResponse, BackendAuthService } from '../../../core/services/backend-auth.service';
import { LoginPageComponent, resolveTimeGreeting } from './login-page.component';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('LoginPageComponent (M3 Expressive Private Terminal Auth)', () => {
  let memoryStorage: Storage;
  let loginSpy: ReturnType<typeof vi.fn>;
  let navigateSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    memoryStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', memoryStorage);
    loginSpy = vi.fn();
    navigateSpy = vi.fn().mockResolvedValue(true);

    TestBed.configureTestingModule({
      imports: [LoginPageComponent],
      providers: [
        { provide: BackendAuthService, useValue: { login: loginSpy } },
        { provide: Router, useValue: { navigate: navigateSpy } },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('resolves time-aware store greeting accurately across morning, afternoon, and night', () => {
    expect(resolveTimeGreeting(8)).toBe('Buenos días');
    expect(resolveTimeGreeting(15)).toBe('Buenas tardes');
    expect(resolveTimeGreeting(21)).toBe('Buenas noches');
    expect(resolveTimeGreeting(2)).toBe('Buenas noches');
  });

  it('validates email and password fields inline before calling BackendAuthService', () => {
    const fixture = TestBed.createComponent(LoginPageComponent);
    const component = fixture.componentInstance;

    component.login();
    expect(component.emailError()).toBeTruthy();
    expect(component.passwordError()).toBeTruthy();
    expect(loginSpy).not.toHaveBeenCalled();

    component.onEmailChange('not-an-email');
    component.onPasswordChange('secret');
    component.login();
    expect(component.emailError()).toBeTruthy();
    expect(component.passwordError()).toBeNull();
    expect(loginSpy).not.toHaveBeenCalled();
  });

  it('stores recent terminal account metadata (never password/token), triggers success state, and navigates', () => {
    const mockAuth: AuthResponse = {
      token: 'jwt-secret-token',
      id: 'u-1',
      email: 'admin@denraf.pe',
      nombre: 'Emerson Admin',
      rol: 'ADMIN',
      expiresIn: 3600,
    };
    loginSpy.mockReturnValue(of(mockAuth));

    const fixture = TestBed.createComponent(LoginPageComponent);
    const component = fixture.componentInstance;

    component.onEmailChange(' admin@denraf.pe ');
    component.onPasswordChange('super-secret');
    component.login();

    expect(loginSpy).toHaveBeenCalledWith({
      email: 'admin@denraf.pe',
      password: 'super-secret',
    });
    expect(component.loginSuccess()).toBe(true);

    vi.advanceTimersByTime(300);
    expect(navigateSpy).toHaveBeenCalledWith(['/']);

    const saved = component.recentAccounts();
    expect(saved).toEqual([
      { nombre: 'Emerson Admin', email: 'admin@denraf.pe', rol: 'ADMIN' },
    ]);
    const rawStored = memoryStorage.getItem('denraf_recent_terminal_accounts') ?? '';
    expect(rawStored).not.toContain('super-secret');
    expect(rawStored).not.toContain('jwt-secret-token');
  });

  it('populates email on recent account selection and deletes account on remove', () => {
    memoryStorage.setItem(
      'denraf_recent_terminal_accounts',
      JSON.stringify([
        { nombre: 'Emerson Admin', email: 'admin@denraf.pe', rol: 'ADMIN' },
        { nombre: 'Lucía Caja', email: 'lucia@denraf.pe', rol: 'VENDEDOR' },
      ])
    );

    const fixture = TestBed.createComponent(LoginPageComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;

    expect(component.recentAccounts().length).toBe(2);

    component.selectRecentAccount(component.recentAccounts()[1]);
    expect(component.email()).toBe('lucia@denraf.pe');

    component.removeRecentAccount('lucia@denraf.pe');
    expect(component.recentAccounts().map((a) => a.email)).toEqual(['admin@denraf.pe']);
  });

  it('exposes auth error and resets loading state on failed login', () => {
    loginSpy.mockReturnValue(throwError(() => new Error('401')));

    const fixture = TestBed.createComponent(LoginPageComponent);
    const component = fixture.componentInstance;

    component.onEmailChange('admin@denraf.pe');
    component.onPasswordChange('wrong');
    component.login();

    expect(component.isLoggingIn()).toBe(false);
    expect(component.loginSuccess()).toBe(false);
    expect(component.error()).toBeTruthy();
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('detects Caps Lock, cycles brand polygon shape, and opens/closes access help dialog cleanly', () => {
    const fixture = TestBed.createComponent(LoginPageComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;

    component.onPasswordKeyEvent({
      getModifierState: (key: string) => key === 'CapsLock',
    } as unknown as KeyboardEvent);
    expect(component.capsLockOn()).toBe(true);

    component.onPasswordKeyEvent({
      getModifierState: () => false,
    } as unknown as KeyboardEvent);
    expect(component.capsLockOn()).toBe(false);

    const initialPath = component.activeBrandPath();
    component.cycleBrandShape();
    expect(component.activeBrandPath()).not.toBe(initialPath);
    expect(component.brandRotationDeg()).toBe(45);

    component.openAccessHelp();
    expect(component.accessHelpOpen()).toBe(true);

    component.closeAccessHelp();
    expect(component.accessHelpOpen()).toBe(false);
  });
});
