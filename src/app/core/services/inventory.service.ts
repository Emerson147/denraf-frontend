import { Injectable, computed, signal, inject } from '@angular/core';
import { SalesService } from './sales.service';
import { ProductService } from './product.service';
import { Product, SaleItem, CapitalHealth, ProductClassification, LiquidationSuggestion } from '../models';

export interface ProductAnalysis {
  product: Product;
  totalSold: number; // Unidades vendidas (últimos 30 días)
  revenue: number; // Ingresos generados
  rotationRate: number; // Tasa de rotación (ventas por día)
  daysUntilStockout: number; // Días hasta agotamiento
  status: 'critical' | 'low' | 'healthy' | 'overstocked';
  demandLevel: 'high' | 'medium' | 'low';
  reorderQuantity: number; // Cantidad sugerida para reorden
}

export interface StockAlert {
  id: string;
  product: Product;
  alertType: 'critical' | 'low' | 'stockout' | 'overstock';
  message: string;
  priority: 'high' | 'medium' | 'low';
  createdAt: Date;
}

export interface InventoryMetrics {
  totalProducts: number;
  totalValue: number; // Valor total del inventario (costo)
  averageRotation: number;
  criticalProducts: number;
  lowStockProducts: number;
  overstockedProducts: number;
  outOfStockProducts: number;
}

@Injectable({
  providedIn: 'root',
})
export class InventoryService {
  private salesService = inject(SalesService);
  private productService = inject(ProductService);

  // ✅ Umbrales configurables
  private readonly DEFAULT_MIN_STOCK = 5;
  private readonly CRITICAL_MAX_THRESHOLD = 3;
  private readonly OVERSTOCK_COVERAGE_DAYS = 60;
  private readonly ANALYSIS_DAYS = 30;

  /**
   * Análisis completo de cada producto
   * ✅ SINCRONIZADO con ProductService (fuente única de verdad)
   */
  productAnalytics = computed<ProductAnalysis[]>(() => {
    // Active catalog and non-cancelled sales within the rolling analysis window
    const products = this.productService.products().filter((p) => p.status !== 'archived');
    const sales = this.salesService.allSales().filter((sale) => {
      const normalizedStatus = String(sale.status || '').toLowerCase();
      return normalizedStatus !== 'cancelled' && normalizedStatus !== 'anulada';
    });
    const today = new Date();
    const analysisStartDate = new Date(today.getTime() - this.ANALYSIS_DAYS * 24 * 60 * 60 * 1000);

    return products.map((product) => {
      const productSales = sales.filter((sale) => {
        const saleDate = new Date(sale.date);
        return (
          saleDate >= analysisStartDate &&
          (sale.items || []).some((item) => item.productId === product.id)
        );
      });

      let totalSold = 0;
      let revenue = 0;

      productSales.forEach((sale) => {
        const items = sale.items || [];
        const grossItemsTotal = items.reduce((sum, it) => sum + (it.subtotal || 0), 0);
        const saleDiscount = sale.discount && sale.discount > 0 ? sale.discount : 0;
        const netRatio =
          saleDiscount > 0 && grossItemsTotal > 0
            ? Math.max(0, (grossItemsTotal - saleDiscount) / grossItemsTotal)
            : 1;

        items.forEach((item) => {
          if (item.productId === product.id) {
            totalSold += item.quantity;
            revenue += (item.subtotal || 0) * netRatio;
          }
        });
      });

      const rotationRate = totalSold / this.ANALYSIS_DAYS;
      const daysUntilStockout =
        rotationRate > 0 ? Math.floor(product.stock / rotationRate) : Infinity;

      const defaultThreshold =
        this.productService.lowStockThreshold?.() ?? this.DEFAULT_MIN_STOCK;
      const minStock = Math.max(1, product.minStock ?? defaultThreshold);
      const criticalThreshold = Math.min(this.CRITICAL_MAX_THRESHOLD, minStock);

      let status: ProductAnalysis['status'];
      if (product.stock <= 0 || product.stock <= criticalThreshold) {
        status = 'critical';
      } else if (product.stock <= minStock) {
        status = 'low';
      } else if (
        rotationRate > 0 &&
        product.stock > rotationRate * this.OVERSTOCK_COVERAGE_DAYS
      ) {
        status = 'overstocked';
      } else {
        status = 'healthy';
      }

      let demandLevel: ProductAnalysis['demandLevel'];
      if (rotationRate >= 1) {
        demandLevel = 'high';
      } else if (rotationRate >= 0.3) {
        demandLevel = 'medium';
      } else {
        demandLevel = 'low';
      }

      // Target 30-day demand or at least 2x minStock when critically low/out
      const monthlyDemand = rotationRate * 30;
      const targetStock = Math.max(monthlyDemand, status === 'critical' || status === 'low' ? minStock * 2 : 0);
      const reorderQuantity = Math.max(0, Math.ceil(targetStock - product.stock));

      return {
        product,
        totalSold,
        revenue,
        rotationRate,
        daysUntilStockout,
        status,
        demandLevel,
        reorderQuantity,
      };
    });
  });

