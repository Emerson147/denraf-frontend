import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { InventoryMovementService } from './inventory-movement.service';
import { ApiService } from './api.service';
import { ErrorHandlerService } from './error-handler.service';
import { ProductService } from './product.service';
import { NotificationService } from './notification.service';
import { BackendAuthService } from './backend-auth.service';
import { InventoryMovement } from '../models';

describe('InventoryMovementService', () => {
  let service: InventoryMovementService;
  let apiMock: {
    get: ReturnType<typeof vi.fn>;
    post: ReturnType<typeof vi.fn>;
  };
  let productSyncSpy: ReturnType<typeof vi.fn>;
  let realtimeEventSignal: ReturnType<typeof signal<{ category: string; id: string } | null>>;

  const sampleMov: InventoryMovement = {
    id: 'm1',
    movementNumber: 'ENTR-0001',
    type: 'entrada',
    productId: 'p1',
    productName: 'Pantalon',
    size: '30',
    color: 'Azul',
    quantity: 2,
    quantityBefore: 0,
    quantityAfter: 2,
    reason: 'Compra mayorista',
    date: new Date(),
    createdBy: 'Emerson',
  };

  beforeEach(() => {
    apiMock = {
      get: vi.fn(),
      post: vi.fn(),
    };
    productSyncSpy = vi.fn().mockResolvedValue(undefined);
    realtimeEventSignal = signal<{ category: string; id: string } | null>(null);

    TestBed.configureTestingModule({
      providers: [
        InventoryMovementService,
        { provide: ApiService, useValue: apiMock },
        { provide: ErrorHandlerService, useValue: { handleError: vi.fn() } },
        { provide: ProductService, useValue: { forceSync: productSyncSpy } },
        {
          provide: NotificationService,
          useValue: { latestRealtimeEvent: realtimeEventSignal.asReadonly() },
        },
        {
          provide: BackendAuthService,
          useValue: { isAuthenticated: () => true },
        },
      ],
    });

    service = TestBed.inject(InventoryMovementService);
  });

  it('reads Spring Boot 3.3+ VIA_DTO pagination metadata (`response.page`) without reverting pageSize to 20', async () => {
    apiMock.get.mockReturnValueOnce(
      of({
        content: [sampleMov],
        page: {
          size: 10,
          number: 0,
          totalElements: 11,
          totalPages: 2,
        },
      })
    );

    await service.changePageSize(10);

    expect(service.pageSize()).toBe(10);
    expect(service.totalElements()).toBe(11);
    expect(service.totalPages()).toBe(2);
    expect(service.currentPage()).toBe(0);
  });

  it('preserves requested pageSize (50) even when backend omits size metadata', async () => {
    apiMock.get.mockReturnValueOnce(
      of({
        content: [sampleMov],
      })
    );

    await service.changePageSize(50);

    expect(service.pageSize()).toBe(50);
    expect(service.totalElements()).toBe(1);
    expect(service.totalPages()).toBe(1);
  });

  it('sends server-side search and ISO date range filters and executes atomic registerBatch', async () => {
    apiMock.get.mockReturnValue(of({ content: [sampleMov] }));
    apiMock.post.mockReturnValueOnce(of([sampleMov]));

    await service.fetchPaginatedMovements(0, 20, 'entrada', {
      search: 'F001-99',
      startDate: '2026-12-01',
      endDate: '2026-12-29',
    });

    expect(apiMock.get).toHaveBeenCalledWith(
      'movimientos',
      expect.objectContaining({
        type: 'entrada',
        search: 'F001-99',
        desde: '2026-12-01T00:00:00',
        hasta: '2026-12-29T23:59:59',
      })
    );

    const saved = await service.registerBatch([
      {
        type: 'entrada',
        data: {
          productId: 'p1',
          productName: 'Pantalon',
          varianteId: 'v1',
          quantity: 6,
          unitCost: 45,
          reason: 'Compra mayorista',
          createdBy: 'Emerson',
        },
      },
    ]);

    expect(saved).toHaveLength(1);
    expect(apiMock.post).toHaveBeenCalledWith(
      'movimientos/lote',
      expect.objectContaining({
        items: [expect.objectContaining({ productId: 'p1', varianteId: 'v1', quantity: 6, unitCost: 45 })],
      })
    );
    expect(productSyncSpy).toHaveBeenCalledTimes(1);
  });
});
