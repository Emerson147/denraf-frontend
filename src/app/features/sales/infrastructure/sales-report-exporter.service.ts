import { Injectable, inject } from '@angular/core';
import { Sale } from '../../../core/models';
import { LoggerService } from '../../../core/services/logger.service';
import { SettingsService } from '../../../core/services/settings.service';
import { ToastService } from '../../../core/services/toast.service';
import { toLocalDateString } from '../../../core/utils/date.utils';
import { SalesSummary } from '../domain/sales.models';
import {
  computeAccountingSummary,
  formatPaymentMethodLabel,
  formatSpanishDate,
  formatSpanishTime,
  isSaleCancelled,
  parseSaleNotesMetadata,
} from '../domain/sales.rules';

export type VendorNameResolver = (vendedorId?: string) => string;

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function slugifyAscii(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'periodo';
}

/**
 * Infrastructure adapter responsible for building accounting-accurate multi-section sales export
 * datasets (Excel/CSV with real numeric currency values) and generating the Zen PDF report.
 * Cancelled sales are excluded from revenue/ranking aggregations and clearly marked in full ledgers.
 */
@Injectable({
  providedIn: 'root',
})
export class SalesReportExporterService {
  private readonly logger = inject(LoggerService);
  private readonly toastService = inject(ToastService);
  private readonly settingsService = inject(SettingsService);

