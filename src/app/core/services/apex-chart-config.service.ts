import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { ApexOptions } from 'ng-apexcharts';
import { ThemeService } from '../theme/theme.service';

@Injectable({
  providedIn: 'root',
})
export class ApexChartConfigService {
  private readonly themeService = inject(ThemeService);
  private readonly document = inject(DOCUMENT);
  private colorProbeCtx: CanvasRenderingContext2D | null | undefined;

  /**
   * Resolves a CSS custom property (including OKLCH tokens) into a #rrggbb hex string
   * that ApexCharts' internal color/gradient helpers can always parse cleanly.
   */
  private resolveCssColor(varName: string, fallbackHex: string): string {
    const view = this.document.defaultView;
    if (!view || typeof view.getComputedStyle !== 'function') return fallbackHex;

    const raw = view.getComputedStyle(this.document.documentElement).getPropertyValue(varName).trim();
    if (!raw) return fallbackHex;

    try {
      if (this.colorProbeCtx === undefined) {
        const canvas = this.document.createElement('canvas');
        canvas.width = 1;
        canvas.height = 1;
        this.colorProbeCtx = canvas.getContext?.('2d', { willReadFrequently: true }) ?? null;
      }
      const ctx = this.colorProbeCtx;
      if (!ctx) return fallbackHex;

      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000000';
      ctx.fillStyle = raw;
      if (/^#[0-9a-f]{6}$/i.test(ctx.fillStyle)) {
        return ctx.fillStyle;
      }
      ctx.fillRect(0, 0, 1, 1);
      const data = ctx.getImageData(0, 0, 1, 1).data;
      if (data[3] === 0) return fallbackHex;
      const toHex = (n: number) => n.toString(16).padStart(2, '0');
      return `#${toHex(data[0])}${toHex(data[1])}${toHex(data[2])}`;
    } catch {
      return fallbackHex;
    }
  }

  /**
   * Linearly interpolates two #rrggbb hex colors for smooth OKLCH tonal ramps in heatmaps.
   */
  private mixHex(baseHex: string, targetHex: string, ratio: number): string {
    const parse = (hex: string): [number, number, number] => {
      const clean = hex.replace('#', '');
      if (clean.length !== 6) return [120, 120, 140];
      return [
        parseInt(clean.slice(0, 2), 16),
        parseInt(clean.slice(2, 4), 16),
        parseInt(clean.slice(4, 6), 16),
      ];
    };
    const [r1, g1, b1] = parse(baseHex);
    const [r2, g2, b2] = parse(targetHex);
    const t = Math.max(0, Math.min(1, ratio));
    const toHex = (n: number) => Math.round(n).toString(16).padStart(2, '0');
    return `#${toHex(r1 + (r2 - r1) * t)}${toHex(g1 + (g2 - g1) * t)}${toHex(b1 + (b2 - b1) * t)}`;
  }

