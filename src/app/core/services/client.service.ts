import { Injectable, signal, computed, inject, effect, untracked, DestroyRef } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Client, SpringPage } from '../models';
import { ApiService } from './api.service';
import { ErrorHandlerService } from './error-handler.service';
import { ToastService } from './toast.service';
import { BackendAuthService } from './backend-auth.service';
import { NotificationService } from './notification.service';
import {
  decodeClientPreferences,
  encodeClientPreferences,
  resolveClientTier,
} from '../../features/clients/domain/client.rules';

const SALES_SYNC_CHANNEL = 'denraf-sales-sync';
const PAGE_FETCH_SIZE = 100;

function extractApiErrorMessage(err: unknown, fallback: string): string {
  const errObj = (err as { error?: Record<string, unknown>; message?: string })?.error;
  if (errObj && typeof errObj === 'object') {
    for (const key of ['message', 'mensaje', 'error']) {
      const val = errObj[key];
      if (typeof val === 'string' && val.trim().length > 0) {
        return val.trim();
      }
    }
    const fieldErrors = errObj['errores'];
    if (fieldErrors && typeof fieldErrors === 'object') {
      const first = Object.values(fieldErrors as Record<string, unknown>).find(
        (v) => typeof v === 'string' && v.trim().length > 0
      );
      if (typeof first === 'string') return first.trim();
    }
  }
  return fallback;
}

/**
 * 🚀 ClientService - API REST Architecture
 *
 * Estrategia:
 * 1. API Rest como fuente de verdad (drena todas las páginas de 100 para no truncar carteras >100 clientes).
 * 2. Sincronización en tiempo real multi-pestaña (`BroadcastChannel`) y multi-dispositivo (SSE `sales`).
 * 3. Rollback automático y mensajes exactos de validación/conflicto (`409` teléfono duplicado).
 */
@Injectable({
  providedIn: 'root',
})
export class ClientService {
  private api = inject(ApiService);
  private errorHandler = inject(ErrorHandlerService);
  private toast = inject(ToastService);
  private authService = inject(BackendAuthService);
  private notificationService = inject(NotificationService, { optional: true });
  private destroyRef = inject(DestroyRef);
  private syncChannel: BroadcastChannel | null = null;

  private clientsSignal = signal<Client[]>([]);

  isLoading = signal(false);
  isRefreshing = signal(false);
  isSaving = signal(false);