  /**
   * Alertas automáticas de stock
   */
  stockAlerts = computed<StockAlert[]>(() => {
    const analytics = this.productAnalytics();
    const alerts: StockAlert[] = [];

    analytics.forEach((analysis) => {
      const { product, status, daysUntilStockout } = analysis;

      // Alerta de stock crítico
      if (status === 'critical' && product.stock > 0) {
        alerts.push({
          id: `alert-critical-${product.id}`,
          product,
          alertType: 'critical',
          message: `¡Stock crítico! Solo quedan ${product.stock} unidades`,
          priority: 'high',
          createdAt: new Date(),
        });
      }

      // Alerta de agotamiento
      if (product.stock === 0) {
        alerts.push({
          id: `alert-stockout-${product.id}`,
          product,
          alertType: 'stockout',
          message: 'Producto agotado. Reabastecer urgente.',
          priority: 'high',
          createdAt: new Date(),
        });
      }

      // Alerta de stock bajo
      if (status === 'low') {
        const defaultThreshold =
          this.productService.lowStockThreshold?.() ?? this.DEFAULT_MIN_STOCK;
        const coverageLabel = Number.isFinite(daysUntilStockout)
          ? `Stock bajo (~${daysUntilStockout} días de cobertura)`
          : `Stock bajo (${product.stock} uds. vs mín. ${product.minStock ?? defaultThreshold})`;
        alerts.push({
          id: `alert-low-${product.id}`,
          product,
          alertType: 'low',
          message: coverageLabel,
          priority: 'medium',
          createdAt: new Date(),
        });
      }

      // Alerta de sobrestock
      if (status === 'overstocked') {
        alerts.push({
          id: `alert-overstock-${product.id}`,
          product,
          alertType: 'overstock',
          message: 'Stock excesivo. Considerar promoción.',
          priority: 'low',
          createdAt: new Date(),
        });
      }
    });

    return alerts.sort((a, b) => {
      const priorityOrder = { high: 0, medium: 1, low: 2 };
      return priorityOrder[a.priority] - priorityOrder[b.priority];
    });
  });

  /**
   * Métricas generales del inventario
   */
  metrics = computed<InventoryMetrics>(() => {
    const analytics = this.productAnalytics();
    const products = this.productService.products().filter((p) => p.status !== 'archived');

    const totalValue = products.reduce((sum: number, p: Product) => sum + p.cost * p.stock, 0);
    const rotations = analytics.map((a) => a.rotationRate).filter((r) => r > 0);
    const averageRotation =
      rotations.length > 0 ? rotations.reduce((sum, r) => sum + r, 0) / rotations.length : 0;

    return {
      totalProducts: products.length,
      totalValue,
      averageRotation,
      criticalProducts: analytics.filter((a) => a.status === 'critical').length,
      lowStockProducts: analytics.filter((a) => a.status === 'low').length,
      overstockedProducts: analytics.filter((a) => a.status === 'overstocked').length,
      outOfStockProducts: products.filter((p: Product) => p.stock === 0).length,
    };
  });

  /**
   * Productos críticos (requieren atención inmediata)
   */
  criticalProducts = computed(() => {
    return this.productAnalytics()
      .filter((a) => a.status === 'critical' || a.product.stock === 0)
      .sort((a, b) => a.product.stock - b.product.stock);
  });

  /**
   * Productos de alta demanda
   */
  highDemandProducts = computed(() => {
    return this.productAnalytics()
      .filter((a) => a.demandLevel === 'high')
      .sort((a, b) => b.rotationRate - a.rotationRate)
      .slice(0, 10);
  });

  /**
   * Productos de baja rotación
   */
  lowRotationProducts = computed(() => {
    return this.productAnalytics()
      .filter((a) => a.demandLevel === 'low' && a.product.stock > 0)
      .sort((a, b) => a.rotationRate - b.rotationRate)
      .slice(0, 10);
  });

  /**
   * Sugerencias de reorden
   */
  reorderSuggestions = computed(() => {
    return this.productAnalytics()
      .filter(
        (a) =>
          a.reorderQuantity > 0 &&
          (a.status === 'critical' || a.status === 'low' || a.product.stock === 0)
      )
      .sort((a, b) => {
        // Priorizar por urgencia (días hasta agotamiento)
        if (a.product.stock === 0) return -1;
        if (b.product.stock === 0) return 1;
        return a.daysUntilStockout - b.daysUntilStockout;
      });
  });

  /**
   * Productos por categoría
   */
  productsByCategory = computed(() => {
    const products = this.productService.products().filter((p) => p.status !== 'archived');
    const categoryMap = new Map<string, Product[]>();

    products.forEach((product) => {
      const existing = categoryMap.get(product.category) || [];
      categoryMap.set(product.category, [...existing, product]);
    });

    return Array.from(categoryMap.entries()).map(([category, items]) => ({
      category,
      count: items.length,
      totalStock: items.reduce((sum, p) => sum + p.stock, 0),
      totalValue: items.reduce((sum, p) => sum + p.cost * p.stock, 0),
    }));
  });

  // 🚨 Las métricas del modelo de Feria y Liquidación han sido migradas al Backend (LiquidacionController)
  // para optimización del Heap Size (RAM) del navegador del cliente. 
  // Usa BackendLiquidacionService.ts en su lugar.
}