  /**
   * Configuración base para todos los gráficos, sincronizada con OKLCH M3 Expressive
   */
  getBaseConfig(): Partial<ApexOptions> {
    const isDark = this.themeService.settledDarkMode();
    // Subscribe reactively to OKLCH seed changes so charts recolor with the active palette
    this.themeService.currentHue();
    this.themeService.seedChroma();

    const mutedText = this.resolveCssColor(
      '--md-sys-color-on-surface-variant',
      isDark ? '#c4c6d0' : '#57534e'
    );
    const mainText = this.resolveCssColor(
      '--md-sys-color-on-surface',
      isDark ? '#e4e2e6' : '#1c1917'
    );
    const gridBorder = this.resolveCssColor(
      '--md-sys-color-outline-variant',
      isDark ? '#2f323a' : '#e4e4e7'
    );

    return {
      chart: {
        type: 'line',
        fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif",
        foreColor: mutedText,
        background: 'transparent',
        toolbar: {
          show: false,
        },
        animations: {
          enabled: true,
          speed: 450,
          animateGradually: {
            enabled: false,
          },
          dynamicAnimation: {
            enabled: false,
          },
        },
      },
      theme: {
        mode: isDark ? 'dark' : 'light',
        palette: 'palette1',
      },
      grid: {
        borderColor: gridBorder,
        strokeDashArray: 4,
        padding: {
          top: 4,
          right: 8,
          bottom: 0,
          left: 4,
        },
      },
      tooltip: {
        theme: isDark ? 'dark' : 'light',
        style: {
          fontSize: '12px',
          fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif",
        },
        x: {
          show: true,
        },
        y: {
          formatter: (value: number) =>
            `S/ ${new Intl.NumberFormat('es-PE', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            }).format(value)}`,
        },
      },
      stroke: {
        curve: 'smooth',
        width: 2.5,
      },
      dataLabels: {
        enabled: false,
      },
      legend: {
        show: false,
        position: 'top',
        horizontalAlign: 'left',
        fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif",
        fontSize: '13px',
        labels: {
          colors: mainText,
        },
        markers: {
          offsetX: 0,
          offsetY: 0,
        },
      },
    };
  }

  /**
   * Paleta dinámica derivada de los tokens OKLCH activos en el DOM
   */
  getColors() {
    const isDark = this.themeService.settledDarkMode();
    this.themeService.currentHue();
    this.themeService.seedChroma();

    return {
      primary: this.resolveCssColor('--md-sys-color-primary', isDark ? '#b4c5ff' : '#4f46e5'),
      secondary: this.resolveCssColor('--md-sys-color-secondary', isDark ? '#c0c6dc' : '#575e71'),
      accent: this.resolveCssColor('--md-sys-color-tertiary', isDark ? '#e1bbdd' : '#735572'),
      success: this.resolveCssColor('--md-sys-color-success', isDark ? '#6ee7b7' : '#059669'),
      warning: this.resolveCssColor('--md-sys-color-warning', isDark ? '#fcd34d' : '#d97706'),
      danger: this.resolveCssColor('--md-sys-color-error', isDark ? '#fca5a5' : '#dc2626'),
      info: '#60a5fa',
      purple: '#a78bfa',
      amber: '#f59e0b',
    };
  }

  /**
   * Configuración para gráfico de área (ventas en el tiempo)
   */
  getAreaChartConfig(options: {
    series: any[];
    categories: string[];
    height?: number;
    colors?: string[];
  }): ApexOptions {
    const colors = this.getColors();
    const isDark = this.themeService.settledDarkMode();
    const axisLabelColor = this.resolveCssColor(
      '--md-sys-color-on-surface-variant',
      isDark ? '#a8a29e' : '#78716c'
    );

    return {
      ...this.getBaseConfig(),
      series: options.series,
      chart: {
        ...this.getBaseConfig().chart,
        type: 'area',
        height: options.height || 260,
        zoom: {
          enabled: false,
        },
      },
      colors: options.colors ?? [colors.primary, colors.accent],
      fill: {
        type: 'gradient',
        gradient: {
          shadeIntensity: 1,
          opacityFrom: isDark ? 0.34 : 0.24,
          opacityTo: 0.02,
          stops: [0, 95, 100],
        },
      },
      xaxis: {
        categories: options.categories,
        labels: {
          style: {
            colors: axisLabelColor,
            fontSize: '12px',
          },
        },
        axisBorder: {
          show: false,
        },
        axisTicks: {
          show: false,
        },
      },
      yaxis: {
        labels: {
          style: {
            colors: axisLabelColor,
            fontSize: '12px',
          },
          formatter: (value: number) => `S/ ${Math.round(value)}`,
        },
      },
    };
  }