  buildExportSections(
    sales: readonly Sale[],
    _summary: SalesSummary,
    periodLabel: string,
    getVendorName: VendorNameResolver
  ): Record<string, Record<string, unknown>[]> {
    const accounting = computeAccountingSummary(sales);
    const validSales = sales.filter((s) => !isSaleCancelled(s.status));
    const taxPercent = this.settingsService.config()?.taxPercent ?? 18;

    const byPaymentMethod: Record<string, { count: number; total: number }> = {};
    const byChannel: Record<string, { count: number; total: number }> = {};
    const byVendedor: Record<string, { count: number; total: number }> = {};
    const productMap = new Map<string, { name: string; quantity: number; revenue: number }>();

    for (const s of validSales) {
      const method = formatPaymentMethodLabel(s.paymentMethod);
      if (!byPaymentMethod[method]) byPaymentMethod[method] = { count: 0, total: 0 };
      byPaymentMethod[method].count++;
      byPaymentMethod[method].total += s.total;

      const meta = parseSaleNotesMetadata(s);
      if (!byChannel[meta.channelLabel]) byChannel[meta.channelLabel] = { count: 0, total: 0 };
      byChannel[meta.channelLabel].count++;
      byChannel[meta.channelLabel].total += s.total;

      const vendedor = getVendorName(s.vendedorId);
      if (!byVendedor[vendedor]) byVendedor[vendedor] = { count: 0, total: 0 };
      byVendedor[vendedor].count++;
      byVendedor[vendedor].total += s.total;

      for (const item of s.items) {
        const lineRevenue = item.subtotal || item.unitPrice * item.quantity;
        const existing = productMap.get(item.productId);
        if (existing) {
          existing.quantity += item.quantity;
          existing.revenue += lineRevenue;
        } else {
          productMap.set(item.productId, {
            name: item.productName,
            quantity: item.quantity,
            revenue: lineRevenue,
          });
        }
      }
    }

    const metodoPagoResumen = Object.entries(byPaymentMethod)
      .sort((a, b) => b[1].total - a[1].total)
      .map(([method, stats]) => `${method}: S/ ${stats.total.toFixed(2)} (${stats.count})`)
      .join(' · ');

    const resumenEjecutivo: Record<string, unknown>[] = [
      { Métrica: 'Período', Valor: periodLabel },
      { Métrica: 'Ventas Válidas', Valor: accounting.count },
      { Métrica: 'Ventas Anuladas', Valor: accounting.cancelledCount },
      { Métrica: 'Monto Anulado (S/)', Valor: round2(accounting.cancelledTotal) },
      { Métrica: 'Op. Gravada (S/)', Valor: round2(accounting.subtotal) },
      { Métrica: `IGV ${taxPercent}% (S/)`, Valor: round2(accounting.tax) },
      { Métrica: 'Descuentos (S/)', Valor: round2(accounting.discount) },
      { Métrica: 'Venta Neta Activa (S/)', Valor: round2(accounting.total) },
      { Métrica: 'Ticket Promedio (S/)', Valor: round2(accounting.average) },
      { Métrica: 'Efectivo en Caja (S/)', Valor: round2(accounting.cashTotal) },
      { Métrica: 'Cobros Digitales (S/)', Valor: round2(accounting.digitalTotal) },
      { Métrica: 'Unidades Vendidas', Valor: accounting.totalUnits },
      { Métrica: 'Detalle Métodos de Pago', Valor: metodoPagoResumen || '-' },
      { Métrica: 'Fecha Generación', Valor: `${formatSpanishDate(new Date())} ${formatSpanishTime(new Date())}` },
    ];

    const safeTotal = Math.max(0.01, accounting.total);

    const resumenCanales = Object.entries(byChannel)
      .sort((a, b) => b[1].total - a[1].total)
      .map(([canal, stats]) => ({
        Canal: canal,
        'N° Ventas': stats.count,
        'Total (S/)': round2(stats.total),
        '% Ingresos': `${((stats.total / safeTotal) * 100).toFixed(1)}%`,
      }));

    const resumenVendedores = Object.entries(byVendedor)
      .sort((a, b) => b[1].total - a[1].total)
      .map(([vendedor, stats]) => ({
        Vendedor: vendedor,
        'N° Ventas': stats.count,
        'Total Vendido (S/)': round2(stats.total),
        'Ticket Prom. (S/)': round2(stats.total / Math.max(1, stats.count)),
        '% Ingresos': `${((stats.total / safeTotal) * 100).toFixed(1)}%`,
      }));

    const ventasListado = sales.map((sale) => {
      const meta = parseSaleNotesMetadata(sale);
      const cancelled = isSaleCancelled(sale.status);
      return {
        'N° Venta': sale.saleNumber,
        Comprobante: meta.documentLabel || 'Comprobante',
        Fecha: formatSpanishDate(sale.date),
        Hora: formatSpanishTime(sale.date),
        Canal: meta.channelLabel,
        Vendedor: getVendorName(sale.vendedorId),
        Cliente: sale.customer?.name || 'Clientes Varios',
        Teléfono: sale.customer?.phone || '-',
        Prendas: sale.items.map((i) => `${i.quantity}x ${i.productName}`).join(', '),
        Unidades: sale.items.reduce((sum, i) => sum + i.quantity, 0),
        'Op. Gravada (S/)': round2(sale.subtotal),
        'IGV (S/)': round2(sale.tax),
        'Descuento (S/)': round2(sale.discount || 0),
        'Total (S/)': round2(sale.total),
        'Método Pago': formatPaymentMethodLabel(sale.paymentMethod),
        Estado: cancelled ? 'Anulada' : sale.status === 'pending' ? 'Pendiente' : 'Completada',
        Notas: meta.cleanNote || '-',
      };
    });

    const detalleProductos: Record<string, unknown>[] = [];
    for (const sale of validSales) {
      const meta = parseSaleNotesMetadata(sale);
      for (const item of sale.items) {
        const lineSubtotal = item.subtotal || item.unitPrice * item.quantity;
        detalleProductos.push({
          'N° Venta': sale.saleNumber,
          Fecha: formatSpanishDate(sale.date),
          Canal: meta.channelLabel,
          Vendedor: getVendorName(sale.vendedorId),
          Producto: item.productName,
          Talla: item.size || '-',
          Color: item.color || '-',
          Cantidad: item.quantity,
          'Precio Unit. (S/)': round2(item.unitPrice),
          'Subtotal (S/)': round2(lineSubtotal),
          Cliente: sale.customer?.name || 'Clientes Varios',
        });
      }
    }

    const topProductos = Array.from(productMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 20)
      .map((p, idx) => ({
        '#': idx + 1,
        Producto: p.name,
        'Unidades Vendidas': p.quantity,
        'Ingresos (S/)': round2(p.revenue),
        '% Ingresos': `${((p.revenue / safeTotal) * 100).toFixed(1)}%`,
      }));

    return {
      'Resumen Ejecutivo': resumenEjecutivo,
      'Detalle de Ventas': ventasListado,
      'Detalle Productos': detalleProductos,
      'Resumen por Canal': resumenCanales,
      'Resumen por Vendedor': resumenVendedores,
      'Top Productos': topProductos,
    };
  }

