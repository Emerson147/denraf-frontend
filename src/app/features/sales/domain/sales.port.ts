import { VentaRequest, VentaResponse } from '../../../core/models';
import { SaleDto, SalesFilter } from './sales.models';

export interface CancelSaleOptions {
  readonly reason?: string;
  readonly restoreStock?: boolean;
}

/**
 * Hexagonal Output Port for Sales persistence.
 * Acts as both the domain contract and Angular DI token without extra boilerplate.
 */
export abstract class SalesPort {
  abstract fetchAllByFilter(filters: SalesFilter): Promise<SaleDto[]>;
  abstract create(request: VentaRequest): Promise<VentaResponse>;
  abstract cancel(saleId: string, options?: CancelSaleOptions): Promise<void>;
}