  /**
   * Gráfico expresivo de evolución de ingresos para Dashboard Bento Boutique.
   * Soporta Barras Cápsula M3 (día pico resaltado en primary vivo) y Curva Área,
   * con eje X horizontal limpio y línea punteada de promedio real.
   */
  getDashboardEvolutionChartConfig(options: {
    data: number[];
    categories: string[];
    mode: 'bar' | 'area';
    height?: number;
  }): ApexOptions {
    const base = this.getBaseConfig();
    const colors = this.getColors();
    const isDark = this.themeService.settledDarkMode();
    const axisLabelColor = this.resolveCssColor(
      '--md-sys-color-on-surface-variant',
      isDark ? '#c4c6d0' : '#64646c'
    );
    const surfaceLow = this.resolveCssColor(
      '--md-sys-color-surface-container-low',
      isDark ? '#1a1c22' : '#f4f5f8'
    );
    const primaryBox = this.resolveCssColor(
      '--md-sys-color-primary-container',
      isDark ? '#2d3659' : '#e0e7ff'
    );
    const onPrimaryBox = this.resolveCssColor(
      '--md-sys-color-on-primary-container',
      isDark ? '#dce1ff' : '#1e1b4b'
    );

    const safeData = options.data.length ? options.data : [0, 0, 0, 0, 0, 0, 0];
    const safeCategories = options.categories.length
      ? options.categories
      : ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

    const peakValue = Math.max(0, ...safeData);
    const activePoints = safeData.filter((v) => v > 0);
    const avgValue =
      activePoints.length > 0
        ? activePoints.reduce((acc, v) => acc + v, 0) / activePoints.length
        : 0;

    const denseSeries = safeCategories.length > 10;
    const softBarColor = this.mixHex(surfaceLow, colors.primary, isDark ? 0.5 : 0.36);
    const mutedZeroColor = this.mixHex(surfaceLow, axisLabelColor, isDark ? 0.16 : 0.12);

    const distributedColors = safeData.map((val) => {
      if (val <= 0) return mutedZeroColor;
      if (peakValue > 0 && val >= peakValue) return colors.primary;
      return softBarColor;
    });

    const formattedAvg = new Intl.NumberFormat('es-PE', {
      maximumFractionDigits: 0,
    }).format(Math.round(avgValue));

    const annotations =
      avgValue > 0 && activePoints.length >= 1
        ? {
            yaxis: [
              {
                y: avgValue,
                borderColor: this.mixHex(surfaceLow, colors.primary, 0.55),
                strokeDashArray: 5,
                label: {
                  borderColor: 'transparent',
                  position: 'left' as const,
                  textAnchor: 'start',
                  offsetX: 6,
                  offsetY: -4,
                  style: {
                    color: onPrimaryBox,
                    background: primaryBox,
                    fontSize: '10px',
                    fontWeight: 700,
                    padding: { left: 7, right: 7, top: 2, bottom: 2 },
                  },
                  text: `Prom. S/ ${formattedAvg}`,
                },
              },
            ],
          }
        : { yaxis: [] };

    const shortDayMap: Record<string, string> = {
      lunes: 'Lun',
      martes: 'Mar',
      miércoles: 'Mié',
      miercoles: 'Mié',
      jueves: 'Jue',
      viernes: 'Vie',
      sábado: 'Sáb',
      sabado: 'Sáb',
      domingo: 'Dom',
    };

    const commonXAxis = {
      categories: safeCategories,
      tickAmount: denseSeries ? 6 : undefined,
      labels: {
        rotate: 0,
        rotateAlways: false,
        hideOverlappingLabels: true,
        trim: false,
        formatter: (value: string) => {
          if (typeof value !== 'string') return String(value ?? '');
          return shortDayMap[value.trim().toLowerCase()] ?? value;
        },
        style: {
          colors: axisLabelColor,
          fontSize: '11px',
          fontWeight: 500,
        },
      },
      axisBorder: { show: false },
      axisTicks: { show: false },
    };

    const commonYAxis = {
      min: 0,
      tickAmount: 4,
      labels: {
        style: {
          colors: axisLabelColor,
          fontSize: '11px',
        },
        formatter: (value: number) =>
          value >= 1000 ? `S/ ${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)}k` : `S/ ${Math.round(value)}`,
      },
    };

    if (options.mode === 'bar') {
      return {
        ...base,
        series: [{ name: 'Ingresos', data: safeData }],
        chart: {
          ...base.chart,
          type: 'bar',
          height: options.height || 268,
          zoom: { enabled: false },
        },
        colors: distributedColors,
        plotOptions: {
          bar: {
            distributed: true,
            borderRadius: denseSeries ? 5 : 10,
            borderRadiusApplication: 'end',
            columnWidth: denseSeries ? '58%' : '42%',
          },
        },
        fill: {
          type: 'solid',
          opacity: 1,
        },
        stroke: {
          show: false,
          width: 0,
        },
        markers: {
          size: 0,
        },
        annotations,
        xaxis: commonXAxis,
        yaxis: commonYAxis,
        legend: { show: false },
        states: {
          hover: { filter: { type: 'darken' } },
          active: { filter: { type: 'none' } },
        },
      };
    }

    return {
      ...base,
      series: [{ name: 'Ingresos', data: safeData }],
      chart: {
        ...base.chart,
        type: 'area',
        height: options.height || 268,
        zoom: { enabled: false },
      },
      colors: [colors.primary],
      plotOptions: {},
      stroke: {
        curve: 'smooth',
        width: 3,
      },
      fill: {
        type: 'gradient',
        gradient: {
          shadeIntensity: 1,
          opacityFrom: isDark ? 0.42 : 0.3,
          opacityTo: 0.01,
          stops: [0, 92, 100],
        },
      },
      markers: {
        size: denseSeries ? 0 : 4,
        colors: [colors.primary],
        strokeColors: surfaceLow,
        strokeWidth: 2,
        hover: { size: 6 },
      },
      annotations,
      xaxis: commonXAxis,
      yaxis: commonYAxis,
      legend: { show: false },
    };
  }

