import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { Product, SpringPage } from '../../../core/models';
import { ProductPort } from '../domain/product.port';
import {
  mapProductDomainToRequest,
  mapProductDtoToDomain,
  ProductDto,
} from './product.mapper';

/**
 * HTTP Infrastructure Adapter implementing ProductPort against Spring Boot REST API.
 */
@Injectable()
export class ProductHttpAdapter extends ProductPort {
  private api = inject(ApiService);

  async fetchAll(): Promise<Product[]> {
    const response = await firstValueFrom(
      this.api.get<SpringPage<ProductDto> | ProductDto[]>('productos', { size: 1000 })
    );
    const items = Array.isArray(response) ? response : response.content || [];
    return items.map((dto) => mapProductDtoToDomain(dto));
  }

  async create(product: Product): Promise<Product> {
    const payload = mapProductDomainToRequest(product);
    const saved = await firstValueFrom(this.api.post<ProductDto>('productos', payload));
    return saved ? mapProductDtoToDomain(saved) : product;
  }

  async update(id: string, product: Product): Promise<Product> {
    const payload = mapProductDomainToRequest(product);
    const saved = await firstValueFrom(this.api.put<ProductDto>(`productos/${id}`, payload));
    return saved ? mapProductDtoToDomain(saved) : product;
  }

  async remove(id: string): Promise<void> {
    await firstValueFrom(this.api.delete<void>(`productos/${id}`));
  }

  async reactivate(id: string): Promise<Product> {
    const saved = await firstValueFrom(
      this.api.patch<ProductDto>(`productos/${id}/reactivate`, {})
    );
    return mapProductDtoToDomain(saved);
  }
}
