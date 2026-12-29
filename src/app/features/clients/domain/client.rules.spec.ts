import { describe, it, expect } from 'vitest';
import { Client, Sale } from '../../../core/models';
import {
  CLIENT_BOTTOM_SIZES,
  buildClientsExportSections,
  buildWhatsappUrl,
  computeClientTierProgress,
  computeClientsSummary,
  decodeClientPreferences,
  encodeClientPreferences,
  enrichClientsWithSales,
  filterAndSortClients,
  formatRelativeVisit,
  isValidClientEmail,
  isValidClientPhone,
  paginateClients,
  parseClientDate,
} from './client.rules';

const clientsFixture: Client[] = [
  {
    id: 'c1',
    name: 'María Pérez',
    phone: '+51 987 654 321',
    email: 'maria@denraf.pe',
    address: 'Jr. Lima 120',
    sizeTop: 'M',
    sizeBottom: '30',
    stylePreference: 'Urbano',
    totalSpent: 2500,
    totalPurchases: 0,
    lastPurchaseDate: '2026-12-24T22:00:00',
    tier: 'gold',
  },
  {
    id: 'c2',
    name: 'Carlos Quispe',
    phone: '999888777',
    sizeTop: 'L',
    stylePreference: 'Casual',
    totalSpent: 750,
    totalPurchases: 0,
    tier: 'silver',
  },
  {
    id: 'c3',
    name: 'Ana Torres',
    phone: '912345678',
    totalSpent: 120,
    totalPurchases: 0,
    tier: 'nuevo',
  },
];

const salesFixture: Sale[] = [
  {
    id: 's1',
    saleNumber: 'VENTA-001',
    date: new Date('2026-12-25T09:00:00'),
    items: [
      {
        productId: 'p1',
        productName: 'Casaca Bomber',
        quantity: 1,
        size: 'M',
        unitPrice: 180,
        subtotal: 180,
      },
    ],
    subtotal: 180,
    discount: 0,
    tax: 0,
    total: 180,
    paymentMethod: 'yape',
    status: 'completed',
    saleType: 'tienda',
    customer: {
      id: 'c2',
      name: 'Carlos Quispe',
      totalPurchases: 0,
      tier: 'silver',
    },
    createdBy: 'Emerson',
  },
  {
    id: 's2',
    saleNumber: 'VENTA-002',
    date: new Date('2026-12-25T10:00:00'),
    items: [],
    subtotal: 900,
    discount: 0,
    tax: 0,
    total: 900,
    paymentMethod: 'cash',
    status: 'cancelled',
    saleType: 'tienda',
    customer: {
      id: 'c3',
      name: 'Ana Torres',
      totalPurchases: 0,
      tier: 'nuevo',
    },
    createdBy: 'Emerson',
  },
];