  /**
   * Configuración para gráfico de barras (productos, vendedores)
   */
  getBarChartConfig(options: {
    series: any[];
    categories: string[];
    height?: number;
    horizontal?: boolean;
    formatType?: 'currency' | 'quantity' | 'decimal';
    valueSuffix?: string;
    colors?: string[];
    showLegend?: boolean;
  }): ApexOptions {
    const colors = this.getColors();
    const isDark = this.themeService.settledDarkMode();
    const axisLabelColor = this.resolveCssColor(
      '--md-sys-color-on-surface-variant',
      isDark ? '#c4c6d0' : '#57534e'
    );
    const horizontal = Boolean(options.horizontal);
    const formatType = options.formatType || 'currency';
    const suffix = options.valueSuffix ?? '';

    const formatNumeric = (value: number): string => {
      if (typeof value !== 'number' || !Number.isFinite(value)) return String(value ?? '');
      if (formatType === 'currency') {
        return `S/ ${new Intl.NumberFormat('es-PE', { maximumFractionDigits: 0 }).format(Math.round(value))}`;
      }
      if (formatType === 'decimal') return `${value.toFixed(2)}${suffix}`;
      return `${Math.round(value)}${suffix}`;
    };

    const base = this.getBaseConfig();

    return {
      ...base,
      series: options.series,
      chart: {
        ...base.chart,
        type: 'bar',
        height: options.height || 350,
      },
      plotOptions: {
        bar: {
          borderRadius: 8,
          borderRadiusApplication: 'end',
          horizontal,
          columnWidth: options.series.length > 1 ? '64%' : '48%',
          barHeight: '46%',
          dataLabels: {
            position: 'top',
          },
        },
      },
      colors: options.colors ?? [colors.primary, colors.accent, colors.success],
      legend: {
        ...base.legend,
        show: Boolean(options.showLegend),
        position: 'top',
        horizontalAlign: 'left',
        fontSize: '11px',
      },
      xaxis: {
        categories: options.categories,
        labels: {
          style: {
            colors: axisLabelColor,
            fontSize: '11px',
          },
          ...(horizontal ? { formatter: (val: string) => formatNumeric(Number(val)) } : {}),
        },
        axisBorder: {
          show: false,
        },
        axisTicks: {
          show: false,
        },
      },
      yaxis: {
        labels: {
          style: {
            colors: axisLabelColor,
            fontSize: '11px',
          },
          ...(horizontal ? {} : { formatter: (value: number) => formatNumeric(value) }),
        },
      },
      tooltip: {
        ...base.tooltip,
        y: {
          formatter: (value: number) => formatNumeric(value),
        },
      },
    };
  }

