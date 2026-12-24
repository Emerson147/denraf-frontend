import { Injectable, inject } from '@angular/core';
import { Sale } from '../../../core/models';
import { LoggerService } from '../../../core/services/logger.service';
import { ToastService } from '../../../core/services/toast.service';
import { toLocalDateString } from '../../../core/utils/date.utils';
import { SalesSummary } from '../domain/sales.models';
import { formatPaymentMethodLabel } from '../domain/sales.rules';

export type VendorNameResolver = (vendedorId?: string) => string;

/**
 * Infrastructure adapter responsible for building multi-section sales export datasets
 * and generating the Zen PDF report via lazy-loaded jsPDF.
 */
@Injectable({
  providedIn: 'root',
})
export class SalesReportExporterService {
  private logger = inject(LoggerService);
  private toastService = inject(ToastService);

  buildExportSections(
    sales: readonly Sale[],
    summary: SalesSummary,
    periodLabel: string,
    getVendorName: VendorNameResolver
  ): Record<string, Record<string, unknown>[]> {
    const ventasCompletadas = sales.filter((s) => s.status === 'completed');
    const ventasAnuladas = sales.filter((s) => s.status === 'cancelled');

    const byPaymentMethod: Record<string, number> = {};
    sales.forEach((s) => {
      const method = formatPaymentMethodLabel(s.paymentMethod);
      byPaymentMethod[method] = (byPaymentMethod[method] || 0) + 1;
    });
    const metodoPago = Object.entries(byPaymentMethod)
      .map(([method, count]) => `${method}: ${count}`)
      .join(', ');

    const resumenEjecutivo = [
      { Métrica: 'Período', Valor: periodLabel },
      { Métrica: 'Total Ventas', Valor: summary.count.toString() },
      { Métrica: 'Ventas Completadas', Valor: ventasCompletadas.length.toString() },
      { Métrica: 'Ventas Anuladas', Valor: ventasAnuladas.length.toString() },
      { Métrica: 'Ingresos Totales', Valor: `S/ ${summary.total.toFixed(2)}` },
      { Métrica: 'Ticket Promedio', Valor: `S/ ${summary.average.toFixed(2)}` },
      { Métrica: 'Métodos de Pago', Valor: metodoPago },
      { Métrica: 'Fecha Generación', Valor: new Date().toLocaleString('es-PE') },
    ];

    const byVendedor: Record<string, { count: number; total: number }> = {};
    sales.forEach((s) => {
      const vendedor = getVendorName(s.vendedorId);
      if (!byVendedor[vendedor]) byVendedor[vendedor] = { count: 0, total: 0 };
      byVendedor[vendedor].count++;
      byVendedor[vendedor].total += s.total;
    });
    const resumenVendedores = Object.entries(byVendedor).map(([vendedor, stats]) => ({
      Vendedor: vendedor,
      'N° Ventas': stats.count,
      'Total Vendido': `S/ ${stats.total.toFixed(2)}`,
      Promedio: `S/ ${(stats.total / stats.count).toFixed(2)}`,
    }));

    const ventasListado = sales.map((sale) => ({
      'N° Venta': sale.saleNumber,
      Fecha: new Date(sale.date).toLocaleDateString('es-PE'),
      Hora: new Date(sale.date).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }),
      Vendedor: getVendorName(sale.vendedorId),
      Cliente: sale.customer?.name || 'Cliente General',
      Teléfono: sale.customer?.phone || '-',
      Productos: sale.items.map((i) => `${i.quantity}x ${i.productName}`).join(', '),
      'N° Items': sale.items.reduce((sum, i) => sum + i.quantity, 0),
      Subtotal: `S/ ${sale.subtotal.toFixed(2)}`,
      IGV: `S/ ${(sale.total - sale.subtotal).toFixed(2)}`,
      Descuento: sale.discount > 0 ? `S/ ${sale.discount.toFixed(2)}` : '-',
      Total: `S/ ${sale.total.toFixed(2)}`,
      'Método Pago': formatPaymentMethodLabel(sale.paymentMethod),
      'Tipo Venta':
        sale.saleType === 'feria-acobamba'
          ? 'Feria Acobamba'
          : sale.saleType === 'feria-paucara'
            ? 'Feria Paucara'
            : 'Tienda',
      Estado:
        sale.status === 'completed'
          ? 'Completada'
          : sale.status === 'pending'
            ? 'Pendiente'
            : 'Anulada',
      Notas: sale.notes || '-',
    }));

    const detalleProductos: Record<string, unknown>[] = [];
    sales.forEach((sale) => {
      sale.items.forEach((item) => {
        detalleProductos.push({
          'N° Venta': sale.saleNumber,
          Fecha: new Date(sale.date).toLocaleDateString('es-PE'),
          Vendedor: getVendorName(sale.vendedorId),
          Producto: item.productName,
          Talla: item.size || '-',
          Color: item.color || '-',
          Cantidad: item.quantity,
          'Precio Unit.': `S/ ${item.unitPrice.toFixed(2)}`,
          Subtotal: `S/ ${item.subtotal.toFixed(2)}`,
          Cliente: sale.customer?.name || 'Cliente General',
        });
      });
    });

    const productMap = new Map<string, { name: string; quantity: number; revenue: number }>();
    sales.forEach((sale) => {
      sale.items.forEach((item) => {
        const existing = productMap.get(item.productId);
        if (existing) {
          existing.quantity += item.quantity;
          existing.revenue += item.subtotal;
        } else {
          productMap.set(item.productId, {
            name: item.productName,
            quantity: item.quantity,
            revenue: item.subtotal,
          });
        }
      });
    });
    const topProductos = Array.from(productMap.values())
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 20)
      .map((p, idx) => ({
        '#': idx + 1,
        Producto: p.name,
        'Unidades Vendidas': p.quantity,
        Ingresos: `S/ ${p.revenue.toFixed(2)}`,
      }));

    return {
      'Resumen Ejecutivo': resumenEjecutivo,
      'Resumen por Vendedor': resumenVendedores,
      'Detalle de Ventas': ventasListado,
      'Detalle Productos': detalleProductos,
      'Top Productos': topProductos,
    };
  }

  async exportZenPdf(
    sales: readonly Sale[],
    summary: SalesSummary,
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
      white: [255, 255, 255] as [number, number, number],
    };

    const margin = { left: 16, right: 16, top: 20 };
    const contentWidth = pw - margin.left - margin.right;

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
      return yPos + 8;
    };

    const checkPageBreak = (neededSpace: number): number => {
      if (y + neededSpace > ph - 25) {
        doc.addPage();
        y = margin.top;
      }
      return y;
    };

    const safeCount = Math.max(1, summary.count);
    const safeTotal = Math.max(1, summary.total);

    const ventasCompletadas = sales.filter((s) => s.status === 'completed');
    const ventasAnuladas = sales.filter((s) => s.status === 'cancelled');
    const totalCompletadas = ventasCompletadas.reduce((sum, s) => sum + s.total, 0);

    const byPaymentMethod: Record<string, { count: number; total: number }> = {};
    const byVendedor: Record<string, { count: number; total: number }> = {};
    const byTipoVenta: Record<string, { count: number; total: number }> = {};
    const customerMap = new Map<string, { name: string; count: number; total: number }>();
    const sizeMap = new Map<string, number>();
    const colorMap = new Map<string, number>();
    const productMap = new Map<string, { name: string; qty: number; revenue: number }>();
    let totalItemsSold = 0;

    sales.forEach((s) => {
      const method = formatPaymentMethodLabel(s.paymentMethod);
      if (!byPaymentMethod[method]) byPaymentMethod[method] = { count: 0, total: 0 };
      byPaymentMethod[method].count++;
      byPaymentMethod[method].total += s.total;

      const vendedor = getVendorName(s.vendedorId);
      if (!byVendedor[vendedor]) byVendedor[vendedor] = { count: 0, total: 0 };
      byVendedor[vendedor].count++;
      byVendedor[vendedor].total += s.total;

      const tipo =
        s.saleType === 'feria-acobamba'
          ? 'Feria Acobamba'
          : s.saleType === 'feria-paucara'
            ? 'Feria Paucara'
            : 'Tienda';
      if (!byTipoVenta[tipo]) byTipoVenta[tipo] = { count: 0, total: 0 };
      byTipoVenta[tipo].count++;
      byTipoVenta[tipo].total += s.total;

      const customerName = s.customer?.name || 'Cliente General';
      const existingCustomer = customerMap.get(customerName) || {
        name: customerName,
        count: 0,
        total: 0,
      };
      existingCustomer.count++;
      existingCustomer.total += s.total;
      customerMap.set(customerName, existingCustomer);

      s.items.forEach((item) => {
        totalItemsSold += item.quantity;
        if (item.size) sizeMap.set(item.size, (sizeMap.get(item.size) || 0) + item.quantity);
        if (item.color) colorMap.set(item.color, (colorMap.get(item.color) || 0) + item.quantity);

        const existingProduct = productMap.get(item.productId);
        if (existingProduct) {
          existingProduct.qty += item.quantity;
          existingProduct.revenue += item.subtotal;
        } else {
          productMap.set(item.productId, {
            name: item.productName,
            qty: item.quantity,
            revenue: item.subtotal,
          });
        }
      });
    });

    const topCustomers = Array.from(customerMap.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);
    const topProducts = Array.from(productMap.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 15);

    // Página 1: Portada + Resumen Ejecutivo
    y = 22;
    doc.setFontSize(22);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...colors.stone900);
    doc.text('Historial de Ventas', margin.left, y);
    y += 6;

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...colors.stone500);
    doc.text('DenRaf · Reporte detallado de transacciones', margin.left, y);
    y += 10;

    drawLine(y, colors.stone300, 0.5);
    y += 8;

    doc.setFontSize(9);
    doc.setTextColor(...colors.stone600);
    const dateGenerated = new Date().toLocaleString('es-PE', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    doc.text(`Generado: ${dateGenerated}`, margin.left, y);
    doc.text(`Período: ${periodLabel}`, pw / 2, y);
    y += 12;

    const metricBoxWidth = (contentWidth - 10) / 3;
    const metricBoxHeight = 28;
    const metrics = [
      { label: 'Total Ventas', value: summary.count.toString(), unit: 'transacciones', color: colors.stone700 },
      { label: 'Ingresos', value: `S/ ${summary.total.toLocaleString('es-PE', { minimumFractionDigits: 2 })}`, unit: '', color: colors.amber600 },
      { label: 'Ticket Promedio', value: `S/ ${summary.average.toFixed(2)}`, unit: '', color: colors.teal600 },
    ];

    metrics.forEach((metric, idx) => {
      const x = margin.left + idx * (metricBoxWidth + 5);
      doc.setFillColor(...colors.stone100);
      doc.roundedRect(x, y, metricBoxWidth, metricBoxHeight, 3, 3, 'F');
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...colors.stone500);
      doc.text(metric.label.toUpperCase(), x + 5, y + 8);
      doc.setFontSize(14);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...metric.color);
      doc.text(metric.value, x + 5, y + 18);
      if (metric.unit) {
        doc.setFontSize(7);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...colors.stone400);
        doc.text(metric.unit, x + 5, y + 24);
      }
    });
    y += metricBoxHeight + 12;

    drawLine(y - 4, colors.stone200, 0.2);
    y += 4;
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    const ventasPendientes = sales.filter((s) => s.status === 'pending').length;
    doc.setTextColor(...colors.emerald600);
    doc.text(`[OK] Completadas: ${ventasCompletadas.length} (S/ ${totalCompletadas.toFixed(2)})`, margin.left, y);
    doc.setTextColor(...colors.rose600);
    doc.text(`[X] Anuladas: ${ventasAnuladas.length}`, margin.left + 80, y);
    doc.setTextColor(...colors.stone500);
    doc.text(`[...] Pendientes: ${ventasPendientes}`, margin.left + 120, y);
    y += 12;

    // KPIs
    y = drawSectionHeader('Indicadores Clave de Desempeño', y);
    const avgItemsPerSale = summary.count > 0 ? totalItemsSold / summary.count : 0;
    autoTable(doc, {
      startY: y,
      body: [
        ['Unidades Totales Vendidas', `${totalItemsSold} unidades`, 'Volumen total de productos'],
        ['Promedio Ítems por Ticket', `${avgItemsPerSale.toFixed(1)} productos`, 'Diversidad de compra'],
        ['Tasa de Ventas Completadas', `${((ventasCompletadas.length / safeCount) * 100).toFixed(1)}%`, 'Efectividad de cierre'],
        ['Clientes Atendidos', `${customerMap.size} clientes`, 'Alcance de audiencia'],
      ],
      theme: 'plain',
      styles: { fontSize: 8, cellPadding: 2, textColor: colors.stone700 },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 50 }, 1: { textColor: colors.teal700, fontStyle: 'bold', cellWidth: 40 } },
      margin: { left: margin.left },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12;

    // Métodos de pago
    y = drawSectionHeader('Métodos de Pago', y);
    autoTable(doc, {
      startY: y,
      head: [['Método', 'N° Ventas', 'Total', '%']],
      body: Object.entries(byPaymentMethod).map(([method, stats]) => [
        method,
        stats.count.toString(),
        `S/ ${stats.total.toFixed(2)}`,
        `${((stats.count / safeCount) * 100).toFixed(1)}%`,
      ]),
      theme: 'plain',
      headStyles: { fillColor: colors.stone100, textColor: colors.stone700, fontStyle: 'bold', fontSize: 8, cellPadding: 3 },
      styles: { fontSize: 8, cellPadding: 2.5, textColor: colors.stone700 },
      columnStyles: { 0: { cellWidth: 45 }, 1: { halign: 'center', cellWidth: 25 }, 2: { halign: 'right', cellWidth: 35, fontStyle: 'bold' }, 3: { halign: 'center', cellWidth: 20 } },
      margin: { left: margin.left, right: margin.right },
      tableWidth: contentWidth * 0.7,
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;

    // Ranking de clientes
    y = checkPageBreak(50);
    y = drawSectionHeader('Ranking de Mejores Clientes', y);
    autoTable(doc, {
      startY: y,
      head: [['#', 'Cliente', 'Visitas', 'Total Invertido', '%']],
      body: topCustomers.map((c, idx) => [
        (idx + 1).toString(),
        c.name,
        c.count.toString(),
        `S/ ${c.total.toFixed(2)}`,
        `${((c.total / safeTotal) * 100).toFixed(1)}%`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: colors.stone900, textColor: colors.white, fontSize: 8 },
      styles: { fontSize: 8, cellPadding: 2 },
      columnStyles: { 0: { halign: 'center', cellWidth: 10 }, 3: { halign: 'right', fontStyle: 'bold' }, 4: { halign: 'center' } },
      margin: { left: margin.left, right: margin.right },
      tableWidth: contentWidth * 0.9,
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12;

    // Variantes
    y = checkPageBreak(50);
    y = drawSectionHeader('Preferencia de Variantes (Tallas y Colores)', y);
    const sizeData = Array.from(sizeMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const colorData = Array.from(colorMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const maxLen = Math.max(sizeData.length, colorData.length);
    const variantRows: string[][] = [];
    for (let i = 0; i < maxLen; i++) {
      variantRows.push([
        sizeData[i] ? `${sizeData[i][0]} (${sizeData[i][1]} und)` : '',
        colorData[i] ? `${colorData[i][0]} (${colorData[i][1]} und)` : '',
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
      tableWidth: contentWidth * 0.7,
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12;

    // Tipos de venta
    y = checkPageBreak(40);
    y = drawSectionHeader('Resumen por Tipo de Venta', y);
    autoTable(doc, {
      startY: y,
      head: [['Tipo Venta', 'N° Ventas', 'Total', '% Ingresos']],
      body: Object.entries(byTipoVenta).map(([tipo, stats]) => [
        tipo,
        stats.count.toString(),
        `S/ ${stats.total.toFixed(2)}`,
        `${((stats.total / safeTotal) * 100).toFixed(1)}%`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: colors.stone700, textColor: colors.white, fontStyle: 'bold', fontSize: 8 },
      styles: { fontSize: 8, cellPadding: 2.5 },
      columnStyles: { 0: { cellWidth: 50 }, 1: { halign: 'center', cellWidth: 25 }, 2: { halign: 'right', cellWidth: 35, fontStyle: 'bold' }, 3: { halign: 'center', cellWidth: 25 } },
      margin: { left: margin.left, right: margin.right },
      tableWidth: contentWidth * 0.8,
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12;

    // Vendedores
    y = checkPageBreak(40);
    y = drawSectionHeader('Rendimiento por Vendedor', y);
    autoTable(doc, {
      startY: y,
      head: [['#', 'Vendedor', 'N° Ventas', 'Total Vendido', 'Ticket Prom.', '% Total']],
      body: Object.entries(byVendedor)
        .sort((a, b) => b[1].total - a[1].total)
        .map(([vendedor, stats], idx) => [
          (idx + 1).toString(),
          vendedor,
          stats.count.toString(),
          `S/ ${stats.total.toFixed(2)}`,
          `S/ ${(stats.total / stats.count).toFixed(2)}`,
          `${((stats.total / safeTotal) * 100).toFixed(1)}%`,
        ]),
      theme: 'striped',
      headStyles: { fillColor: colors.stone900, textColor: colors.white, fontStyle: 'bold', fontSize: 8, cellPadding: 3 },
      styles: { fontSize: 8, cellPadding: 2.5, textColor: colors.stone700 },
      alternateRowStyles: { fillColor: colors.stone50 },
      margin: { left: margin.left, right: margin.right },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12;

    // Top productos
    y = checkPageBreak(60);
    y = drawSectionHeader('Top Productos Vendidos', y);
    autoTable(doc, {
      startY: y,
      head: [['#', 'Producto', 'Unidades', 'Ingresos']],
      body: topProducts.map((p, idx) => [
        (idx + 1).toString(),
        p.name.length > 35 ? p.name.substring(0, 35) + '...' : p.name,
        p.qty.toString(),
        `S/ ${p.revenue.toFixed(2)}`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: colors.teal700, textColor: colors.white, fontStyle: 'bold', fontSize: 8, cellPadding: 3 },
      styles: { fontSize: 8, cellPadding: 2.5, textColor: colors.stone700 },
      alternateRowStyles: { fillColor: colors.stone50 },
      margin: { left: margin.left, right: margin.right },
    });

    // Listado completo de ventas
    doc.addPage();
    y = drawSectionHeader(`Listado Completo de Ventas (${sales.length} registros)`, margin.top);
    autoTable(doc, {
      startY: y,
      head: [['N° Venta', 'Fecha', 'Hora', 'Vendedor', 'Cliente', 'Items', 'Pago', 'Total', 'Estado']],
      body: sales.map((s) => [
        s.saleNumber,
        new Date(s.date).toLocaleDateString('es-PE'),
        new Date(s.date).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }),
        getVendorName(s.vendedorId),
        (s.customer?.name || 'General').length > 18
          ? (s.customer?.name || 'General').substring(0, 18) + '...'
          : s.customer?.name || 'General',
        s.items.length.toString(),
        formatPaymentMethodLabel(s.paymentMethod),
        `S/ ${s.total.toFixed(2)}`,
        s.status === 'completed' ? 'OK' : s.status === 'cancelled' ? 'ANUL' : 'PEND',
      ]),
      theme: 'striped',
      headStyles: { fillColor: colors.stone900, textColor: colors.white, fontStyle: 'bold', fontSize: 7, cellPadding: 2.5 },
      styles: { fontSize: 7, cellPadding: 2, overflow: 'linebreak', textColor: colors.stone700 },
      alternateRowStyles: { fillColor: colors.stone50 },
      margin: { top: margin.top, left: margin.left, right: margin.right },
      didParseCell: (data) => {
        if (data.column.index === 8 && data.section === 'body') {
          if (data.cell.raw === 'OK') data.cell.styles.textColor = colors.emerald600;
          else if (data.cell.raw === 'ANUL') data.cell.styles.textColor = colors.rose600;
          else if (data.cell.raw === 'PEND') data.cell.styles.textColor = colors.amber600;
        }
      },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 15;

    // Detalle de productos por venta
    y = checkPageBreak(30);
    if (y < 50) {
      doc.addPage();
      y = margin.top;
    }
    y = drawSectionHeader('Detalle de Productos por Venta', y);
    const detalleData: string[][] = [];
    sales.forEach((sale) => {
      sale.items.forEach((item) => {
        detalleData.push([
          sale.saleNumber,
          new Date(sale.date).toLocaleDateString('es-PE'),
          item.productName.length > 28 ? item.productName.substring(0, 28) + '...' : item.productName,
          item.size || '-',
          item.quantity.toString(),
          `S/ ${item.unitPrice.toFixed(2)}`,
          `S/ ${item.subtotal.toFixed(2)}`,
        ]);
      });
    });
    autoTable(doc, {
      startY: y,
      head: [['N° Venta', 'Fecha', 'Producto', 'Talla', 'Cant.', 'P. Unit.', 'Subtotal']],
      body: detalleData,
      theme: 'striped',
      headStyles: { fillColor: colors.stone700, textColor: colors.white, fontStyle: 'bold', fontSize: 7, cellPadding: 2.5 },
      styles: { fontSize: 6.5, cellPadding: 1.8, textColor: colors.stone600 },
      alternateRowStyles: { fillColor: colors.stone50 },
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
      doc.text(`DenRaf · Historial de Ventas · ${periodLabel}`, margin.left, ph - 10);
      doc.text(`Página ${p} de ${totalPages}`, pw - margin.right, ph - 10, { align: 'right' });
    }

    const filename = `ventas-denraf-${periodLabel.toLowerCase().replace(/\s+/g, '-')}-${toLocalDateString(new Date())}.pdf`;
    doc.save(filename);
    this.logger.log('PDF Zen exportado:', filename);
  }
}
