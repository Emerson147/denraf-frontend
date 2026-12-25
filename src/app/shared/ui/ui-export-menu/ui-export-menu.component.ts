import {
  Component,
  Input,
  Output,
  EventEmitter,
  ElementRef,
  ViewChild,
  ViewChildren,
  QueryList,
  signal,
  computed,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ExportService } from '../../../core/services/export.service';
import { ToastService } from '../../../core/services/toast.service';
import { toLocalDateString } from '../../../core/utils/date.utils';
import { ClickOutsideDirective } from '../../directives/click-outside/click-outside.component';
import { ThemeService } from '../../../core/theme/theme.service';
import { M3ButtonComponent } from '../../components/button/button.component';

function sanitizeSheetName(raw: string): string {
  return raw.replace(/[:\\/?*[\]]/g, '').trim().slice(0, 31) || 'Hoja';
}

function isCurrencyHeader(header: string): boolean {
  const lower = header.toLowerCase();
  return (
    lower.includes('(s/)') ||
    lower.includes('total') ||
    lower.includes('subtotal') ||
    lower.includes('gravada') ||
    lower.includes('igv') ||
    lower.includes('descuento') ||
    lower.includes('ingresos') ||
    lower.includes('precio') ||
    lower.includes('prom')
  );
}

export interface ExportOption {
  id: string;
  label: string;
  icon: string;
  description: string;
  format: 'excel' | 'pdf' | 'csv';
}

@Component({
  selector: 'app-ui-export-menu',
  standalone: true,
  imports: [CommonModule, ClickOutsideDirective, M3ButtonComponent],
  templateUrl: './ui-export-menu.component.html',
  styleUrl: './ui-export-menu.component.css',
})
export class UiExportMenuComponent {
  @Input() data: any = [];
  @Input() type: 'dashboard' | 'sales' | 'inventory' | 'clients' | 'reports' = 'sales';
  @Input() mini: boolean = false;
  @Output() pdfExport = new EventEmitter<void>();
  @Output() excelExport = new EventEmitter<void>();

  isOpen = signal(false);
  @ViewChild('triggerWrap') triggerWrap?: ElementRef<HTMLElement>;
  @ViewChildren('menuItemBtn') menuItemBtns?: QueryList<ElementRef<HTMLButtonElement>>;

  private exportService = inject(ExportService);
  private toastService = inject(ToastService);
  themeService = inject(ThemeService);
  isDarkMode = computed(() => this.themeService.darkMode());

  get recordCount(): number {
    if (Array.isArray(this.data)) return this.data.length;
    if (this.data && typeof this.data === 'object') {
      const firstList = Object.values(this.data).find((v) => Array.isArray(v)) as unknown[] | undefined;
      return firstList?.length ?? 0;
    }
    return 0;
  }

  get exportOptions(): ExportOption[] {
    return [
      {
        id: 'excel',
        label: 'Excel',
        icon: 'description',
        description: 'Libro editable .xlsx',
        format: 'excel',
      },
      {
        id: 'csv',
        label: 'CSV',
        icon: 'table_chart',
        description: 'Valores separados por comas',
        format: 'csv',
      },
      {
        id: 'pdf',
        label: 'PDF',
        icon: 'picture_as_pdf',
        description: 'Reporte ejecutivo portable',
        format: 'pdf',
      },
    ];
  }

  toggleDropdown(): void {
    const next = !this.isOpen();
    this.isOpen.set(next);
    if (next) {
      setTimeout(() => this.focusMenuItem(0), 0);
    }
  }

  closeDropdown(restoreFocus = false): void {
    if (!this.isOpen()) return;
    this.isOpen.set(false);
    if (restoreFocus) {
      const btn = this.triggerWrap?.nativeElement?.querySelector('button');
      btn?.focus();
    }
  }

  onTriggerKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!this.isOpen()) {
        this.isOpen.set(true);
        const index = event.key === 'ArrowUp' ? this.exportOptions.length - 1 : 0;
        setTimeout(() => this.focusMenuItem(index), 0);
      }
    } else if (event.key === 'Escape' && this.isOpen()) {
      event.preventDefault();
      this.closeDropdown(true);
    }
  }

  onMenuKeydown(event: KeyboardEvent): void {
    const items = this.menuItemBtns?.toArray() ?? [];
    if (items.length === 0) return;
    const currentIndex = items.findIndex((ref) => ref.nativeElement === document.activeElement);

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeDropdown(true);
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.focusMenuItem((currentIndex + 1) % items.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.focusMenuItem((currentIndex - 1 + items.length) % items.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      this.focusMenuItem(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      this.focusMenuItem(items.length - 1);
    } else if (event.key === 'Tab') {
      this.closeDropdown(false);
    }
  }

  private focusMenuItem(index: number): void {
    const items = this.menuItemBtns?.toArray() ?? [];
    items[index]?.nativeElement?.focus();
  }

  handleExport(option: ExportOption): void {
    if (!this.data || this.recordCount === 0) {
      this.toastService.warning('No hay registros disponibles para exportar');
      this.closeDropdown(true);
      return;
    }

    const timestamp = toLocalDateString(new Date());
    const filename = `${this.type}-${timestamp}`;
    const isMultiSectionReport = !Array.isArray(this.data) && typeof this.data === 'object';

    switch (option.format) {
      case 'excel':
        if (this.excelExport.observed) {
          this.excelExport.emit();
        } else if (isMultiSectionReport) {
          this.exportMultiSectionToExcel(this.data, filename);
        } else {
          this.exportService.exportToExcel(this.data as any[], filename);
        }
        break;

      case 'csv':
        if (isMultiSectionReport) {
          this.exportMultiSectionToCSV(this.data, filename);
        } else {
          this.exportService.exportToCSV(this.data as any[], filename);
        }
        break;

      case 'pdf':
        if (this.type === 'sales' && this.pdfExport.observed) {
          this.pdfExport.emit();
        } else if (isMultiSectionReport) {
          this.exportMultiSectionToPDF(this.data, filename);
        } else {
          const columns = this.getColumnsForType();
          this.exportService.exportToPDF(this.data as any[], columns, {
            filename,
            title: this.getTitleForType(),
            orientation: 'portrait',
          });
        }
        break;
    }

    this.closeDropdown(true);
  }

  private exportMultiSectionToExcel(data: any, filename: string): void {
    import('exceljs')
      .then((ExcelJS) => {
        const workbook = new ExcelJS.default.Workbook();
        workbook.creator = 'DenRaf';
        workbook.created = new Date();

        Object.keys(data).forEach((sectionName) => {
          const sectionData = data[sectionName];
          if (!Array.isArray(sectionData) || sectionData.length === 0) return;

          const sheetName = sanitizeSheetName(sectionName);
          const worksheet = workbook.addWorksheet(sheetName, {
            views: [{ state: 'frozen', ySplit: 1 }],
          });

          const headers = Object.keys(sectionData[0]);
          const headerRow = worksheet.addRow(headers);

          headerRow.eachCell((cell, colNumber) => {
            const headerLabel = headers[colNumber - 1] || '';
            cell.font = { name: 'Arial', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: 'FF1C1917' },
            };
            cell.alignment = {
              vertical: 'middle',
              horizontal: isCurrencyHeader(headerLabel) ? 'right' : 'left',
            };
            cell.border = {
              top: { style: 'thin', color: { argb: 'FFE7E5E4' } },
              bottom: { style: 'thin', color: { argb: 'FFE7E5E4' } },
              left: { style: 'thin', color: { argb: 'FFE7E5E4' } },
              right: { style: 'thin', color: { argb: 'FFE7E5E4' } },
            };
          });
          headerRow.height = 22;

          sectionData.forEach((rowData: any, rowIndex: number) => {
            const dataRow = worksheet.addRow(headers.map((h) => rowData[h] ?? ''));
            const isEven = rowIndex % 2 === 0;
            const isAnulada = String(rowData['Estado'] || '').toLowerCase() === 'anulada';

            dataRow.eachCell((cell, colNumber) => {
              const columnHeader = headers[colNumber - 1] || '';
              const cellValue = cell.value;

              let fillColor = isAnulada
                ? 'FFFEF2F2'
                : isEven
                  ? 'FFFAFAF9'
                  : 'FFFFFFFF';
              let textColor = isAnulada ? 'FF991B1B' : 'FF44403C';
              let isBold = false;

              if (
                (sectionName === 'Análisis ABC' || sectionName === 'Resumen ABC') &&
                (columnHeader === 'Clasificación' || columnHeader === 'Clase')
              ) {
                if (cellValue === 'A') {
                  fillColor = 'FFECFDF5';
                  textColor = 'FF166534';
                  isBold = true;
                } else if (cellValue === 'B') {
                  fillColor = 'FFFEFCE8';
                  textColor = 'FFA16207';
                } else if (cellValue === 'C') {
                  fillColor = 'FFFAFAF9';
                  textColor = 'FF78716C';
                }
              }

              // Real numeric currency formatting so Excel formulas (=SUM, pivots) work natively
              const isMetricCurrencyRow =
                sectionName === 'Resumen Ejecutivo' &&
                columnHeader === 'Valor' &&
                typeof cellValue === 'number' &&
                String(rowData['Métrica'] || '').includes('(S/)');

              if (typeof cellValue === 'number' && (isCurrencyHeader(columnHeader) || isMetricCurrencyRow)) {
                cell.numFmt = '"S/ "#,##0.00';
                isBold = columnHeader.toLowerCase().includes('total') || isMetricCurrencyRow;
              }

              cell.font = {
                name: 'Arial',
                size: 10,
                bold: isBold,
                color: { argb: textColor },
              };
              cell.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: fillColor },
              };
              cell.alignment = {
                vertical: 'middle',
                horizontal: typeof cellValue === 'number' ? 'right' : 'left',
              };
              cell.border = {
                top: { style: 'thin', color: { argb: 'FFF5F5F4' } },
                bottom: { style: 'thin', color: { argb: 'FFF5F5F4' } },
                left: { style: 'thin', color: { argb: 'FFF5F5F4' } },
                right: { style: 'thin', color: { argb: 'FFF5F5F4' } },
              };
            });

            dataRow.height = 18;
          });

          if (headers.length > 0 && sectionData.length > 0) {
            worksheet.autoFilter = {
              from: { row: 1, column: 1 },
              to: { row: sectionData.length + 1, column: headers.length },
            };
          }

          worksheet.columns.forEach((column) => {
            let maxLength = 12;
            column.eachCell!({ includeEmpty: false }, (cell) => {
              const cellLength = cell.value !== null && cell.value !== undefined ? String(cell.value).length : 0;
              if (cellLength > maxLength) maxLength = cellLength;
            });
            column.width = Math.min(maxLength + 4, 48);
          });
        });

        workbook.xlsx.writeBuffer().then((buffer: any) => {
          const blob = new Blob([buffer], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          });
          const link = document.createElement('a');
          const url = URL.createObjectURL(blob);

          link.setAttribute('href', url);
          link.setAttribute('download', `${filename}.xlsx`);
          link.style.visibility = 'hidden';

          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          this.toastService.success('Excel (.xlsx) contable descargado');
        });
      })
      .catch((error) => {
        console.error('Error exportando Excel:', error);
        this.toastService.error('No se pudo generar el archivo Excel.');
      });
  }

  private exportMultiSectionToCSV(data: any, filename: string): void {
    // Prepend UTF-8 BOM so Windows Excel renders Spanish accents (ñ, á, é, í, ó, ú, °) cleanly
    let csvContent = '\uFEFF';

    Object.keys(data).forEach((sectionName, index) => {
      const sectionData = data[sectionName];
      if (!Array.isArray(sectionData) || sectionData.length === 0) return;
      if (index > 0) csvContent += '\n\n';

      csvContent += `"=== ${sectionName} ==="\n`;
      const headers = Object.keys(sectionData[0]);
      csvContent += headers.map((h) => `"${h.replace(/"/g, '""')}"`).join(',') + '\n';

      sectionData.forEach((row: any) => {
        const values = headers.map((header) => {
          const value = row[header] ?? '';
          if (typeof value === 'number') return String(value);
          const escaped = String(value).replace(/"/g, '""');
          return `"${escaped}"`;
        });
        csvContent += values.join(',') + '\n';
      });
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);

    link.setAttribute('href', url);
    link.setAttribute('download', `${filename}.csv`);
    link.style.visibility = 'hidden';

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.toastService.success('Archivo CSV (UTF-8) descargado');
  }

  private exportMultiSectionToPDF(data: any, filename: string): void {
    import('jspdf')
      .then(({ default: jsPDF }) => {
        import('jspdf-autotable').then((autoTable) => {
          const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
          const pw = doc.internal.pageSize.width;
          const ph = doc.internal.pageSize.height;
          let y = 0;

          // Paleta Zen Minimalista
          const colors = {
            stone950: [12, 10, 9] as [number, number, number],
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

          const addPage = () => { doc.addPage(); y = margin.top; return y; };
          const checkPageBreak = (neededSpace: number): number => {
            if (y + neededSpace > ph - 25) return addPage();
            return y;
          };

          // 📄 PÁGINA 1: PORTADA
          y = 22;
          doc.setFontSize(22);
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(...colors.stone900);
          
          let reportTitle = 'Reporte Ejecutivo';
          if (this.type === 'sales') reportTitle = 'Historial de Ventas';
          if (this.type === 'inventory') reportTitle = 'Inventario de Productos';
          if (this.type === 'dashboard') reportTitle = 'Dashboard Analítico';
          if (this.type === 'reports') reportTitle = 'Reporte Empresarial';

          doc.text(reportTitle, margin.left, y);
          y += 6;

          doc.setFontSize(10);
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(...colors.stone500);
          doc.text('DenRaf · Reporte detallado de datos', margin.left, y);
          y += 10;

          drawLine(y, colors.stone300, 0.5);
          y += 8;

          doc.setFontSize(9);
          doc.setTextColor(...colors.stone600);
          const dateGenerated = new Date().toLocaleString('es-PE', {
            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
            hour: '2-digit', minute: '2-digit',
          });
          doc.text(`Generado: ${dateGenerated}`, margin.left, y);
          doc.text(`Período: Dinámico / Filtrado`, pw / 2, y);
          y += 12;

          // ============= RESUMEN EJECUTIVO (Cards Horizontales) =============
          const resumenData = data['Resumen Ejecutivo'];
          if (resumenData && resumenData.length > 0) {
            const numCards = Math.min(resumenData.length, 3);
            const metricBoxWidth = (contentWidth - ((numCards - 1) * 5)) / numCards;
            const metricBoxHeight = 28;

            resumenData.slice(0, 3).forEach((kpi: any, idx: number) => {
              const x = margin.left + idx * (metricBoxWidth + 5);
              
              doc.setFillColor(...colors.stone100);
              doc.roundedRect(x, y, metricBoxWidth, metricBoxHeight, 3, 3, 'F');

              doc.setFontSize(8);
              doc.setFont('helvetica', 'normal');
              doc.setTextColor(...colors.stone500);
              doc.text(kpi.Métrica.toUpperCase(), x + 5, y + 8);

              doc.setFontSize(14);
              doc.setFont('helvetica', 'bold');
              // Alternar colores por posición para seguir el estilo
              let valColor = colors.stone700;
              if (idx === 1) valColor = colors.amber600;
              if (idx === 2) valColor = colors.teal600;

              doc.setTextColor(...valColor);
              doc.text(String(kpi.Valor), x + 5, y + 18);
            });
            y += metricBoxHeight + 12;

            // Extra KPIs si hay más de 3
            if (resumenData.length > 3) {
              y = drawSectionHeader('Métricas Adicionales', y);
              const extraData = resumenData.slice(3).map((k: any) => [k.Métrica, String(k.Valor)]);
              (autoTable as any).default(doc, {
                startY: y,
                body: extraData,
                theme: 'plain',
                styles: { fontSize: 8, cellPadding: 2, textColor: colors.stone700 },
                columnStyles: { 0: { fontStyle: 'bold', cellWidth: 50 }, 1: { textColor: colors.teal700, fontStyle: 'bold' } },
                margin: { left: margin.left }
              });
              y = (doc as any).lastAutoTable.finalY + 12;
            }
          }

          // ============= OTRAS SECCIONES =============
          const specialSections = ['Resumen Ejecutivo'];
          const remainingSections = Object.keys(data).filter(k => !specialSections.includes(k));

          remainingSections.forEach((sectionName) => {
            const sectionData = data[sectionName];
            if (!sectionData || sectionData.length === 0) return;

            y = checkPageBreak(40);
            y = drawSectionHeader(sectionName, y);

            const headers = Object.keys(sectionData[0]);
            const tableData = sectionData.map((row: any) =>
              headers.map((header) => String(row[header] || ''))
            );

            // Verificar si es una tabla muy ancha o estándar
            const isSmallTable = headers.length <= 4;

            (autoTable as any).default(doc, {
              startY: y,
              head: [headers],
              body: tableData,
              theme: 'striped',
              headStyles: {
                fillColor: colors.stone900,
                textColor: colors.white,
                fontSize: 8,
                fontStyle: 'bold'
              },
              styles: {
                fontSize: 8,
                cellPadding: 2,
                textColor: colors.stone700,
              },
              alternateRowStyles: {
                fillColor: colors.stone50,
              },
              margin: { left: margin.left, right: margin.right },
              tableWidth: isSmallTable ? contentWidth * 0.8 : contentWidth,
            });

            y = (doc as any).lastAutoTable.finalY + 12;
          });

          // ============= FOOTER MINIMALISTA =============
          const pageCount = (doc as any).internal.getNumberOfPages();
          for (let i = 1; i <= pageCount; i++) {
            doc.setPage(i);
            doc.setFontSize(6.5);
            doc.setTextColor(...colors.stone400);
            doc.setFont('helvetica', 'normal');

            // Línea decorativa sutil
            doc.setDrawColor(...colors.stone200);
            doc.setLineWidth(0.2);
            doc.line(14, ph - 12, pw - 14, ph - 12);

            doc.text(`DenRaf - ${reportTitle} - Exportado`, 14, ph - 8);
            doc.text(`Página ${i} de ${pageCount}`, pw - 35, ph - 8);
          }

          doc.save(`${filename}.pdf`);
          console.log('✅ PDF Zen Garden exportado:', filename, `(${pageCount} páginas)`);
        });
      })
      .catch((error) => {
        console.error('Error exportando PDF:', error);
        this.toastService.error('No se pudo generar el PDF. Intenta con Excel o CSV.');
      });
  }

  private getColumnsForType(): { header: string; dataKey: string }[] {
    switch (this.type) {
      case 'sales':
        return [
          { header: 'Nº Venta', dataKey: 'Nº Venta' },
          { header: 'Fecha', dataKey: 'Fecha' },
          { header: 'Cliente', dataKey: 'Cliente' },
          { header: 'Items', dataKey: 'Items' },
          { header: 'Total', dataKey: 'Total' },
          { header: 'Estado', dataKey: 'Estado' },
        ];

      case 'inventory':
        return [
          { header: 'Producto', dataKey: 'name' },
          { header: 'Categoría', dataKey: 'category' },
          { header: 'Stock', dataKey: 'stock' },
          { header: 'Precio', dataKey: 'price' },
        ];

      case 'clients':
        return [
          { header: 'Nombre', dataKey: 'name' },
          { header: 'Email', dataKey: 'email' },
          { header: 'Teléfono', dataKey: 'phone' },
        ];

      case 'reports':
        return [
          { header: 'Producto', dataKey: 'Producto' },
          { header: 'Vendidas', dataKey: 'Unidades Vendidas' },
          { header: 'Ingresos', dataKey: 'Ingresos (S/)' },
          { header: 'Tendencia', dataKey: 'Tendencia' },
        ];

      default:
        // Detectar columnas automáticamente del primer objeto
        if (this.data.length > 0) {
          const firstRow = this.data[0];
          return Object.keys(firstRow).map((key) => ({
            header: key,
            dataKey: key,
          }));
        }
        return [];
    }
  }

  private getTitleForType(): string {
    const titles = {
      dashboard: 'Dashboard - Análisis Empresarial',
      sales: 'Reporte de Ventas',
      inventory: 'Inventario de Productos',
      clients: 'Lista de Clientes',
      reports: 'Reportes',
    };
    return titles[this.type] || 'Exportación';
  }
}