  /**
   * Configuración para gráfico radial multi-anillo (salud porcentual de inventario)
   */
  getRadialBarChartConfig(options: {
    series: number[];
    labels: string[];
    totalLabel?: string;
    totalValue?: string;
    height?: number;
    colors?: string[];
  }): ApexOptions {
    const isDark = this.themeService.settledDarkMode();
    const palette = this.getColors();
    const base = this.getBaseConfig();
    const trackBg = this.resolveCssColor(
      '--md-sys-color-surface-container-highest',
      isDark ? '#27272a' : '#e7e5e4'
    );
    const mainText = this.resolveCssColor(
      '--md-sys-color-on-surface',
      isDark ? '#e4e2e6' : '#1c1917'
    );
    const mutedText = this.resolveCssColor(
      '--md-sys-color-on-surface-variant',
      isDark ? '#c4c6d0' : '#57534e'
    );

    return {
      ...base,
      series: options.series,
      labels: options.labels,
      chart: {
        ...base.chart,
        type: 'radialBar',
        height: options.height || 260,
      },
      colors: options.colors ?? [palette.success, palette.warning, palette.danger, palette.info],
      plotOptions: {
        radialBar: {
          hollow: {
            size: '42%',
          },
          track: {
            background: trackBg,
            strokeWidth: '100%',
            margin: 5,
          },
          dataLabels: {
            name: {
              fontSize: '12px',
              color: mutedText,
              offsetY: -6,
            },
            value: {
              fontSize: '20px',
              fontWeight: 700,
              color: mainText,
              offsetY: 4,
              formatter: (val: number) => `${Math.round(val)}%`,
            },
            total: {
              show: true,
              label: options.totalLabel || 'Total',
              color: mutedText,
              fontSize: '11px',
              fontWeight: 600,
              formatter: () => options.totalValue ?? `${options.series.length}`,
            },
          },
        },
      },
      stroke: {
        lineCap: 'round',
      },
      legend: {
        ...base.legend,
        show: true,
        position: 'bottom',
        horizontalAlign: 'center',
        fontSize: '11px',
      },
    };
  }

