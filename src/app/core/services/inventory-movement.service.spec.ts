import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { InventoryMovementService } from './inventory-movement.service';
import { ApiService } from './api.service';
import { ErrorHandlerService } from './error-handler.service';
import { ProductService } from './product.service';
import { InventoryMovement } from '../models';

describe('InventoryMovementService', () => {
  let service: InventoryMovementService;
  let apiMock: {
    get: ReturnType<typeof vi.fn>;
    post: ReturnType<typeof vi.fn>;
  };

  const sampleMov: InventoryMovement = {
    id: 'm1',
    movementNumber: 'ENTR-0001',
    type: 'entrada',
    productId: 'p1',
    productName: 'Pantalon',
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

    TestBed.configureTestingModule({
      providers: [
        InventoryMovementService,
        { provide: ApiService, useValue: apiMock },
        { provide: ErrorHandlerService, useValue: { handleError: vi.fn() } },
        { provide: ProductService, useValue: { forceSync: vi.fn().mockResolvedValue(undefined) } },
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
});