  constructor() {
    effect(() => {
      const user = this.authService.currentUser();
      untracked(() => {
        if (user) {
          this.loadClients(false);
        } else {
          this.clientsSignal.set([]);
          this.isLoading.set(false);
          this.isRefreshing.set(false);
          this.isSaving.set(false);
        }
      });
    });

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.syncChannel = new BroadcastChannel(SALES_SYNC_CHANNEL);
        this.syncChannel.onmessage = (event: MessageEvent<{ type?: string }>) => {
          if (
            (event.data?.type === 'sales-changed' || event.data?.type === 'clients-changed') &&
            this.authService.currentUser()
          ) {
            this.loadClients(true);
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

    // Multi-device live sync via SSE when sales are created or cancelled on another device
    if (this.notificationService?.latestRealtimeEvent) {
      effect(() => {
        const event = this.notificationService!.latestRealtimeEvent();
        if (!event || event.category !== 'sales') return;
        untracked(() => {
          if (this.authService.currentUser() && !this.isLoading() && !this.isRefreshing()) {
            this.loadClients(true);
          }
        });
      });
    }
  }

  private notifyClientsChanged(): void {
    try {
      this.syncChannel?.postMessage({ type: 'clients-changed' });
    } catch {
      // Ignore closed channel
    }
  }

  // ✅ API pública
  readonly clients = this.clientsSignal.asReadonly();

  totalClients = computed(() => this.clientsSignal().length);

  goldClients = computed(
    () => this.clientsSignal().filter((c) => resolveClientTier(c.totalSpent) === 'gold').length
  );

  silverClients = computed(
    () => this.clientsSignal().filter((c) => resolveClientTier(c.totalSpent) === 'silver').length
  );

  totalClientValue = computed(() =>
    this.clientsSignal().reduce((sum, c) => sum + (c.totalSpent || 0), 0)
  );

  /**
   * Drains all paginated slices (`size=100`, matching Spring Boot `PaginationUtils.MAX_SIZE`)
   * so stores with >100 clients never lose older records in CRM or POS customer lookup.
   */
  private async fetchAllClientsFromServer(): Promise<Client[]> {
    const firstResponse = await firstValueFrom(
      this.api.get<SpringPage<Record<string, unknown>> | Record<string, unknown>[]>('clientes', {
        page: 0,
        size: PAGE_FETCH_SIZE,
        sortBy: 'createdAt',
        sortDir: 'desc',
      })
    );

    if (Array.isArray(firstResponse)) {
      return firstResponse.map((c) => this.mapToClient(c));
    }

    const firstItems = firstResponse?.content ?? [];
    const totalPages =
      firstResponse?.page?.totalPages ?? firstResponse?.totalPages ?? 1;

    if (totalPages <= 1) {
      return firstItems.map((c) => this.mapToClient(c));
    }

    const cappedPages = Math.min(totalPages, 25); // up to 2,500 clients safely
    const remainingPromises: Promise<SpringPage<Record<string, unknown>>>[] = [];
    for (let page = 1; page < cappedPages; page++) {
      remainingPromises.push(
        firstValueFrom(
          this.api.get<SpringPage<Record<string, unknown>>>('clientes', {
            page,
            size: PAGE_FETCH_SIZE,
            sortBy: 'createdAt',
            sortDir: 'desc',
          })
        )
      );
    }

    const remainingPages = await Promise.all(remainingPromises);
    const seen = new Set<string>();
    const merged: Client[] = [];

    for (const raw of [
      ...firstItems,
      ...remainingPages.flatMap((p) => p?.content ?? []),
    ]) {
      const mapped = this.mapToClient(raw);
      if (!seen.has(mapped.id)) {
        seen.add(mapped.id);
        merged.push(mapped);
      }
    }

    return merged;
  }

  private loadClients(silent: boolean = false): void {
    if (silent) {
      this.isRefreshing.set(true);
    } else {
      this.isLoading.set(true);
    }

    this.fetchAllClientsFromServer()
      .then((clients) => {
        this.clientsSignal.set(clients);
      })
      .catch((err) => {
        console.error('❌ Error cargando clientes:', err);
      })
      .finally(() => {
        if (silent) {
          this.isRefreshing.set(false);
        } else {
          this.isLoading.set(false);
        }
      });
  }

  /**
   * 🔄 Forzar recarga desde el servidor
   */
  async forceSync(): Promise<void> {
    this.isRefreshing.set(true);
    try {
      const clients = await this.fetchAllClientsFromServer();
      this.clientsSignal.set(clients);
    } catch (err) {
      console.error('❌ Error sincronizando clientes:', err);
    } finally {
      this.isRefreshing.set(false);
    }
  }

  getClientById(id: string): Client | undefined {
    return this.clientsSignal().find((c) => c.id === id);
  }

  searchClients(query: string): Client[] {
    const q = query.trim().toLowerCase();
    if (!q) return this.clientsSignal();
    return this.clientsSignal().filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.email && c.email.toLowerCase().includes(q))
    );
  }

  createClient(
    data: Omit<Client, 'id' | 'totalSpent' | 'totalPurchases' | 'tier' | 'createdAt' | 'updatedAt'>
  ): void {
    this.createClientAsync(data).catch(() => {});
  }

  async createClientAsync(
    data: Omit<Client, 'id' | 'totalSpent' | 'totalPurchases' | 'tier' | 'createdAt' | 'updatedAt'>
  ): Promise<Client> {
    this.isSaving.set(true);

    const optimisticClient: Client = {
      ...data,
      id: `temp-${Date.now()}`,
      totalSpent: 0,
      totalPurchases: 0,
      tier: 'nuevo',
      createdAt: new Date().toISOString(),
    };

    this.clientsSignal.update((list) => [optimisticClient, ...list]);

    try {
      const saved = await firstValueFrom(
        this.api.post<Record<string, unknown>>('clientes', this.mapToRequest(data))
      );
      const real = this.mapToClient(saved);
      this.clientsSignal.update((list) =>
        list.map((c) => (c.id === optimisticClient.id ? real : c))
      );
      this.toast.success(`Cliente "${real.name}" registrado`);
      this.notifyClientsChanged();
      return real;
    } catch (err) {
      this.clientsSignal.update((list) =>
        list.filter((c) => c.id !== optimisticClient.id)
      );
      const msg = extractApiErrorMessage(err, 'No se pudo guardar el cliente en el servidor.');
      this.errorHandler.handleError(new Error(msg), 'Creación de cliente', 'high');
      throw new Error(msg);
    } finally {
      this.isSaving.set(false);
    }
  }

  updateClient(id: string, data: Partial<Omit<Client, 'id'>>): void {
    this.updateClientAsync(id, data).catch(() => {});
  }