  getDonutChartConfig(options: {
    series: number[];
    labels: string[];
    height?: number;
    formatType?: 'currency' | 'quantity';
    colors?: string[];
    showLegend?: boolean;
  }): ApexOptions {
    const isDark = this.themeService.settledDarkMode();
    const colors = this.getColors();
    const formatType = options.formatType || 'currency';
    const base = this.getBaseConfig();
    const mainText = this.resolveCssColor(
      '--md-sys-color-on-surface',
      isDark ? '#e4e2e6' : '#1c1917'
    );
    const mutedText = this.resolveCssColor(
      '--md-sys-color-on-surface-variant',
      isDark ? '#c4c6d0' : '#57534e'
    );
    const surfaceBg = this.resolveCssColor(
      '--md-sys-color-surface-container-low',
      isDark ? '#16181f' : '#f7f8fc'
    );
    const formatInt = (num: number): string =>
      new Intl.NumberFormat('es-PE', { maximumFractionDigits: 0 }).format(Math.round(num || 0));

    return {
      ...base,
      series: options.series,
      chart: {
        ...base.chart,
        type: 'donut',
        height: options.height || 350,
      },
      labels: options.labels,
      colors: options.colors ?? [
        colors.primary,
        colors.accent,
        colors.success,
        colors.warning,
        colors.info,
        colors.purple,
        colors.amber,
      ],
      stroke: {
        show: true,
        width: 2,
        colors: [surfaceBg],
      },
      plotOptions: {
        pie: {
          donut: {
            size: '72%',
            labels: {
              show: true,
              name: {
                show: true,
                fontSize: '13px',
                fontWeight: 600,
                color: mutedText,
                offsetY: -8,
              },
              value: {
                show: true,
                fontSize: '21px',
                fontWeight: 800,
                color: mainText,
                offsetY: 8,
                formatter: (val: string) => {
                  const num = parseFloat(val);
                  return formatType === 'currency' ? `S/ ${formatInt(num)}` : formatInt(num);
                },
              },
              total: {
                show: true,
                label: 'Total',
                fontSize: '12px',
                fontWeight: 600,
                color: mutedText,
                formatter: (w: any) => {
                  const total = w.globals.seriesTotals.reduce((a: number, b: number) => a + b, 0);
                  return formatType === 'currency' ? `S/ ${formatInt(total)}` : formatInt(total);
                },
              },
            },
          },
        },
      },
      legend: {
        ...base.legend,
        show: options.showLegend ?? true,
        position: 'bottom',
      },
      tooltip: {
        ...base.tooltip,
        fillSeriesColor: false,
      },
      dataLabels: {
        enabled: false
      }
    };
  }

  /**
   * Configuración para gráfico radial (progreso, logros)
   */
  getRadialChartConfig(options: {
    series: number[];
    labels: string[];
    height?: number;
  }): ApexOptions {
    const colors = this.getColors();
    
    return {
      ...this.getBaseConfig(),
      series: options.series,
      chart: {
        ...this.getBaseConfig().chart,
        type: 'radialBar',
        height: options.height || 350
      },
      plotOptions: {
        radialBar: {
          offsetY: 0,
          startAngle: 0,
          endAngle: 270,
          hollow: {
            margin: 5,
            size: '30%',
            background: 'transparent'
          },
          dataLabels: {
            name: {
              show: true,
              color: '#e7e5e4', // stone-200
              fontSize: '14px'
            },
            value: {
              show: true,
              color: '#fafaf9', // stone-50
              fontSize: '24px',
              fontWeight: 600
            },
            total: {
              show: true,
              label: 'Progreso',
              fontSize: '14px',
              color: '#a8a29e', // stone-400
              formatter: () => {
                return '75%';
              }
            }
          },
          track: {
            background: '#292524', // stone-800
            strokeWidth: '100%'
          }
        }
      },
      colors: [colors.success, colors.warning, colors.info, colors.purple],
      labels: options.labels,
      legend: {
        ...this.getBaseConfig().legend,
        show: true,
        floating: true,
        position: 'left',
        offsetX: 0,
        offsetY: 15
      }
    };
  }

  /**
   * Configuración para sparkline (mini gráficos)
   */
  getSparklineConfig(options: {
    series: any[];
    type?: 'line' | 'area' | 'bar';
    color?: string;
  }): ApexOptions {
    const colors = this.getColors();
    
    return {
      chart: {
        type: options.type || 'line',
        height: 60,
        sparkline: {
          enabled: true
        },
        animations: {
          enabled: true,
          speed: 400
        }
      },
      series: options.series,
      stroke: {
        curve: 'smooth',
        width: 2
      },
      colors: [options.color || colors.primary],
      fill: {
        type: 'gradient',
        gradient: {
          shadeIntensity: 1,
          opacityFrom: 0.5,
          opacityTo: 0.1
        }
      },
      tooltip: {
        theme: 'dark',
        fixed: {
          enabled: false
        },
        x: {
          show: false
        },
        y: {
          formatter: (value: number) => {
            return `S/ ${value.toFixed(0)}`;
          }
        }
      }
    };
  }

