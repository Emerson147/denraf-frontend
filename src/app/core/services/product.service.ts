import { Injectable, signal, computed, inject, effect, untracked, DestroyRef } from '@angular/core';
import { Product, ProductVariant } from '../models';
import { ErrorHandlerService } from './error-handler.service';
import { BackendAuthService } from './backend-auth.service';
import { SettingsService } from './settings.service';
import { NotificationService } from './notification.service';
import { ProductPort } from '../../features/inventory/domain/product.port';

const SALES_SYNC_CHANNEL = 'denraf-sales-sync';

export interface VariantStockHint {
  readonly size?: string;
  readonly color?: string;
}

/**
 * Reactive Product catalog facade delegating persistence to ProductPort (Hexagonal Architecture).
 */
@Injectable({
  providedIn: 'root',
})
export class ProductService {
  private errorHandler = inject(ErrorHandlerService);
  private productPort = inject(ProductPort);
  private authService = inject(BackendAuthService);
  private settingsService = inject(SettingsService);
  private notificationService = inject(NotificationService, { optional: true });
  private destroyRef = inject(DestroyRef);
  private syncChannel: BroadcastChannel | null = null;

  // Fuente única de verdad - Todos los productos del sistema
  private productsSignal = signal<Product[]>([]);

  // Estado de carga y sincronización
  isLoading = signal(false);
  isSyncing = signal(false);

