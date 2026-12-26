import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { BackendAuthService } from '../services/backend-auth.service';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { ProductService } from '../services/product.service';
import { ProductPort } from '../../features/inventory/domain/product.port';
import { ProductHttpAdapter } from '../../features/inventory/infrastructure/product-http.adapter';
import { environment } from '../../../environments/environment';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
}

function createJwt(expSecondsFromNow: number): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const exp = Math.floor(Date.now() / 1000) + expSecondsFromNow;
  const payload = btoa(JSON.stringify({ sub: 'user-1', exp }));
  return `${header}.${payload}.signature`;
}

describe('Phase 0 — Session Lifecycle & Auth Interceptor', () => {
  let http: HttpClient;
  let httpTesting: HttpTestingController;
  let authService: BackendAuthService;
  let router: Router;

  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());

    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'login', children: [] }]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: ProductPort, useClass: ProductHttpAdapter },
      ],
    });

    http = TestBed.inject(HttpClient);
    httpTesting = TestBed.inject(HttpTestingController);
    authService = TestBed.inject(BackendAuthService);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    httpTesting.verify();
    vi.unstubAllGlobals();
  });

  it('recovers cleanly from corrupted user JSON in localStorage', () => {
    TestBed.resetTestingModule();
    localStorage.setItem('denraf_token', createJwt(3600));
    localStorage.setItem('denraf_backend_user', '{corrupted-json');

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });

    const freshAuth = TestBed.inject(BackendAuthService);
    httpTesting = TestBed.inject(HttpTestingController);

    expect(freshAuth.currentUser()).toBeNull();
    expect(localStorage.getItem('denraf_token')).toBeNull();
    expect(localStorage.getItem('denraf_backend_user')).toBeNull();
  });

  it('rejects expired JWT and clears stored session', () => {
    localStorage.setItem('denraf_token', createJwt(-60));
    localStorage.setItem(
      'denraf_backend_user',
      JSON.stringify({ id: 'u1', email: 'a@b.com', nombre: 'Admin', rol: 'ADMIN', expiresIn: 0 })
    );

    expect(authService.isAuthenticated()).toBe(false);
    expect(authService.currentUser()).toBeNull();
    expect(localStorage.getItem('denraf_token')).toBeNull();
  });

  it('omits Authorization on login, attaches it on /auth/users, and clears session on 401', () => {
    const validToken = createJwt(3600);
    localStorage.setItem('denraf_token', validToken);
    authService.currentUser.set({
      token: validToken,
      id: 'u1',
      email: 'admin@denraf.com',
      nombre: 'Admin',
      rol: 'ADMIN',
      expiresIn: 3600,
    });

    http.post(`${environment.apiUrl}/auth/login`, { email: 'a', password: 'b' }).subscribe();
    const loginReq = httpTesting.expectOne(`${environment.apiUrl}/auth/login`);
    expect(loginReq.request.headers.has('Authorization')).toBe(false);
    loginReq.flush({});

    http.get(`${environment.apiUrl}/auth/users`).subscribe({ error: () => {} });
    const usersReq = httpTesting.expectOne(`${environment.apiUrl}/auth/users`);
    expect(usersReq.request.headers.get('Authorization')).toBe(`Bearer ${validToken}`);

    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    usersReq.flush({ message: 'Unauthorized' }, { status: 401, statusText: 'Unauthorized' });

    expect(authService.currentUser()).toBeNull();
    expect(localStorage.getItem('denraf_token')).toBeNull();
    expect(navigateSpy).toHaveBeenCalledWith(['/login']);
  });

  it('does not fetch products when unauthenticated and clears them on logout', async () => {
    const productService = TestBed.inject(ProductService);
    TestBed.flushEffects();

    // Sin sesión: cero llamadas HTTP
    httpTesting.expectNone(`${environment.apiUrl}/productos?size=1000`);
    httpTesting.expectNone(`${environment.apiUrl}/settings`);
    expect(productService.products()).toEqual([]);

    // Al iniciar sesión: carga productos reactivamente
    const validToken = createJwt(3600);
    localStorage.setItem('denraf_token', validToken);
    authService.currentUser.set({
      token: validToken,
      id: 'u1',
      email: 'admin@denraf.com',
      nombre: 'Admin',
      rol: 'ADMIN',
      expiresIn: 3600,
    });
    TestBed.flushEffects();

    const prodReq = httpTesting.expectOne(`${environment.apiUrl}/productos?size=1000`);
    const settingsReq = httpTesting.expectOne(`${environment.apiUrl}/settings`);
    settingsReq.flush({ lowStockThreshold: 5, taxPercent: 18 });
    prodReq.flush({
      content: [
        {
          id: 'p1',
          name: 'Polo',
          category: 'Ropa',
          price: 50,
          cost: 20,
          stock: 5,
          minStock: 2,
          sizes: [],
          image: null,
        },
      ],
    });
    await vi.waitFor(() => {
      expect(productService.products().length).toBe(1);
    });

    // Al cerrar sesión: limpia los productos en memoria
    authService.logout();
    TestBed.flushEffects();
    expect(productService.products()).toEqual([]);
  });
});