  /**
   * Configuración para gráfico de línea mixto (comparativas)
   */
  getMixedChartConfig(options: {
    series: any[];
    categories: string[];
    height?: number;
  }): ApexOptions {
    const colors = this.getColors();
    
    return {
      ...this.getBaseConfig(),
      series: options.series,
      chart: {
        ...this.getBaseConfig().chart,
        type: 'line',
        height: options.height || 350
      },
      colors: [colors.primary, colors.accent, colors.success],
      markers: {
        size: 5,
        hover: {
          size: 7
        }
      },
      xaxis: {
        categories: options.categories,
        labels: {
          style: {
            colors: '#a8a29e',
            fontSize: '12px'
          }
        }
      },
      yaxis: {
        labels: {
          style: {
            colors: '#a8a29e',
            fontSize: '12px'
          },
          formatter: (value: number) => {
            return `S/ ${value.toFixed(0)}`;
          }
        }
      },
      legend: {
        ...this.getBaseConfig().legend,
        show: true
      }
    };
  }

  /**
   * Configuración para mapa de calor (Heatmap) adaptada a la paleta OKLCH activa
   * con rampa tonal continua de 4 niveles (enableShades: false para evitar celdas lavadas).
   */
  getHeatmapChartConfig(options: {
    series: any[];
    height?: number;
    maxValue?: number;
  }): ApexOptions {
    const isDark = this.themeService.settledDarkMode();
    const base = this.getBaseConfig();
    const palette = this.getColors();

    const emptyCell = this.resolveCssColor(
      '--md-sys-color-surface-container-highest',
      isDark ? '#242731' : '#e6e8f0'
    );
    const highCell = palette.primary;
    const lowCell = this.mixHex(emptyCell, highCell, isDark ? 0.34 : 0.32);
    const midCell = this.mixHex(emptyCell, highCell, isDark ? 0.66 : 0.65);
    const axisColor = this.resolveCssColor(
      '--md-sys-color-on-surface-variant',
      isDark ? '#c4c6d0' : '#57534e'
    );

    const max = Math.max(options.maxValue || 0, 100);
    const t1 = Math.max(1, Math.round(max * 0.33));
    const t2 = Math.max(t1 + 1, Math.round(max * 0.66));
    const upper = Math.max(t2 + 1, Math.ceil(max * 1.25));

    return {
      ...base,
      series: options.series,
      chart: {
        ...base.chart,
        type: 'heatmap',
        height: options.height || 310,
      },
      dataLabels: {
        enabled: false,
      },
      stroke: {
        width: 3,
        colors: [
          this.resolveCssColor(
            '--md-sys-color-surface-container-low',
            isDark ? '#16181f' : '#f7f8fc'
          ),
        ],
      },
      plotOptions: {
        heatmap: {
          enableShades: false,
          radius: 8,
          useFillColorAsStroke: false,
          colorScale: {
            ranges: [
              { from: 0, to: 0, color: emptyCell, name: 'Sin ventas' },
              { from: 0.01, to: t1, color: lowCell, name: 'Bajo' },
              { from: t1 + 0.01, to: t2, color: midCell, name: 'Medio' },
              { from: t2 + 0.01, to: upper, color: highCell, name: 'Pico alto' },
            ],
          },
        },
      },
      legend: {
        ...base.legend,
        show: true,
        position: 'top',
        horizontalAlign: 'right',
        fontSize: '11px',
      },
      xaxis: {
        axisBorder: { show: false },
        axisTicks: { show: false },
        labels: {
          style: {
            colors: axisColor,
            fontSize: '11px',
            fontWeight: 600,
          },
        },
      },
      yaxis: {
        labels: {
          style: {
            colors: axisColor,
            fontSize: '12px',
            fontWeight: 600,
          },
        },
      },
      tooltip: {
        ...base.tooltip,
        y: {
          formatter: (val: number) =>
            `S/ ${new Intl.NumberFormat('es-PE', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            }).format(val || 0)}`,
        },
      },
    };
  }
}
