import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { SpringPage, VentaRequest, VentaResponse } from '../../../core/models';
import { CancelSaleOptions, SalesPort } from '../domain/sales.port';
import { SaleDto, SalesFilter } from '../domain/sales.models';

/**
 * HTTP Infrastructure Adapter implementing SalesPort against Spring Boot REST API.
 */
@Injectable()
export class SalesHttpAdapter extends SalesPort {
  private api = inject(ApiService);

  // ponytail: size=10000 mientras el backend no exponga endpoint de totales/busqueda agregados por filtro
  async fetchAllByFilter(filters: SalesFilter): Promise<SaleDto[]> {
    const response = await firstValueFrom(
      this.api.get<SpringPage<SaleDto> | SaleDto[]>('ventas', {
        page: 0,
        size: 10000,
        sortBy: 'createdAt',
        sortDir: 'desc',
        status: filters.status,
        desde: filters.desde,
        hasta: filters.hasta,
      })
    );

    const items = Array.isArray(response) ? response : response.content || [];
    return [...items].sort((a, b) => {
      const dateA = new Date(a.createdAt || 0).getTime();
      const dateB = new Date(b.createdAt || 0).getTime();
      return dateB - dateA;
    });
  }

  async create(request: VentaRequest): Promise<VentaResponse> {
    return firstValueFrom(this.api.post<VentaResponse>('ventas', request));
  }

  async cancel(saleId: string, options?: CancelSaleOptions): Promise<void> {
    await firstValueFrom(
      this.api.post<void>(`ventas/${saleId}/cancelar`, {
        reason: options?.reason?.trim() || undefined,
        restoreStock: options?.restoreStock ?? true,
      })
    );
  }
}
