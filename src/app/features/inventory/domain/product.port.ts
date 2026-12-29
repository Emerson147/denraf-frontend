import { Product } from '../../../core/models';

/**
 * Hexagonal Output Port for Product catalog persistence.
 */
export abstract class ProductPort {
  abstract fetchAll(): Promise<Product[]>;
  abstract create(product: Product): Promise<Product>;
  abstract update(id: string, product: Product): Promise<Product>;
  abstract remove(id: string): Promise<void>;
  abstract reactivate(id: string): Promise<Product>;
}
