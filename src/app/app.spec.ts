import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { App } from './app';
import { SalesPort } from './features/sales/domain/sales.port';
import { SalesHttpAdapter } from './features/sales/infrastructure/sales-http.adapter';
import { ProductPort } from './features/inventory/domain/product.port';
import { ProductHttpAdapter } from './features/inventory/infrastructure/product-http.adapter';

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

describe('App', () => {
  beforeEach(async () => {
    vi.stubGlobal('localStorage', createMemoryStorage());

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SalesPort, useClass: SalesHttpAdapter },
        { provide: ProductPort, useClass: ProductHttpAdapter },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should create the app without firing unauthenticated HTTP requests', () => {
    const httpTesting = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    expect(fixture.componentInstance).toBeTruthy();
    httpTesting.verify();
  });
});
