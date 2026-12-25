import { ApplicationRef, Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { BackendAuthService } from './backend-auth.service';
import { SalesService } from './sales.service';
import { StageOverlayService } from '../dialog/stage-overlay.service';

export type SearchCategory = 'product' | 'client' | 'sale' | 'command' | 'navigation';
export type SearchOpenSource = 'trigger' | 'keyboard';

export interface SearchResult {
  id: string;
  title: string;
  subtitle: string;
  category: SearchCategory;
  icon: string;
  route?: string;
  action?: () => void;
  metadata?: {
    price?: number;
    stock?: number;
    tier?: string;
    total?: number;
    date?: string;
  };
}

export interface Command {
  id: string;
  title: string;
  description: string;
  icon: string;
  keywords: string[];
  adminOnly?: boolean;
  featured?: boolean;
  action: () => void;
}

@Injectable({
  providedIn: 'root',
})
export class SearchService {
  private readonly authService = inject(BackendAuthService);
  private readonly salesService = inject(SalesService);
  private readonly router = inject(Router);
  private readonly stageOverlay = inject(StageOverlayService);
  private readonly appRef = inject(ApplicationRef);

  // Estado reactivo del Command Palette
  readonly isOpen = signal(false);
  readonly isTransitioning = signal(false);
  readonly openSource = signal<SearchOpenSource>('keyboard');
  readonly searchQuery = signal('');

  // Índice completo de módulos y comandos rápidos
  private readonly commands: Command[] = [
    {
      id: 'new-sale',
      title: 'Nueva Venta (POS)',
      description: 'Abrir punto de venta para registrar una venta',
      icon: 'point_of_sale',
      keywords: ['venta', 'pos', 'nueva', 'vender', 'caja', 'cobrar'],
      featured: true,
      action: () => this.router.navigate(['/pos']),
    },
    {
      id: 'dashboard',
      title: 'Dashboard',
      description: 'Resumen e inteligencia de negocios',
      icon: 'dashboard',
      keywords: ['inicio', 'home', 'resumen', 'metricas', 'kpi'],
      adminOnly: true,
      featured: true,
      action: () => this.router.navigate(['/dashboard']),
    },
    {
      id: 'inventory',
      title: 'Productos e Inventario',
      description: 'Administrar catálogo, tallas y stock',
      icon: 'inventory_2',
      keywords: ['inventario', 'productos', 'stock', 'prendas', 'catalogo'],
      featured: true,
      action: () => this.router.navigate(['/inventario/productos']),
    },
    {
      id: 'clients',
      title: 'Clientes',
      description: 'Ver historial y gestionar clientes',
      icon: 'person_search',
      keywords: ['clientes', 'compradores', 'personas', 'crm'],
      featured: true,
      action: () => this.router.navigate(['/clients']),
    },
    {
      id: 'sales-history',
      title: 'Historial de Ventas',
      description: 'Consultar boletas, tickets y anulaciones',
      icon: 'receipt_long',
      keywords: ['historial', 'ventas', 'facturas', 'boletas', 'tickets'],
      adminOnly: true,
      featured: true,
      action: () => this.router.navigate(['/sales']),
    },
    {
      id: 'reports',
      title: 'Reportes',
      description: 'Análisis financiero y exportación',
      icon: 'bar_chart',
      keywords: ['reportes', 'estadisticas', 'excel', 'pdf', 'ganancias'],
      adminOnly: true,
      featured: true,
      action: () => this.router.navigate(['/reports']),
    },
    {
      id: 'inventory-analysis',
      title: 'Análisis de Inventario',
      description: 'Rotación, valoración y alertas de stock',
      icon: 'analytics',
      keywords: ['analisis', 'rotacion', 'valoracion', 'stock bajo'],
      adminOnly: true,
      action: () => this.router.navigate(['/inventario/analisis']),
    },
    {
      id: 'inventory-purchases',
      title: 'Compras de Inventario',
      description: 'Registrar ingresos y reposición de mercadería',
      icon: 'shopping_cart',
      keywords: ['compras', 'proveedores', 'reposicion', 'ingresos'],
      adminOnly: true,
      action: () => this.router.navigate(['/inventario/compras']),
    },
    {
      id: 'goals',
      title: 'Metas y Logros',
      description: 'Seguimiento de objetivos comerciales',
      icon: 'emoji_events',
      keywords: ['metas', 'objetivos', 'logros', 'cuotas'],
      adminOnly: true,
      action: () => this.router.navigate(['/goals']),
    },
    {
      id: 'users',
      title: 'Gestión de Usuarios',
      description: 'Administrar asesores y permisos de tienda',
      icon: 'manage_accounts',
      keywords: ['usuarios', 'equipo', 'roles', 'vendedores', 'admin'],
      adminOnly: true,
      action: () => this.router.navigate(['/users']),
    },
    {
      id: 'settings',
      title: 'Ajustes del Sistema',
      description: 'Apariencia M3, empresa y preferencias',
      icon: 'settings',
      keywords: ['ajustes', 'configuracion', 'tema', 'apariencia', 'empresa'],
      adminOnly: true,
      action: () => this.router.navigate(['/settings']),
    },
  ];

  private readonly availableCommands = computed(() => {
    const isAdmin = this.authService.currentUser()?.rol === 'ADMIN';
    return this.commands.filter((cmd) => !cmd.adminOnly || isAdmin);
  });

  // Índice de productos desde historial cargado
  private readonly products = computed(() => {
    const allSales = this.salesService.allSales();
    const productMap = new Map<string, SearchResult>();

    allSales.forEach((sale) => {
      sale.items.forEach((item) => {
        const existing = productMap.get(item.productId);
        if (existing) {
          existing.metadata!.stock! += item.quantity;
        } else {
          productMap.set(item.productId, {
            id: item.productId,
            title: item.productName,
            subtitle: 'Producto',
            category: 'product',
            icon: 'checkroom',
            route: '/inventario/productos',
            metadata: {
              price: item.unitPrice,
              stock: item.quantity,
            },
          });
        }
      });
    });

    return Array.from(productMap.values());
  });

  // Índice de clientes
  private readonly clients = computed(() => {
    const allSales = this.salesService.allSales();
    const clientMap = new Map<string, SearchResult>();

    allSales.forEach((sale) => {
      if (sale.customer) {
        const existing = clientMap.get(sale.customer.id);
        if (existing) {
          existing.metadata!.total! += sale.total;
        } else {
          clientMap.set(sale.customer.id, {
            id: sale.customer.id,
            title: sale.customer.name,
            subtitle: sale.customer.email || sale.customer.phone || 'Cliente',
            category: 'client',
            icon: 'person',
            route: '/clients',
            metadata: {
              tier: sale.customer.tier || 'Regular',
              total: sale.total,
            },
          });
        }
      }
    });

    return Array.from(clientMap.values());
  });

  // Índice de ventas
  private readonly sales = computed(() => {
    const allSales = this.salesService.allSales();

    return allSales.slice(0, 50).map((sale) => ({
      id: sale.id,
      title: `Venta #${sale.id.slice(0, 8)}`,
      subtitle: sale.customer?.name || 'Cliente sin registro',
      category: 'sale' as SearchCategory,
      icon: 'receipt_long',
      route: '/sales',
      metadata: {
        total: sale.total,
        date: new Date(sale.date).toLocaleDateString('es-PE'),
      },
    }));
  });

  private fuzzyMatch(text: string, query: string): number {
    const normalizedText = text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const normalizedQuery = query
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    if (normalizedText.includes(normalizedQuery)) return 10;

    let score = 0;
    let queryIndex = 0;

    for (let i = 0; i < normalizedText.length && queryIndex < normalizedQuery.length; i++) {
      if (normalizedText[i] === normalizedQuery[queryIndex]) {
        score++;
        queryIndex++;
      }
    }

    return queryIndex === normalizedQuery.length ? score : 0;
  }

  readonly searchResults = computed(() => {
    const query = this.searchQuery().trim();

    if (!query) {
      const featured = this.availableCommands().filter((cmd) => cmd.featured);
      const list = featured.length > 0 ? featured : this.availableCommands();
      return list.slice(0, 6).map((cmd) => ({
        id: cmd.id,
        title: cmd.title,
        subtitle: cmd.description,
        category: 'command' as SearchCategory,
        icon: cmd.icon,
        action: cmd.action,
      }));
    }

    const results: SearchResult[] = [];

    this.availableCommands().forEach((cmd) => {
      const titleScore = this.fuzzyMatch(cmd.title, query);
      const descScore = this.fuzzyMatch(cmd.description, query);
      const keywordScore = Math.max(...cmd.keywords.map((k) => this.fuzzyMatch(k, query)));

      if (titleScore > 0 || descScore > 0 || keywordScore > 0) {
        results.push({
          id: cmd.id,
          title: cmd.title,
          subtitle: cmd.description,
          category: 'command',
          icon: cmd.icon,
          action: cmd.action,
        });
      }
    });

    this.products().forEach((product) => {
      const score = this.fuzzyMatch(product.title, query) + this.fuzzyMatch(product.subtitle, query);
      if (score > 0) results.push(product);
    });

    this.clients().forEach((client) => {
      const score = this.fuzzyMatch(client.title, query) + this.fuzzyMatch(client.subtitle, query);
      if (score > 0) results.push(client);
    });

    this.sales().forEach((sale) => {
      const score = this.fuzzyMatch(sale.title, query) + this.fuzzyMatch(sale.subtitle, query);
      if (score > 0) results.push(sale);
    });

    return results.slice(0, 20);
  });

  readonly groupedResults = computed(() => {
    const results = this.searchResults();
    const grouped: Record<SearchCategory, SearchResult[]> = {
      command: [],
      product: [],
      client: [],
      sale: [],
      navigation: [],
    };

    results.forEach((result) => {
      grouped[result.category].push(result);
    });

    return grouped;
  });

  /** Hybrid open: Container Transform from sidebar/mobile button, instant spring from Ctrl+K */
  open(source: SearchOpenSource = 'keyboard'): void {
    if (this.isOpen()) return;
    this.openSource.set(source);

    if (source === 'trigger') {
      this.isTransitioning.set(true);
      this.appRef.tick();

      this.stageOverlay.runViewTransition(
        () => this.isOpen.set(true),
        () => this.isTransitioning.set(false),
        { rootClass: 'vt-search-palette' }
      );
      return;
    }

    this.isTransitioning.set(false);
    this.isOpen.set(true);
  }

  close(animateBack = true): void {
    if (!this.isOpen()) return;

    if (animateBack && this.openSource() === 'trigger') {
      this.isTransitioning.set(true);
      this.appRef.tick();

      this.stageOverlay.runViewTransition(
        () => {
          this.isOpen.set(false);
          this.searchQuery.set('');
        },
        () => this.isTransitioning.set(false),
        { rootClass: 'vt-search-palette', isExiting: true }
      );
      return;
    }

    this.isTransitioning.set(false);
    this.isOpen.set(false);
    this.searchQuery.set('');
  }

  toggle(source: SearchOpenSource = 'keyboard'): void {
    if (this.isOpen()) {
      this.close(source === 'trigger');
    } else {
      this.open(source);
    }
  }

  executeResult(result: SearchResult): void {
    // Close without reverse Container Transform so Angular Router View Transition runs cleanly
    this.close(false);
    if (result.action) {
      result.action();
    } else if (result.route) {
      this.router.navigate([result.route]);
    }
  }
}