  async exportZenPdf(
    sales: readonly Sale[],
    _summary: SalesSummary,
    periodLabel: string,
    getVendorName: VendorNameResolver
  ): Promise<void> {
    if (sales.length === 0) {
      this.toastService.warning('No hay ventas para exportar');
      return;
    }

    const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
    ]);

    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pw = doc.internal.pageSize.width;
    const ph = doc.internal.pageSize.height;
    let y = 0;

    const colors = {
      stone900: [28, 25, 23] as [number, number, number],
      stone700: [68, 64, 60] as [number, number, number],
      stone600: [87, 83, 78] as [number, number, number],
      stone500: [120, 113, 108] as [number, number, number],
      stone400: [168, 162, 158] as [number, number, number],
      stone300: [214, 211, 209] as [number, number, number],
      stone200: [231, 229, 228] as [number, number, number],
      stone100: [245, 245, 244] as [number, number, number],
      stone50: [250, 250, 249] as [number, number, number],
      teal700: [15, 118, 110] as [number, number, number],
      teal600: [13, 148, 136] as [number, number, number],
      amber600: [217, 119, 6] as [number, number, number],
      emerald600: [5, 150, 105] as [number, number, number],
      rose600: [225, 29, 72] as [number, number, number],
      indigo700: [55, 48, 163] as [number, number, number],
      white: [255, 255, 255] as [number, number, number],
    };

    const margin = { left: 16, right: 16, top: 20 };
    const contentWidth = pw - margin.left - margin.right;
    const taxPercent = this.settingsService.config()?.taxPercent ?? 18;
    const businessName = this.settingsService.config()?.businessName || 'DenRaf';
    const ruc = this.settingsService.config()?.ruc || '20123456789';

    const drawLine = (yPos: number, color = colors.stone200, thickness = 0.3) => {
      doc.setDrawColor(...color);
      doc.setLineWidth(thickness);
      doc.line(margin.left, yPos, pw - margin.right, yPos);
    };

    const drawSectionHeader = (title: string, yPos: number): number => {
      doc.setFillColor(...colors.stone700);
      doc.circle(margin.left + 2, yPos - 1.5, 1.5, 'F');
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...colors.stone900);
      doc.text(title, margin.left + 8, yPos);
      return yPos + 7.5;
    };

    const checkPageBreak = (neededSpace: number): number => {
      if (y + neededSpace > ph - 25) {
        doc.addPage();
        y = margin.top;
      }
      return y;
    };

    const accounting = computeAccountingSummary(sales);
    const validSales = sales.filter((s) => !isSaleCancelled(s.status));
    const ventasCompletadas = validSales.filter((s) => s.status === 'completed');
    const ventasPendientes = validSales.filter((s) => s.status === 'pending');

    const safeTotal = Math.max(0.01, accounting.total);
    const safeCount = Math.max(1, accounting.count);

    const byPaymentMethod: Record<string, { count: number; total: number }> = {};
    const byVendedor: Record<string, { count: number; total: number }> = {};
    const byCanal: Record<string, { count: number; total: number }> = {};
    const customerMap = new Map<string, { name: string; count: number; total: number }>();
    const sizeMap = new Map<string, number>();
    const colorMap = new Map<string, number>();
    const productMap = new Map<string, { name: string; qty: number; revenue: number }>();

    // Aggregate strictly over valid (non-cancelled) sales so every table reconciles with net total
    for (const s of validSales) {
      const method = formatPaymentMethodLabel(s.paymentMethod);
      if (!byPaymentMethod[method]) byPaymentMethod[method] = { count: 0, total: 0 };
      byPaymentMethod[method].count++;
      byPaymentMethod[method].total += s.total;

      const vendedor = getVendorName(s.vendedorId);
      if (!byVendedor[vendedor]) byVendedor[vendedor] = { count: 0, total: 0 };
      byVendedor[vendedor].count++;
      byVendedor[vendedor].total += s.total;

      const meta = parseSaleNotesMetadata(s);
      if (!byCanal[meta.channelLabel]) byCanal[meta.channelLabel] = { count: 0, total: 0 };
      byCanal[meta.channelLabel].count++;
      byCanal[meta.channelLabel].total += s.total;

      const customerName = s.customer?.name || 'Clientes Varios';
      const existingCustomer = customerMap.get(customerName) || {
        name: customerName,
        count: 0,
        total: 0,
      };
      existingCustomer.count++;
      existingCustomer.total += s.total;
      customerMap.set(customerName, existingCustomer);

      for (const item of s.items) {
        const lineRevenue = item.subtotal || item.unitPrice * item.quantity;
        if (item.size) sizeMap.set(item.size, (sizeMap.get(item.size) || 0) + item.quantity);
        if (item.color) colorMap.set(item.color, (colorMap.get(item.color) || 0) + item.quantity);

        const existingProduct = productMap.get(item.productId);
        if (existingProduct) {
          existingProduct.qty += item.quantity;
          existingProduct.revenue += lineRevenue;
        } else {
          productMap.set(item.productId, {
            name: item.productName,
            qty: item.quantity,
            revenue: lineRevenue,
          });
        }
      }
    }

    const topCustomers = Array.from(customerMap.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);
    const topProducts = Array.from(productMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 15);

    // Página 1: Portada + 4 KPIs Contables
    y = 22;
    doc.setFontSize(20);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...colors.stone900);
    doc.text('Historial de Ventas · Reporte Contable', margin.left, y);
    y += 6;

    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...colors.stone500);
    doc.text(`${businessName} · RUC ${ruc} · Excluye anulaciones en totales y rankings`, margin.left, y);
    y += 8;

    drawLine(y, colors.stone300, 0.5);
    y += 7;

    doc.setFontSize(8.5);
    doc.setTextColor(...colors.stone600);
    const now = new Date();
    doc.text(`Generado: ${formatSpanishDate(now)} · ${formatSpanishTime(now)}`, margin.left, y);
    doc.text(`Período: ${periodLabel}`, pw / 2, y);
    y += 10;

    // 4 Fiscal KPI Boxes
    const gap = 3.5;
    const boxW = (contentWidth - gap * 3) / 4;
    const boxH = 27;
    const fiscalCards = [
      {
        label: 'VENTA NETA',
        value: `S/ ${accounting.total.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        sub: `${accounting.count} comprobantes válidos`,
        color: colors.indigo700,
      },
      {
        label: `IGV ${taxPercent}%`,
        value: `S/ ${accounting.tax.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        sub: `Base S/ ${accounting.subtotal.toFixed(2)}`,
        color: colors.stone900,
      },
      {
        label: 'EFECTIVO / DIGITAL',
        value: `S/ ${accounting.cashTotal.toFixed(0)} / ${accounting.digitalTotal.toFixed(0)}`,
        sub: `${accounting.total > 0 ? Math.round((accounting.cashTotal / accounting.total) * 100) : 0}% efec. en caja`,
        color: colors.emerald600,
      },
      {
        label: 'TICKET PROMEDIO',
        value: `S/ ${accounting.average.toFixed(2)}`,
        sub:
          accounting.discount > 0
            ? `Dctos S/ ${accounting.discount.toFixed(2)}`
            : `${accounting.totalUnits} prendas vendidas`,
        color: colors.teal700,
      },
    ];

    fiscalCards.forEach((metric, idx) => {
      const x = margin.left + idx * (boxW + gap);
      doc.setFillColor(...colors.stone100);
      doc.roundedRect(x, y, boxW, boxH, 3, 3, 'F');
      doc.setFontSize(7);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...colors.stone500);
      doc.text(metric.label, x + 3.5, y + 7);
      doc.setFontSize(11.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...metric.color);
      doc.text(metric.value, x + 3.5, y + 16);
      doc.setFontSize(7);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...colors.stone500);
      doc.text(metric.sub, x + 3.5, y + 22.5);
    });
    y += boxH + 10;

    drawLine(y - 3, colors.stone200, 0.2);
    y += 3;
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...colors.emerald600);
    doc.text(`[OK] Completadas: ${ventasCompletadas.length} (S/ ${accounting.total.toFixed(2)})`, margin.left, y);
    doc.setTextColor(...colors.rose600);
    doc.text(
      `[X] Anuladas: ${accounting.cancelledCount}${accounting.cancelledTotal > 0 ? ` (S/ ${accounting.cancelledTotal.toFixed(2)} rev.)` : ''}`,
      margin.left + 74,
      y
    );
    doc.setTextColor(...colors.stone500);
    doc.text(`[...] Pendientes: ${ventasPendientes.length}`, margin.left + 138, y);
    y += 10;

    // Indicadores clave
    y = drawSectionHeader('Indicadores Clave de Desempeño', y);
    const avgItemsPerSale = accounting.count > 0 ? accounting.totalUnits / accounting.count : 0;
    const completionRate = sales.length > 0 ? (ventasCompletadas.length / sales.length) * 100 : 0;
    autoTable(doc, {
      startY: y,
      body: [
        ['Unidades Totales Vendidas', `${accounting.totalUnits} prendas`, 'Volumen neto sin anulaciones'],
        ['Promedio Prendas por Ticket', `${avgItemsPerSale.toFixed(1)} prendas`, 'Tamaño medio de cesta'],
        ['Tasa de Ventas Completadas', `${completionRate.toFixed(1)}%`, `${ventasCompletadas.length} de ${sales.length} operaciones`],
        ['Clientes Atendidos', `${customerMap.size} clientes`, 'Alcance en el período'],
      ],
      theme: 'plain',
      styles: { fontSize: 8, cellPadding: 2, textColor: colors.stone700 },
      columnStyles: {
        0: { fontStyle: 'bold', cellWidth: 52 },
        1: { textColor: colors.teal700, fontStyle: 'bold', cellWidth: 38 },
      },
      margin: { left: margin.left },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;

    // Métodos de pago (porcentaje sobre ingresos reales y encabezados alineados)
    y = drawSectionHeader('Cuadre por Métodos de Pago', y);
    const paymentRows = Object.entries(byPaymentMethod)
      .sort((a, b) => b[1].total - a[1].total)
      .map(([method, stats]) => [
        method,
        stats.count.toString(),
        `S/ ${stats.total.toFixed(2)}`,
        `${((stats.total / safeTotal) * 100).toFixed(1)}%`,
      ]);
    autoTable(doc, {
      startY: y,
      head: [['Método', 'N° Ventas', 'Total', '% Ingresos']],
      body: paymentRows.length > 0 ? paymentRows : [['Sin ventas válidas', '0', 'S/ 0.00', '0.0%']],
      theme: 'plain',
      headStyles: {
        fillColor: colors.stone100,
        textColor: colors.stone700,
        fontStyle: 'bold',
        fontSize: 8,
        cellPadding: 3,
      },
      styles: { fontSize: 8, cellPadding: 2.5, textColor: colors.stone700 },
      columnStyles: {
        0: { cellWidth: 46, halign: 'left' },
        1: { cellWidth: 26, halign: 'center' },
        2: { cellWidth: 36, halign: 'right', fontStyle: 'bold' },
        3: { cellWidth: 26, halign: 'right' },
      },
      didParseCell: (data) => {
        if (data.section === 'head') {
          if (data.column.index === 1) data.cell.styles.halign = 'center';
          if (data.column.index === 2 || data.column.index === 3) data.cell.styles.halign = 'right';
        }
      },
      margin: { left: margin.left, right: margin.right },
      tableWidth: 134,
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;

    // Ranking de clientes
    y = checkPageBreak(45);
    y = drawSectionHeader('Ranking de Mejores Clientes', y);
    autoTable(doc, {
      startY: y,
      head: [['#', 'Cliente', 'Compras', 'Total Invertido', '% Ingresos']],
      body: topCustomers.map((c, idx) => [
        (idx + 1).toString(),
        c.name,
        c.count.toString(),
        `S/ ${c.total.toFixed(2)}`,
        `${((c.total / safeTotal) * 100).toFixed(1)}%`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: colors.stone900, textColor: colors.white, fontSize: 8 },
      styles: { fontSize: 8, cellPadding: 2.2 },
      columnStyles: {
        0: { halign: 'center', cellWidth: 10 },
        2: { halign: 'center', cellWidth: 22 },
        3: { halign: 'right', fontStyle: 'bold', cellWidth: 36 },
        4: { halign: 'right', cellWidth: 24 },
      },
      margin: { left: margin.left, right: margin.right },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;

    // Variantes
    y = checkPageBreak(45);
    y = drawSectionHeader('Preferencia de Variantes (Tallas y Colores)', y);
    const sizeData = Array.from(sizeMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const colorData = Array.from(colorMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const maxLen = Math.max(1, sizeData.length, colorData.length);
    const variantRows: string[][] = [];
    for (let i = 0; i < maxLen; i++) {
      variantRows.push([
        sizeData[i] ? `${sizeData[i][0]} (${sizeData[i][1]} und)` : '—',
        colorData[i] ? `${colorData[i][0]} (${colorData[i][1]} und)` : '—',
      ]);
    }
    autoTable(doc, {
      startY: y,
      head: [['Tallas más vendidas', 'Colores más vendidos']],
      body: variantRows,
      theme: 'plain',
      headStyles: { fillColor: colors.stone100, textColor: colors.stone700, fontStyle: 'bold', fontSize: 8 },
      styles: { fontSize: 8, cellPadding: 2.5, textColor: colors.stone600 },
      margin: { left: margin.left, right: margin.right },
      tableWidth: contentWidth * 0.72,
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;

    // Resumen por Canal de Venta (parseado real: Tienda / Feria / Envío)
    y = checkPageBreak(40);
    y = drawSectionHeader('Resumen por Canal de Venta', y);
    const channelRows = Object.entries(byCanal)
      .sort((a, b) => b[1].total - a[1].total)
      .map(([canal, stats]) => [
        canal,
        stats.count.toString(),
        `S/ ${stats.total.toFixed(2)}`,
        `${((stats.total / safeTotal) * 100).toFixed(1)}%`,
      ]);
    autoTable(doc, {
      startY: y,
      head: [['Canal', 'N° Ventas', 'Total', '% Ingresos']],
      body: channelRows.length > 0 ? channelRows : [['Sin ventas válidas', '0', 'S/ 0.00', '0.0%']],
      theme: 'striped',
      headStyles: { fillColor: colors.stone700, textColor: colors.white, fontStyle: 'bold', fontSize: 8 },
      styles: { fontSize: 8, cellPadding: 2.5 },
      columnStyles: {
        0: { cellWidth: 46 },
        1: { halign: 'center', cellWidth: 26 },
        2: { halign: 'right', cellWidth: 36, fontStyle: 'bold' },
        3: { halign: 'right', cellWidth: 26 },
      },
      margin: { left: margin.left, right: margin.right },
      tableWidth: 134,
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;

    // Rendimiento por Vendedor
    y = checkPageBreak(40);
    y = drawSectionHeader('Rendimiento por Vendedor', y);
    autoTable(doc, {
      startY: y,
      head: [['#', 'Vendedor', 'N° Ventas', 'Total Vendido', 'Ticket Prom.', '% Ingresos']],
      body: Object.entries(byVendedor)
        .sort((a, b) => b[1].total - a[1].total)
        .map(([vendedor, stats], idx) => [
          (idx + 1).toString(),
          vendedor,
          stats.count.toString(),
          `S/ ${stats.total.toFixed(2)}`,
          `S/ ${(stats.total / Math.max(1, stats.count)).toFixed(2)}`,
          `${((stats.total / safeTotal) * 100).toFixed(1)}%`,
        ]),
      theme: 'striped',
      headStyles: { fillColor: colors.stone900, textColor: colors.white, fontStyle: 'bold', fontSize: 8, cellPadding: 3 },
      styles: { fontSize: 8, cellPadding: 2.5, textColor: colors.stone700 },
      alternateRowStyles: { fillColor: colors.stone50 },
      columnStyles: {
        0: { halign: 'center', cellWidth: 10 },
        2: { halign: 'center' },
        3: { halign: 'right', fontStyle: 'bold' },
        4: { halign: 'right' },
        5: { halign: 'right' },
      },
      margin: { left: margin.left, right: margin.right },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;

    // Top productos
    y = checkPageBreak(55);
    y = drawSectionHeader('Top Productos Vendidos', y);
    autoTable(doc, {
      startY: y,
      head: [['#', 'Producto', 'Unidades', 'Ingresos', '% Ingresos']],
      body: topProducts.map((p, idx) => [
        (idx + 1).toString(),
        p.name.length > 35 ? p.name.substring(0, 35) + '...' : p.name,
        p.qty.toString(),
        `S/ ${p.revenue.toFixed(2)}`,
        `${((p.revenue / safeTotal) * 100).toFixed(1)}%`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: colors.teal700, textColor: colors.white, fontStyle: 'bold', fontSize: 8, cellPadding: 3 },
      styles: { fontSize: 8, cellPadding: 2.5, textColor: colors.stone700 },
      alternateRowStyles: { fillColor: colors.stone50 },
      columnStyles: {
        0: { halign: 'center', cellWidth: 10 },
        2: { halign: 'center', cellWidth: 22 },
        3: { halign: 'right', fontStyle: 'bold', cellWidth: 32 },
        4: { halign: 'right', cellWidth: 24 },
      },
      margin: { left: margin.left, right: margin.right },
    });

    // Listado completo de ventas (incluye Canal + Op. Gravada + IGV + Estado)
    doc.addPage();
    y = drawSectionHeader(`Listado Completo de Ventas (${sales.length} registros)`, margin.top);
    autoTable(doc, {
      startY: y,
      head: [['N° Venta', 'Fecha', 'Canal', 'Cliente', 'Pago', 'Base', 'IGV', 'Total', 'Estado']],
      body: sales.map((s) => {
        const meta = parseSaleNotesMetadata(s);
        const cancelled = isSaleCancelled(s.status);
        return [
          s.saleNumber,
          `${formatSpanishDate(s.date).slice(0, 6)} ${formatSpanishTime(s.date)}`,
          meta.channelLabel,
          (s.customer?.name || 'Varios').length > 16
            ? (s.customer?.name || 'Varios').substring(0, 16) + '...'
            : s.customer?.name || 'Varios',
          formatPaymentMethodLabel(s.paymentMethod),
          `S/ ${s.subtotal.toFixed(2)}`,
          `S/ ${s.tax.toFixed(2)}`,
          `S/ ${s.total.toFixed(2)}`,
          cancelled ? 'ANUL' : s.status === 'pending' ? 'PEND' : 'OK',
        ];
      }),
      theme: 'striped',
      headStyles: { fillColor: colors.stone900, textColor: colors.white, fontStyle: 'bold', fontSize: 7, cellPadding: 2.4 },
      styles: { fontSize: 7, cellPadding: 2, overflow: 'linebreak', textColor: colors.stone700 },
      alternateRowStyles: { fillColor: colors.stone50 },
      columnStyles: {
        5: { halign: 'right' },
        6: { halign: 'right' },
        7: { halign: 'right', fontStyle: 'bold' },
        8: { halign: 'center', fontStyle: 'bold' },
      },
      margin: { top: margin.top, left: margin.left, right: margin.right },
      didParseCell: (data) => {
        if (data.column.index === 8 && data.section === 'body') {
          if (data.cell.raw === 'OK') data.cell.styles.textColor = colors.emerald600;
          else if (data.cell.raw === 'ANUL') data.cell.styles.textColor = colors.rose600;
          else if (data.cell.raw === 'PEND') data.cell.styles.textColor = colors.amber600;
        }
      },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12;

    // Detalle de productos por venta (incluye Talla + Color)
    y = checkPageBreak(35);
    y = drawSectionHeader('Detalle de Prendas por Venta (Solo ventas válidas)', y);
    const detalleData: string[][] = [];
    for (const sale of validSales) {
      for (const item of sale.items) {
        const lineSubtotal = item.subtotal || item.unitPrice * item.quantity;
        detalleData.push([
          sale.saleNumber,
          formatSpanishDate(sale.date),
          item.productName.length > 26 ? item.productName.substring(0, 26) + '...' : item.productName,
          item.size || '-',
          item.color || '-',
          item.quantity.toString(),
          `S/ ${item.unitPrice.toFixed(2)}`,
          `S/ ${lineSubtotal.toFixed(2)}`,
        ]);
      }
    }
    autoTable(doc, {
      startY: y,
      head: [['N° Venta', 'Fecha', 'Prenda', 'Talla', 'Color', 'Cant.', 'P. Unit.', 'Subtotal']],
      body: detalleData,
      theme: 'striped',
      headStyles: { fillColor: colors.stone700, textColor: colors.white, fontStyle: 'bold', fontSize: 7, cellPadding: 2.3 },
      styles: { fontSize: 6.8, cellPadding: 1.8, textColor: colors.stone600 },
      alternateRowStyles: { fillColor: colors.stone50 },
      columnStyles: {
        3: { halign: 'center' },
        5: { halign: 'center' },
        6: { halign: 'right' },
        7: { halign: 'right', fontStyle: 'bold' },
      },
      margin: { left: margin.left, right: margin.right },
    });

    // Footers
    const totalPages = (doc.internal as unknown as { getNumberOfPages(): number }).getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setDrawColor(...colors.stone200);
      doc.setLineWidth(0.3);
      doc.line(margin.left, ph - 15, pw - margin.right, ph - 15);
      doc.setFontSize(7);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...colors.stone400);
      doc.text(`${businessName} · Historial Contable · ${periodLabel} (${safeCount} válidas)`, margin.left, ph - 10);
      doc.text(`Página ${p} de ${totalPages}`, pw - margin.right, ph - 10, { align: 'right' });
    }

    const filename = `ventas-denraf-${slugifyAscii(periodLabel)}-${toLocalDateString(now)}.pdf`;
    doc.save(filename);
    this.toastService.success('Reporte PDF contable descargado');
    this.logger.log('PDF contable exportado:', filename);
  }
}