describe('client.rules', () => {
  it('normalizes Peruvian and international WhatsApp URLs without duplicating 51', () => {
    expect(buildWhatsappUrl('999 888 777')).toBe('https://wa.me/51999888777');
    expect(buildWhatsappUrl('+51 987 654 321')).toBe('https://wa.me/51987654321');
    expect(buildWhatsappUrl('51912345678', 'Ana Torres')).toContain(
      'https://wa.me/51912345678?text=Hola%20Ana'
    );
  });

  it('parses Spring Boot array dates and compares visits by local calendar day', () => {
    const parsed = parseClientDate([2026, 12, 24, 22, 30, 0]);
    expect(parsed?.getDate()).toBe(24);

    // 22:00 yesterday vs 09:00 today = 11h elapsed, but calendar day is "Ayer"
    const now = new Date(2026, 11, 25, 9, 0, 0);
    expect(formatRelativeVisit(new Date(2026, 11, 24, 22, 0, 0), now)).toBe('Ayer');
    expect(formatRelativeVisit(new Date(2026, 11, 25, 8, 15, 0), now)).toBe('Hoy');
    expect(formatRelativeVisit(null, now)).toBe('Sin compras');
  });

  it('validates optional email and phone digits strictly', () => {
    expect(isValidClientEmail('')).toBe(true);
    expect(isValidClientEmail('cliente@denraf.pe')).toBe(true);
    expect(isValidClientEmail('mal-formato')).toBe(false);

    expect(isValidClientPhone('999 888 777')).toBe(true);
    expect(isValidClientPhone('123')).toBe(false);
  });

  it('enriches clients with valid sales only (excluding cancelled sales)', () => {
    const enriched = enrichClientsWithSales(clientsFixture, salesFixture);
    const carlos = enriched.find((c) => c.id === 'c2')!;
    const ana = enriched.find((c) => c.id === 'c3')!;

    expect(carlos.validSalesCount).toBe(1);
    expect(carlos.recentSales).toHaveLength(1);
    expect(carlos.averageTicket).toBe(750);

    // Ana's S/ 900 cancelled sale MUST be excluded
    expect(ana.validSalesCount).toBe(0);
    expect(ana.effectiveSpent).toBe(120);
    expect(ana.resolvedTier).toBe('nuevo');
  });

  it('computes CRM summary, filters by tier/query, sorts, and paginates accurately', () => {
    const enriched = enrichClientsWithSales(clientsFixture, salesFixture);
    const summary = computeClientsSummary(enriched);

    expect(summary.total).toBe(3);
    expect(summary.vip).toBe(1);
    expect(summary.recurrent).toBe(1);
    expect(summary.nuevo).toBe(1);
    expect(summary.totalLtv).toBe(3370);

    const vipOnly = filterAndSortClients(enriched, '', 'gold', 'ltv');
    expect(vipOnly).toHaveLength(1);
    expect(vipOnly[0].id).toBe('c1');

    const byName = filterAndSortClients(enriched, '', 'all', 'name');
    expect(byName.map((c) => c.id)).toEqual(['c3', 'c2', 'c1']);

    const page1 = paginateClients(byName, 1, 2);
    expect(page1.items).toHaveLength(2);
    expect(page1.totalPages).toBe(2);
    expect(page1.rangeLabel).toBe('1–2 de 3');
  });

  it('computes loyalty tier progression toward Recurrente (>=500) and VIP (>=2000) accurately', () => {
    expect(CLIENT_BOTTOM_SIZES).toContain('26');

    const nuevo = computeClientTierProgress(156);
    expect(nuevo.currentTier).toBe('nuevo');
    expect(nuevo.nextTierLabel).toBe('Recurrente');
    expect(nuevo.remainingAmount).toBe(344);
    expect(nuevo.isMaxTier).toBe(false);

    const exactSilver = computeClientTierProgress(500);
    expect(exactSilver.currentTier).toBe('silver');

    const silver = computeClientTierProgress(1000);
    expect(silver.currentTier).toBe('silver');
    expect(silver.nextTierLabel).toBe('VIP');
    expect(silver.remainingAmount).toBe(1000);

    const vip = computeClientTierProgress(2000);
    expect(vip.currentTier).toBe('gold');
    expect(vip.isMaxTier).toBe(true);
    expect(vip.progressPercent).toBe(100);
  });

  it('infers favorite size/product from valid sales, flags >30d inactivity risk, and adapts WhatsApp copy', () => {
    const now = new Date(2026, 11, 25, 12, 0, 0);
    const dormantVip: Client = {
      ...clientsFixture[0],
      lastPurchaseDate: '2026-11-10T10:00:00',
    };
    const enriched = enrichClientsWithSales([dormantVip, clientsFixture[1]], salesFixture, now);

    const vip = enriched.find((c) => c.id === 'c1')!;
    const carlos = enriched.find((c) => c.id === 'c2')!;

    expect(vip.isAtRisk).toBe(true);
    expect(vip.daysSinceLastPurchase).toBe(45);
    expect(computeClientsSummary(enriched).atRisk).toBe(1);
    expect(filterAndSortClients(enriched, '', 'atRisk', 'ltv').map((c) => c.id)).toEqual(['c1']);
    expect(carlos.inferredTopSize).toBe('M');
    expect(carlos.favoriteProduct).toBe('Casaca Bomber');
    expect(carlos.isAtRisk).toBe(false);

    expect(buildWhatsappUrl('987654321', 'María', { tier: 'gold' })).toContain('cliente%20VIP');
    expect(buildWhatsappUrl('987654321', 'María', { tier: 'gold', isAtRisk: true })).toContain(
      'hace%20tiempo'
    );
  });

  it('encodes and decodes structured fashion preferences to/from Spring Boot List<String> preferences', () => {
    const encoded = encodeClientPreferences({
      sizeTop: 'L',
      sizeBottom: '32',
      stylePreference: 'Urbano',
      notes: 'Prefiere tonos tierra',
    });

    expect(encoded).toEqual([
      'Top:L',
      'Bottom:32',
      'Estilo:Urbano',
      'Nota:Prefiere tonos tierra',
    ]);

    const decoded = decodeClientPreferences(encoded);
    expect(decoded).toEqual({
      sizeTop: 'L',
      sizeBottom: '32',
      stylePreference: 'Urbano',
      notes: 'Prefiere tonos tierra',
    });

    expect(decodeClientPreferences(null)).toEqual({});
    expect(encodeClientPreferences({})).toEqual([]);
  });

  it('builds Resumen CRM and Directorio Clientes export sheets', () => {
    const enriched = enrichClientsWithSales(clientsFixture, salesFixture);
    const sections = buildClientsExportSections(enriched);

    expect(Object.keys(sections)).toEqual(['Resumen CRM', 'Directorio Clientes']);
    expect(sections['Directorio Clientes']).toHaveLength(3);
    expect(sections['Directorio Clientes'][0]['Segmento']).toBe('VIP');
  });
});