  constructor() {
    // Reacciona al ciclo de vida de sesión: carga al autenticarse y limpia al cerrar sesión
    effect(() => {
      const user = this.authService.currentUser();
      untracked(() => {
        if (user) {
          this.loadProducts();
        } else {
          this.productsSignal.set([]);
          this.isLoading.set(false);
          this.isSyncing.set(false);
        }
      });
    });

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.syncChannel = new BroadcastChannel(SALES_SYNC_CHANNEL);
        this.syncChannel.onmessage = (event: MessageEvent<{ type?: string }>) => {
          if (event.data?.type === 'sales-changed' && this.authService.isAuthenticated()) {
            this.forceSync().catch(() => {});
          }
        };
        this.destroyRef.onDestroy(() => {
          this.syncChannel?.close();
          this.syncChannel = null;
        });
      } catch {
        this.syncChannel = null;
      }
    }

    // Multi-device live sync: refresh catalog stock silently when SSE pushes sales or stock events
    if (this.notificationService?.latestRealtimeEvent) {
      effect(() => {
        const event = this.notificationService!.latestRealtimeEvent();
        if (!event) return;
        if (event.category === 'sales' || event.category === 'stock') {
          untracked(() => {
            if (this.authService.isAuthenticated() && !this.isSyncing()) {
              this.forceSync().catch(() => {});
            }
          });
        }
      });
    }
  }

  /**
   * Cargar productos desde ProductPort
   */
  private loadProducts(): void {
    this.isLoading.set(true);
    this.productPort
      .fetchAll()
      .then((products) => {
        this.productsSignal.set(products);
        this.isLoading.set(false);
      })
      .catch((error) => {
        console.error('❌ Error cargando productos:', error);
        this.errorHandler.handleError(error instanceof Error ? error : new Error(String(error)));
        this.isLoading.set(false);
      });
  }

  // ✅ API pública para acceder a productos
  products = this.productsSignal.asReadonly();

  // 🔤 Productos ordenados alfabéticamente (ordenamiento en cliente, no en DB)
  sortedProducts = computed(() => {
    const prods = this.productsSignal();
    return [...prods].sort((a, b) => a.name.localeCompare(b.name));
  });

  // Computed útiles
  activeProducts = computed(() => this.productsSignal().filter((p) => p.stock > 0 && p.status !== 'archived'));

  lowStockThreshold = computed(() => {
    const configured = this.settingsService.config()?.lowStockThreshold;
    return typeof configured === 'number' && configured >= 0 ? configured : 5;
  });

  lowStockProducts = computed(() => {
    const threshold = this.lowStockThreshold();
    return this.productsSignal().filter((p) => p.stock > 0 && p.stock <= threshold && p.status !== 'archived');
  });

  outOfStockProducts = computed(() => this.productsSignal().filter((p) => p.stock === 0 && p.status !== 'archived'));

  totalInventoryValue = computed(() =>
    this.productsSignal().reduce((sum, p) => p.status === 'archived' ? sum : sum + p.cost * p.stock, 0)
  );

  // ✅ MÉTODOS PARA SINCRONIZACIÓN

  /**
   * 🔄 Forzar recarga de productos desde el servidor
   */
  async forceSync(): Promise<void> {
    if (!this.authService.isAuthenticated()) return;
    this.isSyncing.set(true);
    try {
      const products = await this.productPort.fetchAll();
      this.productsSignal.set(products);
    } catch (error) {
      console.error('❌ Error forzando sync:', error);
      this.errorHandler.handleError(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.isSyncing.set(false);
    }
  }

  /**
   * Obtener un producto por ID
   */
  getProductById(id: string): Product | undefined {
    return this.productsSignal().find((p) => p.id === id);
  }

  /**
   * Obtener producto por código de barras
   */
  getProductByBarcode(barcode: string): Product | undefined {
    return this.productsSignal().find((p) => p.barcode === barcode);
  }

  /**
   * Resolves a variant inside a product by exact ID first, then falls back to normalized (size, color).
   */
  findMatchingVariant(
    product: Product,
    variantId?: string,
    hint?: VariantStockHint
  ): ProductVariant | undefined {
    const variants = product.variants;
    if (!variants || variants.length === 0) return undefined;

    if (variantId) {
      const byId = variants.find((v) => v.id === variantId);
      if (byId) return byId;
    }

    const targetSize = (hint?.size || '').trim().toLowerCase();
    const targetColor = (hint?.color || '').trim().toLowerCase();
    if (targetSize || targetColor) {
      return variants.find((v) => {
        const sizeMatches = !targetSize || v.size.trim().toLowerCase() === targetSize;
        const colorMatches = !targetColor || v.color.trim().toLowerCase() === targetColor;
        return sizeMatches && colorMatches;
      });
    }

    return undefined;
  }

  /**
   * Actualizar stock de un producto (soporta variantId o fallback por talla/color)
   */
  updateStock(
    productId: string,
    quantityChange: number,
    variantId?: string,
    variantHint?: VariantStockHint
  ): boolean {
    return (
      this.errorHandler.handleSyncOperation(
        () => {
          const products = this.productsSignal();
          const index = products.findIndex((p) => p.id === productId);

          if (index === -1) {
            throw new Error(`Producto no encontrado: ${productId}`);
          }

          const product = products[index];
          let updatedProduct = { ...product };

          // Si el producto tiene variantes, resolver por ID o fallback por talla/color
          const hasVariants = !!(product.variants && product.variants.length > 0);
          if (hasVariants && (variantId || variantHint?.size || variantHint?.color)) {
            const matched = this.findMatchingVariant(product, variantId, variantHint);
            const variantIndex = matched
              ? product.variants!.findIndex((v) => v.id === matched.id)
              : -1;

            if (variantIndex === -1) {
              throw new Error(`Variante no encontrada: ${variantId || `${variantHint?.size}/${variantHint?.color}`}`);
            }

            const variant = product.variants![variantIndex];
            const newVariantStock = variant.stock + quantityChange;

            if (newVariantStock < 0) {
              throw new Error(
                `Stock insuficiente para ${product.name} (${variant.size}/${variant.color}). Stock actual: ${
                  variant.stock
                }, requerido: ${Math.abs(quantityChange)}`
              );
            }

            const updatedVariants = [...product.variants!];
            updatedVariants[variantIndex] = {
              ...variant,
              stock: newVariantStock,
            };

            updatedProduct = {
              ...product,
              variants: updatedVariants,
              stock: updatedVariants.reduce((sum, v) => sum + v.stock, 0),
              updatedAt: new Date(),
            };
          } else {
            const newStock = product.stock + quantityChange;

            if (newStock < 0) {
              throw new Error(
                `Stock insuficiente para ${product.name}. Stock actual: ${
                  product.stock
                }, requerido: ${Math.abs(quantityChange)}`
              );
            }

            updatedProduct = {
              ...product,
              stock: newStock,
              updatedAt: new Date(),
            };
          }

          const updatedProducts = [...products];
          updatedProducts[index] = updatedProduct;

          this.productsSignal.set(updatedProducts);

          this.productPort.update(productId, updatedProduct).catch((err) => {
            console.error('❌ Error al actualizar stock en el servidor:', err);
          });

          return true;
        },
        'Actualización de stock',
        'No se pudo actualizar el stock del producto'
      ) || false
    );
  }

  /**
   * Persists a stock delta directly against the backend and updates local catalog state.
   */
  async updateStockAsync(
    productId: string,
    quantityChange: number,
    variantId?: string,
    variantHint?: VariantStockHint
  ): Promise<boolean> {
    const products = this.productsSignal();
    const index = products.findIndex((p) => p.id === productId);
    if (index === -1) return false;

    const product = products[index];
    let updatedProduct: Product;
    const hasVariants = !!(product.variants && product.variants.length > 0);

    if (hasVariants) {
      const matched =
        this.findMatchingVariant(product, variantId, variantHint) ?? product.variants![0];
      const variantIndex = product.variants!.findIndex((v) => v.id === matched.id);
      if (variantIndex === -1) return false;

      const variant = product.variants![variantIndex];
      const newVariantStock = Math.max(0, variant.stock + quantityChange);
      const updatedVariants = [...product.variants!];
      updatedVariants[variantIndex] = { ...variant, stock: newVariantStock };

      updatedProduct = {
        ...product,
        variants: updatedVariants,
        stock: updatedVariants.reduce((sum, v) => sum + v.stock, 0),
        updatedAt: new Date(),
      };
    } else {
      updatedProduct = {
        ...product,
        stock: Math.max(0, product.stock + quantityChange),
        updatedAt: new Date(),
      };
    }

    const updatedProducts = [...products];
    updatedProducts[index] = updatedProduct;
    this.productsSignal.set(updatedProducts);

    try {
      const saved = await this.productPort.update(productId, updatedProduct);
      if (saved?.id) {
        this.productsSignal.update((list) =>
          list.map((p) => (p.id === productId ? saved : p))
        );
      }
      return true;
    } catch (error) {
      this.productsSignal.set(products);
      throw error;
    }
  }

  /**
   * Reducir stock al registrar una venta
   * Llamado desde SalesService
   */
  reduceStock(productId: string, quantity: number, variantId?: string): boolean {
    return this.updateStock(productId, -quantity, variantId);
  }

  /**
   * Aumentar stock al recibir inventario
   */
  addStock(productId: string, quantity: number, variantId?: string): boolean {
    return this.updateStock(productId, quantity, variantId);
  }

  /**
   * Crea un producto esperando la respuesta real del servidor (UUIDs de producto y variantes)
   * para poder venderlo inmediatamente en POS sin desfasajes de IDs.
   */
  async createProductAsync(
    product: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<Product> {
    if (!product.name?.trim() || !product.category?.trim() || product.price <= 0) {
      throw new Error('Completa nombre, categoría y un precio mayor a 0.');
    }

    const payload = {
      ...product,
      name: product.name.trim(),
      category: product.category.trim(),
      cost: Math.max(0, Number.isFinite(product.cost) ? product.cost : 0),
      stock: Math.max(0, Math.floor(product.stock || 0)),
      minStock: Math.max(0, Math.floor(product.minStock ?? this.lowStockThreshold())),
      status: product.status ?? 'active',
    } as Product;

    const savedProduct = await this.productPort.create(payload);
    this.productsSignal.update((current) => [
      savedProduct,
      ...current.filter((p) => p.id !== savedProduct.id),
    ]);
    return savedProduct;
  }

  /**
   * Agregar un nuevo producto
   */
  addProduct(product: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>): Product | null {
    return this.errorHandler.handleSyncOperation(
      () => {
        // Validación de campos requeridos
        if (!product.name || !product.category || product.price <= 0) {
          throw new Error('Datos del producto inválidos');
        }

        const newProduct: Product = {
          ...product,
          id: crypto.randomUUID(), // Optimista: asume soporte de UUID local
          createdAt: new Date(),
          updatedAt: new Date(),
        };

        // Agregar optimista
        this.productsSignal.update((products) => [...products, newProduct]);

        // Guardar en el Backend en background
        this.productPort
          .create(newProduct)
          .then((savedProduct) => {
            if (savedProduct && savedProduct.id && savedProduct.id !== newProduct.id) {
              this.productsSignal.update((products) =>
                products.map((p) => (p.id === newProduct.id ? { ...savedProduct } : p))
              );
            }
          })
          .catch((err) => {
            console.error('❌ Error creando producto en API:', err);
          });

        return newProduct;
      },
      'Creación de producto',
      'No se pudo crear el producto'
    );
  }

  /**
   * Actualizar un producto existente
   */
  updateProduct(id: string, updates: Partial<Product>): boolean {
    return (
      this.errorHandler.handleSyncOperation(
        () => {
          const products = this.productsSignal();
          const index = products.findIndex((p) => p.id === id);

          if (index === -1) {
            throw new Error(`Producto ${id} no encontrado`);
          }

          // Guardar estado original para posible rollback
          const originalProduct = { ...products[index] };

          const updatedProducts = [...products];
          updatedProducts[index] = {
            ...updatedProducts[index],
            ...updates,
            id, // Asegurar que el ID no cambie
            updatedAt: new Date(),
          };

          // Actualizar en interfaz de manera optimista
          this.productsSignal.set(updatedProducts);

          // Actualizar en Background con rollback en caso de fallo
          this.productPort.update(id, updatedProducts[index]).catch((err) => {
            console.error(`❌ Error actualizando producto ${id} en API:`, err);

            const currentProducts = this.productsSignal();
            const rollbackProducts = [...currentProducts];
            const rollIndex = rollbackProducts.findIndex((p) => p.id === id);
            if (rollIndex !== -1) {
              rollbackProducts[rollIndex] = originalProduct;
              this.productsSignal.set(rollbackProducts);
            }

            this.errorHandler.handleError(
              new Error(
                'No se pudo guardar el producto en el servidor. Los cambios han sido revertidos.'
              ),
              'Sincronización con el servidor',
              'high'
            );
          });
          
          return true;
        },
        'Actualización de producto',
        'No se pudo actualizar el producto'
      ) || false
    );
  }

  /**
   * Actualiza un producto esperando confirmación real del backend (incluye UUIDs reales
   * para variantes recién agregadas y revierte ante cualquier error HTTP).
   */
  async updateProductAsync(id: string, updates: Partial<Product>): Promise<Product> {
    const products = this.productsSignal();
    const index = products.findIndex((p) => p.id === id);
    if (index === -1) {
      throw new Error(`Producto ${id} no encontrado`);
    }

    const candidate: Product = {
      ...products[index],
      ...updates,
      id,
      updatedAt: new Date(),
    };

    const saved = await this.productPort.update(id, candidate);
    const resolved = saved?.id ? saved : candidate;
    this.productsSignal.update((list) => list.map((p) => (p.id === id ? resolved : p)));
    return resolved;
  }

  /**
   * Archiva o elimina un producto en el backend (si tiene ventas, queda en estado 'archived';
   * si no tiene ventas, se elimina físicamente) y sincroniza el catálogo real.
   */
  async deleteProduct(id: string): Promise<boolean> {
    const products = this.productsSignal();
    const product = products.find((p) => p.id === id);
    if (!product) {
      this.errorHandler.handleError(new Error(`Producto ${id} no encontrado`));
      return false;
    }

    try {
      await this.productPort.remove(id);
      try {
        const refreshed = await this.productPort.fetchAll();
        this.productsSignal.set(refreshed);
      } catch {
        this.productsSignal.update((list) =>
          list.map((p) => (p.id === id ? { ...p, status: 'archived' as const } : p))
        );
      }
      return true;
    } catch (error) {
      console.error(`❌ Error archivando producto ${id}:`, error);
      this.errorHandler.handleError(
        error instanceof Error ? error : new Error('No se pudo archivar el producto'),
        'Archivado de producto'
      );
      return false;
    }
  }

  /**
   * Reactiva un producto archivado ('inactive' -> 'active') y lo devuelve al catálogo operativo.
   */
  async reactivateProduct(id: string): Promise<Product | null> {
    try {
      const reactivated = await this.productPort.reactivate(id);
      this.productsSignal.update((list) =>
        list.map((p) => (p.id === id ? reactivated : p))
      );
      return reactivated;
    } catch (error) {
      console.error(`❌ Error reactivando producto ${id}:`, error);
      this.errorHandler.handleError(
        error instanceof Error ? error : new Error('No se pudo reactivar el producto'),
        'Reactivación de producto'
      );
      return null;
    }
  }

  /**
   * Buscar productos por nombre o categoría
   */
  searchProducts(query: string): Product[] {
    const q = query.toLowerCase();
    return this.productsSignal().filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.brand && p.brand.toLowerCase().includes(q))
    );
  }

  /**
   * Obtener productos por categoría
   */
  getProductsByCategory(category: string): Product[] {
    return this.productsSignal().filter((p) => p.category === category);
  }

  /**
   * Obtener todas las categorías únicas
   */
  getCategories(): string[] {
    const categories = this.productsSignal().map((p) => p.category);
    return Array.from(new Set(categories)).sort();
  }
}