  async updateClientAsync(id: string, data: Partial<Omit<Client, 'id'>>): Promise<Client> {
    const original = this.clientsSignal().find((c) => c.id === id);
    if (!original) {
      throw new Error('Cliente no encontrado');
    }

    this.isSaving.set(true);

    const updated: Client = { ...original, ...data, updatedAt: new Date().toISOString() };
    this.clientsSignal.update((list) => list.map((c) => (c.id === id ? updated : c)));

    try {
      const saved = await firstValueFrom(
        this.api.put<Record<string, unknown>>(
          `clientes/${id}`,
          this.mapToRequest({ ...original, ...data })
        )
      );
      const real = this.mapToClient(saved);
      this.clientsSignal.update((list) => list.map((c) => (c.id === id ? real : c)));
      this.toast.success(`Cliente "${real.name}" actualizado`);
      this.notifyClientsChanged();
      return real;
    } catch (err) {
      this.clientsSignal.update((list) => list.map((c) => (c.id === id ? original : c)));
      const msg = extractApiErrorMessage(
        err,
        'No se pudo actualizar el cliente. Los cambios fueron revertidos.'
      );
      this.errorHandler.handleError(new Error(msg), 'Actualización de cliente', 'high');
      throw new Error(msg);
    } finally {
      this.isSaving.set(false);
    }
  }

  deleteClient(id: string): void {
    this.deleteClientAsync(id).catch(() => {});
  }

  async deleteClientAsync(id: string): Promise<boolean> {
    const original = this.clientsSignal().find((c) => c.id === id);
    if (!original) {
      return false;
    }

    this.isSaving.set(true);
    this.clientsSignal.update((list) => list.filter((c) => c.id !== id));

    try {
      await firstValueFrom(this.api.delete<void>(`clientes/${id}`));
      this.toast.success(`Cliente "${original.name}" eliminado`);
      this.notifyClientsChanged();
      return true;
    } catch (err) {
      this.clientsSignal.update((list) =>
        [...list, original].sort((a, b) => a.name.localeCompare(b.name))
      );
      const msg = extractApiErrorMessage(err, 'No se pudo eliminar el cliente.');
      this.errorHandler.handleError(new Error(msg), 'Eliminación de cliente', 'high');
      return false;
    } finally {
      this.isSaving.set(false);
    }
  }

  updateClientLtvLocally(id: string, purchaseAmount: number): void {
    this.clientsSignal.update((list) =>
      list.map((c) => {
        if (c.id === id) {
          const newTotalSpent = (c.totalSpent || 0) + purchaseAmount;
          return {
            ...c,
            totalSpent: newTotalSpent,
            totalPurchases: (c.totalPurchases || 0) + 1,
            lastPurchaseDate: new Date().toISOString(),
            tier: resolveClientTier(newTotalSpent),
          };
        }
        return c;
      })
    );
  }

  private mapToClient(raw: Record<string, unknown>): Client {
    const totalSpent =
      Number(raw['totalSpent'] ?? raw['totalPurchases'] ?? raw['total_purchases'] ?? 0) || 0;
    const decoded = decodeClientPreferences(raw['preferences']);

    return {
      id: String(raw['id']),
      name: String(raw['name'] ?? raw['nombre'] ?? ''),
      phone: String(raw['phone'] ?? raw['telefono'] ?? ''),
      email: (raw['email'] as string | undefined) ?? undefined,
      address: (raw['address'] ?? raw['direccion']) as string | undefined,
      sizeTop: decoded.sizeTop ?? ((raw['sizeTop'] ?? raw['size_top']) as string | undefined),
      sizeBottom:
        decoded.sizeBottom ?? ((raw['sizeBottom'] ?? raw['size_bottom']) as string | undefined),
      stylePreference:
        decoded.stylePreference ??
        ((raw['stylePreference'] ?? raw['style_preference']) as string | undefined),
      notes: decoded.notes ?? ((raw['notes'] ?? raw['notas']) as string | undefined),
      totalSpent,
      totalPurchases: Number(raw['totalPurchasesCount'] ?? 0) || 0,
      lastPurchaseDate: (raw['lastPurchaseDate'] ?? raw['last_purchase_date']) as
        | string
        | undefined,
      tier: resolveClientTier(totalSpent),
      createdAt: (raw['createdAt'] ?? raw['created_at']) as string | undefined,
      updatedAt: (raw['updatedAt'] ?? raw['updated_at']) as string | undefined,
    };
  }

  private mapToRequest(data: Partial<Client>): Record<string, unknown> {
    return {
      name: data.name?.trim(),
      phone: data.phone?.trim() || null,
      email: data.email?.trim() || null,
      address: data.address?.trim() || null,
      preferences: encodeClientPreferences({
        sizeTop: data.sizeTop,
        sizeBottom: data.sizeBottom,
        stylePreference: data.stylePreference,
        notes: data.notes,
      }),
    };
  }
}
