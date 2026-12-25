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
        this.colorProbeCtx = canvas.getContext?.('2d') ?? null;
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
      colors: [colors.primary, colors.accent],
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
      if (formatType === 'currency') return `S/ ${value.toFixed(0)}`;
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
          borderRadius: 6,
          horizontal,
          columnWidth: options.series.length > 1 ? '64%' : '54%',
          barHeight: '58%',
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
  }): ApexOptions {
    const isDark = this.themeService.settledDarkMode();
    const colors = this.getColors();
    const formatType = options.formatType || 'currency';
    const base = this.getBaseConfig();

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
        colors.secondary,
        colors.accent,
        colors.success,
        colors.warning,
        colors.purple,
        colors.amber,
      ],
      plotOptions: {
        pie: {
          donut: {
            size: '70%',
            labels: {
              show: true,
              name: {
                show: true,
                fontSize: '16px',
                color: isDark ? '#e7e5e4' : '#57534e', // stone-200 dark / stone-600 light
                offsetY: -10
              },
              value: {
                show: true,
                fontSize: '24px',
                fontWeight: 600,
                color: isDark ? '#fafaf9' : '#1c1917', // stone-50 dark / stone-900 light
                offsetY: 10,
                formatter: (val: string) => {
                  const num = parseFloat(val);
                  return formatType === 'currency' ? `S/ ${num.toFixed(0)}` : `${num.toFixed(0)}`;
                }
              },
              total: {
                show: true,
                label: 'Total',
                fontSize: '14px',
                color: isDark ? '#a8a29e' : '#78716c', // stone-400 dark / stone-500 light
                formatter: (w: any) => {
                  const total = w.globals.seriesTotals.reduce((a: number, b: number) => a + b, 0);
                  return formatType === 'currency' ? `S/ ${total.toFixed(0)}` : `${total.toFixed(0)}`;
                }
              }
            }
          }
        }
      },
      legend: {
        ...this.getBaseConfig().legend,
        show: true,
        position: 'bottom'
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
   * Configuración para mapa de calor (Heatmap)
   */
  getHeatmapChartConfig(options: {
    series: any[];
    height?: number;
  }): ApexOptions {
    const isDark = this.themeService.settledDarkMode();
    
    return {
      ...this.getBaseConfig(),
      series: options.series,
      chart: {
        ...this.getBaseConfig().chart,
        type: 'heatmap',
        height: options.height || 350,
      },
      dataLabels: {
        enabled: false
      },
      plotOptions: {
        heatmap: {
          shadeIntensity: 0.5,
          radius: 8,
          useFillColorAsStroke: false,
          colorScale: {
            ranges: [
              { from: 0, to: 0, color: isDark ? '#1c1917' : '#f5f5f4', name: 'Sin Ventas' }, // stone-900 / stone-100
              { from: 1, to: 500, color: isDark ? '#064e3b' : '#a7f3d0', name: 'Bajo' }, // emerald-900 / emerald-200
              { from: 501, to: 2000, color: isDark ? '#047857' : '#34d399', name: 'Medio' }, // emerald-700 / emerald-400
              { from: 2001, to: 100000, color: isDark ? '#10b981' : '#059669', name: 'Alto' } // emerald-500 / emerald-600
            ]
          }
        }
      },
      xaxis: {
        labels: {
          style: {
            colors: '#a8a29e', // stone-400
            fontSize: '12px'
          }
        }
      },
      yaxis: {
        labels: {
          style: {
            colors: '#a8a29e', // stone-400
            fontSize: '12px',
            fontWeight: 600
          }
        }
      }
    };
  }
}
