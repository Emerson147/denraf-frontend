# Documentación de Ingeniería — Fase 2B: Migración de Módulos Operativos a Material 3 Expressive (`denraf-frontend`)

> Documento técnico de referencia y estudio mediante ingeniería inversa para la **Fase 2B (Migración incremental de módulos de negocio a M3 Expressive)**.
>
> **Estado actual:** **12/12 módulos completados** (Fases 2B.1–2B.12: Dashboard alineado end-to-end con Backend + SSE, POS, Historial, Productos, Análisis, Compras, Clientes, Reportes, Metas, Usuarios, Ajustes y Notificaciones en tiempo real).

---

## 1. Alcance de Fase 2B.1 — Dashboard y Primitivos Compartidos

| Artefacto | Responsabilidad / Mejora Principal | Ruta |
|---|---|---|
| **Encabezado Compartido M3** | Migración de `stone-*` y `material-symbols-outlined` a tokens OKLCH, `material-symbols-rounded`, badge `bg-primary-box/75` e input `compact` sin romper vistas legacy | `src/app/shared/ui/ui-page-header/ui-page-header.component.ts` |
| **Selector de Período M3** | Reconstruido con `<m3-button-group variant="connected">`, fix de bug UTC mediante `toLocalDateString`, popover de rango con `ClickOutsideDirective`, clamping `fin >= inicio` y emisión única en botón `Aplicar` | `src/app/shared/ui/period-selector/period-selector.component.ts` |
| **Skeleton Tonal M3** | Reemplazo de bloques `stone-*` por superficies tonales `bg-surface-low` / `bg-surface-high` compatibles con cualquier paleta OKLCH y modo oscuro | `src/app/shared/ui/ui-skeleton/ui-skeleton.component.ts` |
| **Motor de Gráficos OKLCH** | `ApexChartConfigService` resuelve tokens CSS OKLCH (`--md-sys-color-primary`, `--md-sys-color-tertiary`, `--md-sys-color-outline-variant`) a `#rrggbb` vía canvas 2D (compatible con los helpers internos de gradiente de ApexCharts) y reacciona a `currentHue`, `seedChroma` y `settledDarkMode` | `src/app/core/services/apex-chart-config.service.ts` |
| **Resiliencia del Dashboard** | Señal `error` + método `refresh()` preservando la última consulta (`periodo`, `fechaInicio`, `fechaFin`) | `src/app/core/services/dashboard.service.ts` |
| **Tabs M3 con Glider GPU** | `.m3-tablist` con fondo transparente para heredar superficies tonales (`surface-low`, `surface-high`), indicador activo deslizante `.m3-tab-glider` en GPU (`translate3d` + `ResizeObserver`) y fallback accesible para reduced motion | `src/app/shared/components/tabs/tabs.component.ts`, `src/styles/_tabs.css` |
| **Dashboard Bento Boutique M3 Expressive + Chart Cápsula/Curva** | Composición Bento de 5 celdas asimétricas (`7/5` superior + `7/5` inferior) con identidad retail boutique: **Pulso de Facturación + Chart Expresivo** (`getDashboardEvolutionChartConfig` con Barras Cápsula destacando el día pico en `primary`, línea punteada de promedio, eje X horizontal sin rotación a 45°, toggle `Barras \| Curva` y `{ willReadFrequently: true }` en Canvas2D), **Rentabilidad y Ritmo** (banda tipográfica integrada eliminando las 4 micro-cards genéricas), **Vitrina Top Colección** con fotos reales `4:5` desde `ProductService`, **Actividad de Caja** con miniaturas reales, `#VENTA-XXXX` completo, hora relativa y live sync vía SSE (`latestRealtimeEvent`), y **Salud de Piso** (`Reposición` con miniaturas + acceso a Compras y `Pronóstico` con gauge `wavy` y tendencia real) | `src/app/features/dashboard/dashboard-page.component.*`, `src/app/core/services/apex-chart-config.service.ts`, `src/app/core/services/dashboard.service.ts` |

---

## 2. Casos de Uso — Fase 2B.1 (Dashboard)

### CU-210: Consulta de Métricas Comerciales por Período sin Desfase UTC
- **Actor:** Administrador en `/dashboard`.
- **Flujo Principal:**
  1. Al montar `DashboardPageComponent`, se solicita `dashboardService.fetchDashboardData('semana')`.
  2. El usuario puede alternar entre `Hoy`, `Semana` y `Mes` usando `<m3-button-group variant="connected">`, o abrir el calendario personalizado (`calendar_month`).
  3. `PeriodSelectorComponent` inicializa las fechas con `toLocalDateString(new Date())` (evitando el salto de día UTC después de las 19:00 PET), garantiza `customEndDate >= customStartDate` y emite un único evento `periodChange` al presionar `Aplicar`.
  4. Durante la recarga sobre datos existentes, una barra `<m3-linear-progress size="sm">` en el borde superior del gráfico indica actividad sin ocultar los KPIs actuales.
- **Flujo Alternativo (Error de red):** Si falla la consulta sin datos previos en caché, se renderiza un panel `role="alert"` con acción `Reintentar` conectada a `dashboardService.refresh()`.

### CU-211: Visualización de Tendencias Sincronizada con la Semilla OKLCH
- **Actor:** Administrador cambiando tema claro/oscuro o semilla OKLCH.
- **Flujo Principal:**
  1. `ApexChartConfigService.getColors()` y `getBaseConfig()` leen las señales `currentHue()`, `seedChroma()` y `settledDarkMode()` de `ThemeService`.
  2. `resolveCssColor()` traduce las variables CSS OKLCH calculadas en el DOM a formato `#rrggbb` mediante un contexto 2D de `1×1 px` (con fallback seguro para entornos sin canvas como tests headless).
  3. El gráfico de área actualiza su trazo y gradiente al color primario activo tras finalizar el reveal circular de tema, evitando reconstrucciones SVG durante la animación de cambio de tema.

### CU-212: Análisis Rápido por Pestañas M3 (`Top | Stock | Predicción`) y Acciones Directas
- **Actor:** Administrador inspeccionando el bloque inferior de Insights.
- **Flujo Principal:**
  1. `<m3-tabs variant="secondary">` expone navegación por teclado (flechas, `Home`, `End`) y un badge reactivo en `Stock` cuando `productosStockBajo.length > 0`.
  2. **Top:** Renderiza barras proporcionales relativas al producto líder (`productSharePercent()`).
  3. **Stock:** Resalta alertas de reposición con acceso directo a `/inventario/productos`.
  4. **Predicción:** Traduce la confianza (`high → Alta 90%`, `medium → Media 60%`, `low → Baja 30%`, sin ingresos → `Sin historial 0%`) sobre `<m3-linear-progress [value]="...">`.

---

## 3. Diagrama de Clases y Flujo de Datos (Dashboard)

```mermaid
classDiagram
  class DashboardPageComponent {
    +Signal~DashboardResponse|null~ dashboardData
    +Signal~boolean~ isLoading
    +Signal~string|null~ error
    +Signal~string~ activePeriodLabel
    +Signal~string~ activeDashboardTab
    +Signal~M3TabItem[]~ insightTabs
    +Signal~ConfidenceViewModel~ projectionConfidence
    +Signal~ApexOptions~ weeklyChartOptions
    +onPeriodChange(period) void
    +refreshDashboard() void
  }

  class DashboardService {
    +Signal~DashboardResponse|null~ dashboardData
    +Signal~boolean~ isLoading
    +Signal~string|null~ error
    +fetchDashboardData(periodo, start, end) Promise~void~
    +refresh() Promise~void~
  }

  class ApexChartConfigService {
    -resolveCssColor(varName, fallbackHex) string
    +getBaseConfig() Partial~ApexOptions~
    +getColors() ChartPalette
    +getAreaChartConfig(options) ApexOptions
  }

  class PeriodSelectorComponent {
    +Signal~PeriodOption~ selectedPeriod
    +Signal~string~ customStartDate
    +Signal~string~ customEndDate
    +output~Period~ periodChange
    +applyCustomRange() void
  }

  class ThemeService {
    +Signal~number~ currentHue
    +Signal~number~ seedChroma
    +Signal~boolean~ settledDarkMode
  }

  DashboardPageComponent --> DashboardService : carga y refresca KPIs
  DashboardPageComponent --> ApexChartConfigService : genera ApexOptions reactivo
  DashboardPageComponent ..> PeriodSelectorComponent : escucha periodChange
  ApexChartConfigService --> ThemeService : lee semilla OKLCH y settledDarkMode
```

---

## 4. Registro de Decisiones de Arquitectura (ADRs)

### ADR-19: Puente Canvas 2D (`OKLCH → #rrggbb`) para Compatibilidad de ApexCharts con Temas Dinámicos
- **Contexto:** `ApexChartConfigService` usaba un `#a8a29e` estático porque los helpers internos de gradientes/opacidad de ApexCharts esperan cadenas `#hex` o `rgb(...)` y pueden fallar al recibir `oklch(...)` directamente.
- **Decisión:** Resolver las variables computadas `--md-sys-color-*` del DOM mediante un `<canvas>` de `1×1` reutilizable (`resolveCssColor()`), con fallback `#hex` determinista para SSR/Vitest, reactivo a `currentHue`, `seedChroma` y `settledDarkMode`.
- **Consecuencias:** Todos los gráficos del sistema heredan automáticamente la paleta OKLCH elegida por el usuario sin añadir librerías de conversión de color ni reconstruir SVGs durante la animación circular de tema.

### ADR-20: Emisión Confirmada y Clamping Local en `PeriodSelectorComponent`
- **Contexto:** El selector anterior usaba `new Date().toISOString().split('T')[0]` (error de fecha UTC tras las 19:00 PET) y disparaba peticiones HTTP parciales en cada `change` de inicio o fin sin cerrar al hacer clic afuera.
- **Decisión:** Migrar a `toLocalDateString()`, aplicar `ClickOutsideDirective`, forzar invariante `customEndDate >= customStartDate` y emitir `periodChange` únicamente al confirmar con `Aplicar`.
- **Consecuencias:** Cero peticiones HTTP duplicadas al elegir un rango personalizado y fechas consistentes con la zona horaria real de la tienda.

---

## 5. Resultados de Verificación (Fase 2B.1)

### 5.1 Build de producción (`npm run build`)

| Métrica | Cierre Fase 2A | Fase 2B.1 (Dashboard) | Observación |
|---|---|---|---|
| **Initial Raw Size** | `852.47 kB` | `848.45 kB` | `-4.02 kB` raw acumulados en Fase 2B |
| **Initial Estimated Transfer** | `170.01 kB` | `169.77 kB` | `-0.24 kB` comprimidos |
| **Lazy chunk `dashboard-page-component`** | — | `30.78 kB` (`7.76 kB` transfer) | Incluye Bento M3, `<m3-card>`, `<m3-chip>`, `<m3-tabs>` con glider GPU y transición direccional Shared-Axis X |
| **Lazy chunk `pos-page-component`** | `65.43 kB` | `94.58 kB` (`21.71 kB` transfer) | Catálogo editorial `4:5`, Nota Comercial, selector Hero Talla→Color, Pasarela en 3 fases y Container Transform en los 4 disparadores (impresora 80mm compartida) |
| **Lazy chunk `sales-history-component`** | `49.05 kB` | `62.88 kB` (`15.48 kB` transfer) | Historial M3 Expressive con filtros de estado/pago, comprobante boutique con QR/impresión 80mm compartida y modal de anulación con Container Transform |
| **Errores / Warnings nuevos** | `0` | `0` | Sin avisos de presupuesto CSS ni de compilación |

### 5.2 Suite de pruebas unitarias (`npx ng test --watch=false`)

| Grupo de Pruebas | Archivos | Tests | Resultado |
|---|---|---|---|
| **Base Fase 0 + 1 + 2A (Dominio, Shell, Kit M3)** | 28 | 160 | 160/160 PASS |
| **Nuevos Tests Fase 2B.1 (`dashboard-page.component.spec.ts` + `period-selector.component.spec.ts`)** | 2 | 7 | 7/7 PASS |
| **Nuevos Tests Fase 2B.2 (`pos.facade.spec.ts` ampliado + `ui-ticket.component.spec.ts`)** | 1 nuevo + 1 ampliado | 7 | 7/7 PASS |
| **Nuevos Tests Fase 2B.3 (`sales.rules.spec.ts`, `sales-history.component.spec.ts`, `sales-report-exporter.service.spec.ts`)** | 2 nuevos + 1 ampliado | 8 | 8/8 PASS |
| **TOTAL VERIFICADO** | **33** | **182** | **182/182 PASS** |

---

## 7. Fase 2B.2 — Punto de Venta M3 Expressive y Sincronización en Tiempo Real con Dashboard

### 7.1 Alcance y Correcciones Críticas

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **Sync Tiempo Real POS ↔ Dashboard** | `DashboardService` añade `refreshSilent()`, `isRefreshing`, `lastSyncedAt` y `BroadcastChannel('denraf-sales-sync')`; `SalesService.createVenta()` y `cancelSale()` disparan `notifySalesChanged()` actualizando el Dashboard en la misma pestaña y en cualquier pestaña/monitor abierto | `src/app/core/services/dashboard.service.ts`, `src/app/core/services/sales.service.ts` |
| **Facade POS Blindado** | Canales de venta (`Tienda · Feria · Envío`), comprobante (`Nota de Venta · Boleta`), descuentos porcentuales reales (`0/-5/-10/-15%`) enviados en `VentaRequest.discount`, 4 métodos (`Efectivo`, `Yape`, `Plin`, `Tarjeta`), billetes inteligentes (`smartCashBills > total` + `+10/+20`), stock restante en vivo por producto y variante, snapshot `lastCompletedSale` con `saleNumber` real del backend y bloqueo `isSubmitting` anti doble `POST /ventas` | `src/app/features/pos/application/pos.facade.ts` |
| **Pasarela de Cobro M3 en 3 Fases** | `PosCheckoutDialogComponent` (`<m3-dialog [managedClose]="true">`, sin borde externo, `448px` / `410px`) con: **Fase 1** Pasarela sobre aureolas monocromáticas OKLCH derivadas únicamente de `--seed-hue` + fade puro `.pos-soft-fade` (cero flash de scrollbar al abrir) + método de pago + efectivo/vuelto; **Fase 2** Procesando con snapshot congelado (sin flash `S/ 0.00`), aureolas turbo (`.pos-aurora-turbo`) y `<m3-loading-indicator>` de 7 polígonos; **Fase 3** Comprobante boutique moderno con `VENTA COMPLETADA`, `saleNumber` real, QR, WhatsApp e impresión térmica 80mm vía iframe aislado (sin recortes de `<dialog>` Top Layer) | `src/app/features/pos/ui/pos-checkout-dialog/pos-checkout-dialog.component.ts` |
| **Selector Vertical Talla × Color (Cero Saltos)** | `PosVariantModalComponent` sin borde externo (foto `3:4` edge-to-edge en escritorio / miniatura compacta en móvil), orden canónico de tallas (`XS → XXL`), matriz fija de todos los colores con swatches reales (atenuando combinaciones no disponibles sin cambiar la altura del diálogo) y nota opcional por prenda | `src/app/features/pos/ui/pos-variant-modal/pos-variant-modal.component.ts` |
| **Catálogo `4:5`, Container Transform y Móvil Limpio** | Cards verticales `aspect-[4/5]` con toque directo (`2` cols móvil, `3–5` escritorio), M3 Container Transform vía `StageOverlayService` + `view-transition-name` en los 4 disparadores de diálogo (`Card → Variantes`, `Cobrar → Pasarela`, `Atajos`, `Vaciar`), Nota Comercial única sin duplicación, `<m3-tabs>` móvil (`Catálogo | Nota`) con glider GPU y barra `Ver Nota`, más eliminación de la cabecera móvil en `MainLayoutComponent` (+56px verticales, utilidades en Bottom Sheet `Más`) | `src/app/features/pos/pos-page/pos-page.component.*`, `src/styles.css`, `src/app/layout/main-layout.component.html` |
| **Ticket M3 Reimpresión Seguro** | Migrado a `<m3-dialog variant="expressive" [managedClose]="true">` con `mode="checkout" | "reprint"` manteniendo compatibilidad con Historial de Ventas | `src/app/shared/ui/ui-ticket/ui-ticket.component.ts` |

### 7.2 Flujo en Tiempo Real POS → Dashboard

```mermaid
sequenceDiagram
  participant Cashier as Cajero (POS)
  participant Facade as PosFacade
  participant Sales as SalesService
  participant API as Spring Boot API
  participant Dash as DashboardService
  participant BC as BroadcastChannel (denraf-sales-sync)
  participant Tab2 as Dashboard (Otra pestaña / mismo tab)

  Cashier->>Facade: Confirmar venta (isSubmitting = true)
  Facade->>Sales: createVenta(ventaRequest)
  Sales->>API: POST /ventas
  API-->>Sales: VentaResponse (201)
  Sales->>Dash: notifySalesChanged()
  Dash->>BC: postMessage({ type: 'sales-changed' })
  Dash->>API: GET /dashboard (refreshSilent)
  BC-->>Tab2: onmessage('sales-changed')
  Tab2->>API: GET /dashboard (refreshSilent)
  API-->>Tab2: DashboardResponse actualizado en vivo
```

### 7.3 ADRs Fase 2B.2

#### ADR-21: Sincronización POS ↔ Dashboard por Señales + `BroadcastChannel` Nativo
- **Contexto:** Al completar o anular ventas, el Dashboard quedaba con métricas desactualizadas tanto al navegar dentro de la misma pestaña como en escenarios de doble pantalla (POS + Dashboard abiertos en paralelo).
- **Decisión:** Conectar `SalesService` con `DashboardService.notifySalesChanged()`, combinando recarga silenciosa en memoria (`refreshSilent()` sin flashear skeletons) y difusión nativa `BroadcastChannel('denraf-sales-sync')` con limpieza en `DestroyRef`.
- **Consecuencias:** Actualización inmediata en tiempo real sin polling periódico ni cambios en backend, manteniendo `0` dependencias externas.

#### ADR-22: Modo Explícito `checkout | reprint` en `UiTicketComponent`
- **Contexto:** `UiTicketComponent` es consumido tanto en caja (`PosPageComponent`) como en reimpresión (`SalesHistoryComponent`), y previamente disparaba `closeTicket` (cobro) al hacer clic en el backdrop.
- **Decisión:** Migrar el recibo a `<m3-dialog [managedClose]="true">` con `mode: 'checkout' | 'reprint'` (default `'reprint'`), garantizando que en `checkout` cualquier cierre por backdrop/Escape emita únicamente `cancelTicket` y que el botón de confirmación quede bloqueado mientras `submitting` sea `true`.
- **Consecuencias:** Elimina cobros accidentales y envíos duplicados a `POST /ventas` sin romper la reimpresión desde el historial de ventas.

---

## 8. Fase 2B.3 — Historial de Ventas M3 Expressive y Primitivos Compartidos

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **Impresión Térmica 80mm Compartida** | Extracción de `printThermalReceipt()` con iframe aislado para eliminar duplicación entre POS e Historial y evitar bloqueos de popups (`window.open`) | `src/app/core/utils/thermal-receipt-printer.ts` |
| **Dominio y Filtros de Ventas** | Normalización de códigos de pago (`cash → Efectivo`, `card → Tarjeta`, `yape`, `plin`), canales (`feria-acobamba`, `feria-paucara`, `tienda`), `filterSales()` compuesto, `computeSalesCounts()` y badges semánticos M3 | `src/app/features/sales/domain/sales.rules.ts`, `src/app/core/services/sales.service.ts` |
| **Exportación Contable (PDF + Excel + CSV) y A11y Teclado** | `SalesReportExporterService` excluye anulaciones en rankings/cuadres, incorpora 4 KPIs fiscales (Venta Neta, IGV, Efectivo/Digital, Ticket), canales reales parseados y columna Color; `UiExportMenuComponent` emite celdas numéricas Excel con `numFmt` moneda, encabezado congelado, autofiltro y CSV con BOM UTF-8 (`\uFEFF`); navegación por teclado WCAG 2.2 AA (`Skip-to-Content`, menús con `↑/↓/Home/End/Esc`, calendario M3 con flechas/`PageUp`/`PageDown`, tabla con `tabindex="0"`, `Enter`, `aria-sort` y `aria-live`) | `src/app/features/sales/infrastructure/sales-report-exporter.service.ts`, `src/app/shared/ui/ui-export-menu/ui-export-menu.component.*`, `src/app/shared/ui/m3-date-range-dialog/m3-date-range-dialog.component.ts`, `src/app/layout/main-layout.component.html` |
| **Comprobante Boutique y Anulación M3** | `SaleDetailModalComponent` migrado al mismo lenguaje boutique del POS (sin borde, aureola monocromática OKLCH, QR, WhatsApp, impresión 80mm); `SaleCancelModalComponent` con `<m3-dialog tone="error">`, motivos rápidos con `<m3-chip>`, `<m3-text-field>` y `<m3-checkbox>` | `src/app/features/sales/ui/sale-detail-modal/sale-detail-modal.component.ts`, `src/app/features/sales/ui/sale-cancel-modal/sale-cancel-modal.component.ts` |
| **Historial Contable Master-Detail M3** | Vista `w-full` con 4 KPIs fiscales reales (`Venta Neta`, `IGV 18%`, `Cuadre Efectivo vs Digital` con barra proporcional y `Anulaciones`), rango personalizado local, ordenamiento por columnas (`Comprobante / Fecha / Total / Estado`), filtro por canal real parseado (`parseSaleNotesMetadata`), fila de sumatoria contable al pie, Inspector Lateral vivo en `≥ xl` con navegación `↑`/`↓` y botón `Copiar #`, Container Transform en recibo/anulación y sincronización multi-pestaña vía `BroadcastChannel` | `src/app/features/sales/sales-history/sales-history.component.*` |

---

## 9. Fase 2B.4 — Inventario → Productos M3 Expressive

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **Dominio de Inventario y Exportación Contable** | Nuevas reglas puras `computeInventorySummary()`, `computeStockStatusCounts()`, `resolveProductStockStatus()`, `getProductMarginPercent()`, `resolveColorSwatch()`, `sortProducts()` (`name \| stock \| price \| margin \| value`), `filterProducts()` ampliado a marca/código/estado de stock y `buildInventoryExportSections()` con 3 hojas contables (`Resumen Ejecutivo`, `Catálogo Productos`, `Matriz Variantes`) y celdas numéricas reales | `src/app/features/inventory/domain/product.rules.ts`, `src/app/features/inventory/domain/product.rules.spec.ts` |
| **Wizard de Prenda M3 Expressive** | Migración completa de `ProductFormModalComponent` a `<m3-dialog variant="expressive" size="xl" [managedClose]="true">` con Container Transform (`product-form-transform`), `<m3-tabs>` responsive (`Identidad \| Variantes \| Precios`) con altura fija desktop (`md:h-[465px]`, cero saltos) y diseño compacto móvil, dropzone vertical `4:5` + `<m3-linear-progress>` Cloudinary, `minStock` configurable, paleta textil de 40+ tonos (`Madera`, `Sky`, `Camel`, `Denim`, `Palo Rosa`, etc.) + reutilización de colores del catálogo, matriz real `Color × Talla` con **auto-poda de variantes surtidas en 0** (`pruneEmptyMatrixVariants`), modo **Duplicar prenda** con stock 0 y nuevo código de barras, campos `S/` sin spinners nativos + chips de margen rápido (`+30/+50/+80/+100%`), aviso accionable de validación y footer balanceado | `src/app/features/inventory/ui/product-form-modal/product-form-modal.component.*`, `src/styles/_text-field.css`, `src/styles.css` |
| **Catálogo de Productos Full-Width M3** | Eliminación de `ScrollingModule`, paleta legacy `stone-*`, botones muertos en lote, categorías hardcodeadas y `window.confirm()`; 4 KPIs reales en vivo (`Catálogo Activo`, `Existencias & Alertas` clicable, `Capital Invertido` y `Margen Promedio`), chips dinámicos por categoría (incluyendo `General`) y estado de stock con conteo vivo, búsqueda `[F2]`/`Esc`, tabla ordenable con `aria-sort` + panel expandible de **variantes agrupadas por talla en orden canónico** (`groupVariantsBySize`) con ajuste directo `- / +` persistido vía `ProductService.updateStockAsync()` y acceso directo `+ Variantes`, acción **Duplicar SKU** (`content_copy`), grilla vertical `4:5` alineada al POS con **View Transitions M3 Fade Through al alternar Lista ↔ Grilla** (`vt-view-switch` + `catalog-view-stage` sin deformación ni solapamiento), barra flotante de lote 100% funcional (`Exportar` selección `.xlsx` + `Archivar` masivo) y Container Transform en crear/editar/duplicar/archivar (`product-form-transform`, `product-archive-transform`) | `src/app/features/inventory/productos-page/productos-page.component.*`, `src/app/shared/ui/ui-export-menu/ui-export-menu.component.ts` |

- **Verificación Fase 2B.4:** `npm run build` (**0 errores**) y `npx ng test --watch=false` (**36/36 archivos, 195/195 tests PASS**).

---

## 10. Fase 2B.5 — Inventario → Análisis M3 Expressive

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **Corrección de Precisión en `InventoryService`** | Excluye ventas anuladas (`cancelled`/`anulada`) y productos archivados del cálculo de rotación/demanda, usa `product.minStock` real por prenda, corrige el umbral de sobrestock de 3 días a `60` días de cobertura, elimina mensajes literales con `"Infinity días"` y mejora la sugerencia de reposición cuando hay quiebre sin ventas recientes | `src/app/core/services/inventory.service.ts`, `src/app/core/services/inventory.service.spec.ts` |
| **Reglas Puras de Salud Financiera, ABC y Liquidación** | `computeCapitalHealth()` con porcentajes normalizados (`Activo / Lento / Congelado`) y fallback local si `/liquidacion` demora o falla; `buildLiquidationPlanItems()` con 3 escalones (`-20% / -30% / -40%`), `classifyFairRotation()`, `buildInventoryAbcItems()` (clasificación Pareto **A / B / C** cruzando ventas válidas 30d vs. capital en stock) y exportación contable en 5 hojas (`Resumen Ejecutivo`, `Análisis ABC`, `Plan Liquidación`, `Rotación por Feria`, `Sugerido Comprar`) | `src/app/features/inventory/domain/inventory-analytics.rules.ts`, `src/app/features/inventory/domain/inventory-analytics.rules.spec.ts` |
| **Upgrade ApexCharts (RadialBar + Comparativo)** | `ApexChartConfigService` añade `getRadialBarChartConfig()` (anillos concéntricos con paleta semántica fija Verde/Ámbar/Rojo/Azul cielo que nunca choca con temas verdes), corrige `getBarChartConfig()` para barras horizontales y soporta columnas agrupadas con leyenda (`Ventas 30d` vs. `Capital Stock`) | `src/app/core/services/apex-chart-config.service.ts` |
| **Análisis de Inventario Full-Width M3** | `ChangeDetectionStrategy.OnPush`, Hero Financiero Maestro con esferas/orbes OKLCH compactas y más ágiles (`4.6s–6.8s`, adaptativas claro/oscuro) integrando Capital Inventariado + 3 pilares (`Activo / Lento / Congelado`), panel táctico paginado para 200+ SKUs con búsqueda rápida y sub-filtros compactos (`Rotación Feria`, `Liquidación` con diálogo M3 Container Transform `analysis-discount-transform` y `Reposición`), Matriz **Rentabilidad ABC** paginada con búsqueda y filtros `A / B / C`, columna derecha con **Multi-RadialBar de Salud** + **Comparativo Ventas 30d vs. Capital en Stock** y sync en vivo vía `BroadcastChannel` | `src/app/features/inventory/analisis-page/analisis-page.component.*`, `src/styles.css` |

- **Verificación Fase 2B.5:** `npm run build` (**0 errores**) y `npx ng test --watch=false` (**39/39 archivos, 200/200 tests PASS**).

---

## 11. Fase 2B.6 — Inventario → Compras M3 Expressive

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **Reglas Puras de Compras y Kardex** | `parseMovementDate()` (soporta `LocalDateTime` en array de Spring Boot e ISO), `resolveMovementUnitCost()` / `resolveMovementTotalCost()`, `computeMovementsSummary()` (entradas, inversión `S/`, unidades ingresadas y ajustes netos), `filterMovements()` (búsqueda por prenda, `#MOV`, proveedor, factura, motivo, talla, color y usuario), `computeMovementOperationPlan()` (corrige el cálculo de variación neta en ajustes negativos y valida stock físico `>= 0`) y `buildMovementsExportSections()` (2 hojas: `Resumen Ejecutivo` y `Kardex Compras`) | `src/app/features/inventory/domain/inventory-movements.rules.ts`, `src/app/features/inventory/domain/inventory-movements.rules.spec.ts` |
| **Sincronización Multi-Pestaña en `InventoryMovementService`** | Integración de `BroadcastChannel('denraf-sales-sync')` con limpieza en `DestroyRef` y método `notifyInventoryChanged()` para actualizar Dashboard, POS, Productos y Análisis tras compras o ajustes | `src/app/core/services/inventory-movement.service.ts` |
| **Kardex de Compras Full-Width y Diálogo Wizard M3 Expressive** | Reemplazo total de `UiAnimatedDialogComponent`, `stone-*` y `<select>` nativos por `<app-ui-page-header [compact]="true">`, `<app-ui-export-menu type="inventory">`, 4 KPIs reales sin bordes, búsqueda `[F2]`/`Esc`, filtros `<m3-chip type="filter">`, paginación con `<m3-button-group>` (`10 \| 20 \| 50`), tabla + cards móviles con foto `4:5`, swatches reales (`resolveColorSwatch`) y columna **Inversión (`S/`)**; diálogo Wizard `<m3-dialog variant="expressive" size="xl" tone="primary" [managedClose]="true">` alineado con `ProductFormModalComponent`: selector `Compra \| Ajuste` en `[dialog-header-extra]`, `<m3-tabs variant="secondary">` en 2 pasos (`1. Prenda y Cantidades` · `2. Comprobante y Motivo`) con altura fija `md:h-[430px]` y transición Shared-Axis X (cero saltos y cero labels truncados), Container Transform (`movement-form-transform`), catálogo buscable en grilla de 2 columnas, variantes agrupadas canónicamente por talla en 3 columnas con vista previa `Actual → Nuevo`, fila amplia de 3 columnas (`Costo unitario S/`, `Factura / Boleta`, `Proveedor`), bloqueo `isSubmitting` anti doble envío y verificación estricta del resultado del backend antes de actualizar el stock local | `src/app/features/inventory/inventory-movements/inventory-movements.component.*`, `src/app/features/inventory/inventory-movements/inventory-movements.component.spec.ts`, `src/styles.css` |

- **Verificación Fase 2B.6:** `npm run build` (**0 errores**) y `npx ng test --watch=false` (**42/42 archivos, 217/217 tests PASS**). Contrato alineado al 100% con `RegistrarMovimientoUseCase` (`varianteId`, `quantity = nextStock >= 0` en ajustes, lectura de `quantityBefore → quantityAfter`, paginación Spring Boot 3.3+ `VIA_DTO` `response.page.*` y sincronización directa vía `ProductService.forceSync()` sin sobreescribir stock manualmente).

---

## 12. Fase 2B.7 — Clientes CRM M3 Expressive

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **Reglas Puras CRM y Exportación** | `parseClientDate()` (soporte `LocalDateTime` array de Spring Boot e ISO), `formatRelativeVisit()` por día calendario local (corrige falsos `"Hoy"` tras medianoche), `buildWhatsappUrl()` sin duplicar prefijo país `51` y con saludo prellenado, validadores `isValidClientEmail()` / `isValidClientPhone()`, `enrichClientsWithSales()` cruzando ventas válidas de `SalesService` (excluyendo anuladas) para obtener compras reales, ticket promedio e historial reciente, `computeClientsSummary()`, `filterAndSortClients()` (`ltv \| recent \| name`), `paginateClients()` y `buildClientsExportSections()` (`Resumen CRM` + `Directorio Clientes`) | `src/app/features/clients/domain/client.rules.ts`, `src/app/features/clients/domain/client.rules.spec.ts` |
| **Hardening y Sync en Vivo de `ClientService`** | Suscripción a `BroadcastChannel('denraf-sales-sync')` con limpieza en `DestroyRef` para refrescar LTV/segmentos tras ventas o anulaciones en cualquier pestaña; nuevos métodos verificados `updateClientAsync()` y `deleteClientAsync()` que evitan cerrar diálogos ante errores del servidor, `forceSync()` asíncrono (`Promise<void>`) y toasts limpios sin emojis duplicados | `src/app/core/services/client.service.ts` |
| **Directorio CRM Master-Detail, Ficha Clienteling y Wizard M3** | Eliminación total de `stone-*`, `material-symbols-outlined`, `UiAnimatedDialogComponent`, `UiInputComponent`, `UiButtonComponent` y modal artesanal `fixed inset-0`; header compacto con `<app-ui-export-menu type="clients">`, sync y `Nuevo Cliente` (Container Transform `client-form-transform`), 4 KPIs *filled* sin bordes con barra de distribución de cartera (`Audiencia`, `VIP`, `Recurrentes`, `LTV Acumulado S/`), layout **Master-Detail (`8/4 cols` en `≥ xl`)** con lista maestra boutique unificada (selección por superficie tonal + indicador lateral redondeado de `3px` sin bordes duros, LTV + progreso de nivel inline, navegación `[F2]`/`Esc`/`↑`/`↓` y paginación `12 \| 24 \| 48`), **Ficha Clienteling lateral sticky** con halo OKLCH, barra de progreso al siguiente nivel (`computeClientTierProgress`), acceso directo `Agregar tallas y estilo →` al Paso 2 del Wizard, timeline real de compras, WhatsApp directo y acciones concentradas (`Editar` / `Eliminar` con Container Transform); Wizard Crear/Editar en 2 pasos (`md:h-[330px]`) con vista previa en vivo en Paso 1, curva `28–38` en una línea sin chip huérfano, notas sin handle de resize y hint dinámico en el footer | `src/app/features/clients/clients-page.component.*`, `src/app/features/clients/clients-page.component.spec.ts`, `src/styles.css` |

- **Verificación Fase 2B.7:** `npm run build` (**0 errores**) y `npx ng test --watch=false` (**44/44 archivos, 230/230 tests PASS**). Incluye identidad cromática completa por nivel (`Nuevo` / `Recurrente` / `VIP`), serialización real contra `List<String> preferences` de `ClienteRequest`/`ClienteResponse` (`encodeClientPreferences`/`decodeClientPreferences`), inferencia automática de talla y prenda favorita desde `sale.items` válidos, alerta de inactividad `>= 30` días y mensajes contextuales de WhatsApp.

---

## 13. Fase 2B.8 — Reportes Financieros M3 Expressive (Frontend + Backend)

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **Métricas Reales en Backend (`denraf-backend`)** | Ampliación de `ReporteVentas`, `ObtenerReporteUseCase` y `ReporteController` para calcular y exponer `ventasPorMetodoPago`, `ventasPorHora`, `totalDescuentos`, `ventasAnuladas`, `montoAnuladas`, `ingresosFeriaJueves`/`ingresosFeriaDomingo` y tendencia/confianza real de ferias (`tendenciaJueves`, `tendenciaDomingo`, `tendenciaProximaFeria`, `confianzaProximaFeria`), además de soporte `desde`/`hasta` y `custom` en `/exportar/excel`, `/pdf` y `/csv` | `denraf-backend/.../ReporteVentas.java`, `ObtenerReporteUseCase.java`, `ReporteController.java`, `FinanzasYReportesPrecisionTest.java` |
| **Reglas Puras y Respaldo por Ventana de Fechas** | `computeRealProfitSeries()` (margen real `netProfit / totalRevenue`), `computeNextFairSchedule()` (días reales + fecha en español `es-PE` + contexto honesto cuando una feria aún no tiene histórico), `filterSalesByReportWindow()`, `resolveOperationalMetrics()`, `buildPaymentBreakdown()`, `buildCategoryBreakdown()`, `enrichTopProducts()` (miniaturas reales `4:5` desde `ProductService` + ganancia neta en `S/`), `buildHeatmapMatrix()` (expansión dinámica de horas nocturnas + franja horaria fuerte), `mergeVendorsPerformance()`, `buildAbcBreakdown()` y exportación contable numérica de 7 hojas | `src/app/features/reports/domain/reports.rules.ts`, `src/app/features/reports/domain/reports.rules.spec.ts` |
| **Hardening `ReportService` y Gráficos OKLCH** | `ReportService` con `error`, `isRefreshing`, `refresh()`, `refreshSilent()` y `BroadcastChannel('denraf-sales-sync')`; `ApexChartConfigService` actualiza `getHeatmapChartConfig()` con rampa tonal OKLCH de 4 niveles vía `mixHex()` y `enableShades: false` (eliminando celdas lavadas en blanco/gris), `getDonutChartConfig()` con `showLegend` configurable, separador de miles `es-PE` y paleta viva sin gris pizarra, y `getBarChartConfig()` horizontal estilizado | `src/app/core/services/report.service.ts`, `src/app/core/services/apex-chart-config.service.ts` |
| **Reportes Financieros Full-Width M3 Expressive (P&L + 3 Lentes BI)** | Re-arquitectura completa abandonando el muro vertical de 5 filas: Hero Ejecutivo P&L unificado con aureola OKLCH (**Ingresos Netos → Costo Mercadería → Ganancia Neta → Ticket Promedio**, barra de rentabilidad y counters de Descuentos/Anuladas/Mejor Feria) + navegación por **3 lentes enfocadas** (`Finanzas y Canales` con curva real, `Ferias vs. Tienda` armonizado en tonos M3 sin caja negra disruptiva y `Mix de Cobros` en barra apilada limpia; `Catálogo y ABC` con fotos `4:5` ordenables por Ingresos/Margen/Unidades, dona limpia sin etiquetas superpuestas y Matriz Pareto interactiva; `Equipo, Ferias y Horas` con barras horizontales de vendedores, predicción en español y Heatmap OKLCH de 4 tonos reales) | `src/app/features/reports/reports-page.component.*`, `src/app/features/reports/reports-page.component.spec.ts` |

- **Verificación Fase 2B.8:** Backend `./mvnw test` (**66/66 tests PASS**); Frontend `npm run build` (**0 errores**) y `npx ng test --watch=false` (**46/46 archivos, 241/241 tests PASS**). También se unificó `PeriodSelectorComponent` con `M3DateRangeDialogComponent` (Container Transform `period-range-transform` y navegación completa por teclado para Reportes y Dashboard).

---

## 14. Fase 2B.9 — Metas y Logros M3 Expressive (Frontend + Backend)

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **Historial Completo, Período/Recompensa y Borrado Real (`denraf-backend`)** | `GestionarGamificacionUseCase.obtenerMetasUsuario()` devuelve todas las metas del usuario (activas + completadas/vencidas, inicializando metas por defecto si no hay activas); `POST /api/gamification/admin/goals` acepta `type` (`daily \| weekly \| monthly \| custom`) y `reward` opcional con `endDate` calculado; nuevo `DELETE /api/gamification/admin/goals/{id}` protegido con `@PreAuthorize("hasRole('ADMIN')")` | `denraf-backend/.../GamificationController.java`, `GestionarGamificacionUseCase.java`, `GamificationAndExportPhase3Test.java`, `SecurityAndExceptionHandlingWebMvcTest.java` |
| **Reglas Puras y Sync en Vivo (`GamificationService`)** | `goals.rules.ts` (`parseGoalDate`, `computeLevelMetrics` alineado a 500 pts/nivel, `computeGoalProgress` protegido contra división por 0, `formatGoalMetricValue` con formato moneda `S/`, `formatGoalRemainingDays`, `filterGoalsByStatus`, `filterAchievements`, `enrichLeaderboard`); `GamificationService` añade `isLoading`, `isRefreshing`, `error`, `refresh()`, `refreshSilent()`, suscripción a `BroadcastChannel('denraf-sales-sync')` y métodos verificados `assignAdminGoalAsync()` / `deleteGoalAsync()` | `src/app/features/goals/domain/goals.rules.ts`, `src/app/core/services/gamification.service.ts` |
| **Vista de Metas M3 Expressive (Estudio Asimétrico de Gamificación)** | Extracción del monolito de 781 líneas a `.ts/.html/.css` con `ChangeDetectionStrategy.OnPush` y layout propio asimétrico (`4/8 cols`): carril izquierdo sticky con **Pasaporte del Vendedor** (anillo radial SVG de nivel, tira rodante de 7 días de racha y totales acumulados) + **Podio del Equipo** siempre visible; escenario derecho con **Misiones Comerciales** adaptativas (anillo radial `%`, coaching `Faltan S/ ...` y borrado admin) + **Vitrina de Galardones** con identidad cromática por tier (`Bronce / Plata / Oro / Platino`) y destacado «Próximo galardón a desbloquear», más diálogos `<m3-dialog>` con Container Transform (`goal-form-transform`, `goal-delete-transform`) | `src/app/features/goals/goals-page.component.*`, `src/app/features/goals/goals-page.component.spec.ts`, `src/styles.css` |

- **Verificación Fase 2B.9:** Backend `./mvnw test` (**67/67 tests PASS**); Frontend `npm run build` (**0 errores**) y `npx ng test --watch=false` (**48/48 archivos, 251/251 tests PASS**).

---

## 15. Fase 2B.10 — Usuarios y Control de Acceso IAM M3 Expressive (Frontend + Backend)

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **Estado de Cuenta, Reactivación y Protección Anti Auto-Degradación (`denraf-backend`)** | `UserSummaryResponse` expone `activo` y `createdAt`; `GET /api/auth/users` soporta `?includeInactive=true`; `PUT /api/auth/users/{id}` bloquea auto-degradación de rol `ADMIN → VENDOR` devolviendo `409 Conflict`; nuevo `PATCH /api/auth/users/{id}/reactivate` protegido con `ROLE_ADMIN` y cubierto en tests WebMvc | `denraf-backend/.../UserSummaryResponse.java`, `AuthController.java`, `SecurityAndExceptionHandlingWebMvcTest.java` |
| **Reglas IAM Puras y Contrato `VENDOR` (`BackendAuthService`)** | Corrección del bug crítico `VENDEDOR` → `VENDOR` (alineado con `@Pattern(regexp="ADMIN\|VENDOR")`), validación real `8–72` caracteres con indicador de fortaleza, matriz RBAC 1:1 con `SecurityConfig.java` + `app.routes.ts`, soporte `ApiService.patch()` + `reactivateUser()` y `syncCurrentUserProfile()` para refrescar el sidebar si el admin edita su propia cuenta | `src/app/features/users/domain/users.rules.ts`, `src/app/core/services/backend-auth.service.ts`, `src/app/core/services/api.service.ts` |
| **Consola IAM de Credenciales + Paneles de Rol M3 Expressive** | Reemplazo total de `stone-*`, `UiAnimatedDialogComponent`, `UiInputComponent` y modal artesanal `fixed inset-0` por arquitectura dedicada IAM (`ChangeDetectionStrategy.OnPush`) sin huecos vacíos ni redundancias: barra de comando con búsqueda `[F2]`/`Esc` y filtros compactos con View Transitions (`users-list-stage`), **Grid Bento Adaptable de Tarjetas Credencial** (`2 cols` para ≤2 cuentas / `3 cols` desde 3+, siempre priorizando al usuario en sesión primero) con correo copiable en 1 clic y telemetría desde `GamificationService`, **2 Paneles Comparativos de Rol** (`Asesor 4/10` Operar/Solo lectura vs `Administrador 10/10` Control total con foco reactivo al filtro) y diálogos `<m3-dialog>` con tarjetas seleccionables de rol e íconos nativos + Container Transform (`user-form-transform`, `user-status-transform`) | `src/app/features/users/users-page.component.*`, `src/app/features/users/users-page.component.spec.ts`, `src/styles.css` |

- **Verificación Fase 2B.10:** Backend `./mvnw test` (**67/67 tests PASS**); Frontend `npm run build` (**0 errores**) y `npx ng test --watch=false` (**50/50 archivos, 260/260 tests PASS**).

## 16. Fase 2B.11 — Ajustes del Sistema y Conexión Real POS/Tickets/Alertas M3 Expressive (Frontend + Backend)

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **Validación de URLs y Tests WebMvc (`denraf-backend`)** | Validación `@Pattern("^$\|^https?://\\S+$")` en `logoUrl`, `yapeQrUrl` y `plinQrUrl` dentro de `ConfiguracionRequest`; cobertura WebMvc para rechazo `400` de esquemas inseguros y guardado válido con IGV `0%` | `denraf-backend/.../ConfiguracionRequest.java`, `SecurityAndExceptionHandlingWebMvcTest.java` |
| **Integraciones Reales POS, Tickets y Stock Bajo** | Corrección del bug fiscal `|| 18` → `?? 18` en Checkout, `UiTicket`, Historial, Detalle y Exportador (soporte real para IGV `0%`); inyección de `logoUrl`, `phone` y `ticketFooterMessage` en `printThermalReceipt` y tickets; exhibición en vivo de **QR y teléfono Yape/Plin** + `autoPrint` en `PosCheckoutDialogComponent`; umbral dinámico `lowStockThreshold` en `ProductService.lowStockProducts` y control `lowStockAlerts` en `NotificationEngineService` | `src/app/core/utils/thermal-receipt-printer.ts`, `pos-checkout-dialog.component.ts`, `ui-ticket.component.ts`, `sale-detail-modal.component.ts`, `sales-history.component.ts`, `sales-report-exporter.service.ts`, `product.service.ts`, `notification-engine.service.ts` |
| **Centro de Configuración M3 Expressive + Estudio OKLCH y Ticket en Vivo** | Eliminación total de `stone-*`, `UiInputComponent`, `UiButtonComponent`, toggles artesanales y campos no operativos (IMEI/vencimiento/SMTP/USD-EUR falso). Consolidación responsiva en **2 secciones balanceadas sin huecos ni solapamiento en móvil (`pb-24 lg:pb-7`)**: `Tienda y Caja` (Identidad, Logo/Pie, Billeteras QR Yape/Plin, **Vista previa de ticket 80mm en vivo**, presets IGV y switches `<m3-switch>` accesibles) y `Apariencia` (*M3 Expressive Studio* con **9 presets curados + barra espectro OKLCH Hue/Croma en vivo**), normalización segura de `null` JPA (`normalizeBusinessConfig`), estado dirty (`Ctrl+S`) y View Transitions (`settings-stage`) | `src/app/features/settings/settings-page.component.*`, `src/app/features/settings/domain/settings.rules.ts`, `src/app/core/theme/theme.service.ts`, `src/styles.css` |

- **Verificación Fase 2B.11:** Backend `./mvnw test` (**68/68 tests PASS**); Frontend `npm run build` (**0 errores**) y `npx ng test --watch=false` (**52/52 archivos, 268/268 tests PASS**).

## 17. Fase 2B.12 — Notificaciones en Tiempo Real (SSE + PostgreSQL), M3 Container Transform y Snackbar Top-Layer

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **Persistencia, SSE Real-Time y Eventos Reales de Negocio (`denraf-backend`)** | Migración Flyway `V3__notificaciones_realtime.sql` + entidad `Notificacion`, `NotificacionRepository`, `GestionarNotificacionesUseCase`, `SseNotificacionBroadcaster` (`SseEmitter` + heartbeat 25s + filtrado RBAC por rol/usuario) y `NotificacionController` (`/api/notificaciones` + `/stream`). Emisión estricta vía `NotificacionEventosListener` y `GamificationVentaEventListener` SOLO ante eventos reales post-commit: venta registrada, venta anulada, ingreso de compra, cruce real a stock bajo/agotado y meta recién completada al 100% | `denraf-backend/.../V3__notificaciones_realtime.sql`, `Notificacion.java`, `GestionarNotificacionesUseCase.java`, `NotificacionEventosListener.java`, `SseNotificacionBroadcaster.java`, `NotificacionController.java` |
| **Cliente SSE Autenticado + Eliminación de Ruido Sintético** | `NotificationService` reemplaza `localStorage` por hidratación REST + stream SSE autenticado con `fetch` (`Authorization: Bearer`, reconexión exponencial, persistencia optimista); `NotificationEngineService` elimina todos los resúmenes sintéticos al arrancar (`Resumen de ventas`, `Prenda más vendida`, `Sin ventas ayer`); `SalesService` y `PosFacade` eliminan notificaciones y toasts duplicados | `src/app/core/services/notification.service.ts`, `src/app/core/services/notification-engine.service.ts`, `src/app/core/services/sales.service.ts`, `src/app/features/pos/application/pos.facade.ts` |
| **Container Transform Desktop (YouTube Web) + Vista Móvil Dedicada (YouTube Mobile) + M3 Snackbar Top-Layer** | En Desktop (`≥ 768px`), la campana expande mediante **M3 Container Transform (`notif-popover-transform`)** hacia el popover flotante anclado (cero fondo oscuro, cabecera en 1 línea con `✓` y `⚙`, secciones *Importante* / *Más notificaciones*). En Móvil (`< 768px`), tocar la campana cierra `"Más"` y navega con **View Transitions** a `/notifications` en pantalla limpia (más punto de no leídas en el tab `"Más"`). `UiToastComponent` promovido al Top Layer nativo (`popover="manual"`) como Google M3 Inverse Snackbar inferior centrado sobre cualquier `<dialog>` | `src/app/shared/ui/ui-notification-center/ui-notification-center.component.*`, `src/app/features/notifications/notifications-page.component.ts`, `src/app/layout/main-layout.component.*`, `src/app/shared/ui/ui-toast/ui-toast.component.ts`, `src/styles.css` |

- **Verificación Fase 2B.12:** Backend `./mvnw test` (**72/72 tests PASS**); Frontend `npm run build` (**0 errores**) y `npx ng test --watch=false` (**54/54 archivos, 274/274 tests PASS**).

## 18. Fase 2B.13 — Punto de Venta (POS) Alineación Backend/SSE, Nota Comercial y Comprobante M3 Expressive

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **SSE Multi-Dispositivo en Catálogo y Ventas** | `ProductService` y `SalesService` reaccionan a `NotificationService.latestRealtimeEvent()` (`sales` / `stock`) manteniendo el stock disponible y el resumen diario de caja sincronizados entre dispositivos sin recargar | `src/app/core/services/product.service.ts`, `src/app/core/services/sales.service.ts` |
| **Reglas de Catálogo, Códigos `BAR-*` y Totales del Backend** | `filterPosProducts()` y `findProductByBarcode()` excluyen prendas `archived`, buscan por `product.barcode` (insensible a mayúsculas) y priorizan prendas disponibles antes que agotadas; `PosFacade` añade `resolveSearchEnter()`, expone `taxPercent`, `lowStockThreshold` y `cashierName`, construye `lastCompletedSale` con `subtotal`/`tax`/`discount`/`total` confirmados por `VentaResponse` y suprime el toast duplicado cuando el modal de comprobante ya está en foco | `src/app/features/pos/domain/pos-cart.rules.ts`, `src/app/features/pos/application/pos.facade.ts`, `src/app/features/pos/domain/pos-cart.models.ts` |
| **Catálogo, Nota Comercial y Pasarela/Ticket M3 Expressive** | Cabecera viva con usuario en sesión (reemplazando `CAJA-01`), umbral de stock bajo dinámico desde Ajustes, búsqueda `[F2]` con `Enter` para añadir o abrir tallas, **Venta en caliente (`PosQuickProductModalComponent` + `ProductService.createProductAsync`)** para registrar prendas recién llegadas con precio final (y costo/talla/SKU opcional editable luego en Productos) agregándolas al instante al carrito con UUID real, extracción del mensaje real de error HTTP + re-sync de stock al fallar un cobro; Nota Comercial sin `#4031` inventado, barra tonal compacta con glider elástico `.pos-seg-glider` de Canal + Comprobante en 1 fila, z-index limpio en buscador de clientes, miniaturas `4:5` en cada ítem del carrito, botón `Ir al catálogo` oculto correctamente en desktop e IGV dinámico; Pasarela sin warning `NG0956` (`track $index`), superficies tonales M3 sólidas (sin aurora vidriosa), confirmación con `Enter` en efectivo, comprobante con `Op. Gravada` real (`total - tax`), `Total`/`Recibido`/`Vuelto`, `Atendió` real (pantalla y ticket térmico 80mm), pie legal sin `truncate` y envío por WhatsApp habilitado incluso para `Clientes Varios` | `src/app/features/pos/pos-page/pos-page.component.*`, `src/app/features/pos/ui/pos-quick-product-modal/pos-quick-product-modal.component.ts`, `src/app/features/pos/ui/pos-checkout-dialog/pos-checkout-dialog.component.ts`, `src/app/core/utils/thermal-receipt-printer.ts`, `src/styles.css` |

- **Verificación Fase 2B.13:** `npm run build` (**0 errores**) y `npx ng test --watch=false` (**54/54 archivos, 275/275 tests PASS**).

## 19. Fase 2B.14 — Historial de Ventas: Contrato de Anulación, Paridad Fiscal y RBAC (Backend + Frontend)

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **Anulación Transaccional con Motivo y Control de Stock (`denraf-backend`)** | Nuevo `CancelarVentaRequest(reason, restoreStock)` opcional en `POST /api/ventas/{id}/cancelar` (retrocompatible); `CancelarVentaUseCase` persiste `Anulación: <motivo>` en `notes`, condiciona la devolución de stock a `restoreStock` dentro de la misma transacción y revierte siempre el LTV; cobertura en `CancelarVentaUseCaseTest` | `denraf-backend/.../CancelarVentaRequest.java`, `CancelarVentaUseCase.java`, `VentaController.java`, `CancelarVentaUseCaseTest.java` |
| **IGV Histórico Real, Clientes Reactivos y Sincronización LTV** | `mapSaleDtoToDomain()` respeta `raw.tax` persistido en BD (`Op. Gravada = total - tax`) evitando reescrituras contables cuando cambia Ajustes; `SalesService` envía `{ reason, restoreStock }`, re-mapea reactivamente las ventas cuando `ClientService.clients()` termina de hidratar (elimina race condition de `"Cliente Registrado"` tras F5) y llama a `clientService.forceSync()` al anular | `src/app/features/sales/infrastructure/sales.mapper.ts`, `src/app/core/services/sales.service.ts`, `src/app/features/sales/domain/sales.port.ts`, `src/app/features/sales/infrastructure/sales-http.adapter.ts` |
| **RBAC `VENDOR`, Motivo de Anulación y Paridad con Recibo POS** | `SalesHistoryComponent` evita `403` llamando `getUsers()` solo para `ADMIN`, prioriza `sale.createdBy` para el cajero real y aplica `canCancelSale(sale)` (solo admin o dueño); elimina `CAJA-01` / `"Caja activa POS"`, muestra `cancellationReason` en Inspector y Modal, habilita WhatsApp con número rápido para `Clientes Varios`, y alinea `SaleDetailModalComponent` + impresión 80mm a superficies tonales M3 sólidas con `logoUrl`, teléfono, `ticketFooterMessage` completo y `cashierName` | `src/app/features/sales/sales-history/sales-history.component.*`, `src/app/features/sales/ui/sale-detail-modal/sale-detail-modal.component.ts`, `src/app/features/sales/domain/sales.rules.ts` |

## 20. Fase 2B.15 — Inventario → Productos: Archivado Real, Variantes en Edición, Costo Pendiente y Consola M3 Expressive (Backend + Frontend)

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **Archivado Seguro + Reactivación + RBAC PATCH (`denraf-backend`)** | `EliminarProductoUseCase` archiva a `status = "inactive"` cuando el producto tiene ventas registradas (eliminando el fallo silencioso `409`) y borra físicamente si nunca se vendió; `ActualizarProductoUseCase.reactivar()` + `PATCH /api/productos/{id}/reactivate` protegido en `SecurityConfig` solo para `ADMIN`; cobertura en `ProductoLifecycleUseCaseTest` | `denraf-backend/.../EliminarProductoUseCase.java`, `ActualizarProductoUseCase.java`, `ProductoController.java`, `SecurityConfig.java`, `ProductoLifecycleUseCaseTest.java` |
| **Mapeo `inactive ↔ archived`, Variantes Nuevas sin `400` y Persistencia Confirmada** | `product.mapper.ts` traduce `inactive ↔ archived` y sanea `placeholder-product` / IDs vacíos; `ProductPort` / `ProductHttpAdapter` retornan el `Product` real del backend en `PUT` y agregan `reactivate()`; `ProductService` incorpora `updateProductAsync()`, `reactivateProduct()` y `deleteProduct()` verificado contra el servidor; `ProductFormModalComponent` omite `id` en variantes nuevas al editar (fix definitivo del `400` en `ActualizarProductoUseCase`), agrega categorías dinámicas + campo libre y reemplaza la aurora vidriosa del Paso 3 por superficie tonal M3 sólida | `src/app/features/inventory/infrastructure/product.mapper.ts`, `product-http.adapter.ts`, `src/app/features/inventory/domain/product.port.ts`, `product.rules.ts`, `src/app/core/services/product.service.ts`, `src/app/features/inventory/ui/product-form-modal/product-form-modal.component.*` |
| **Consola Catálogo M3 Expressive, Filtros Container Transform y RBAC `VENDOR`** | Tira unificada de 4 KPIs sin cajas pesadas (excluye prendas archivadas y no infla `Margen real` con productos `cost = 0` de Venta en caliente), glider único de salud de stock + popover `Filtros` con M3 Container Transform (`products-filters-transform` sobre `vt-notif-popover`: Categoría, Activas/Archivadas y `Solo sin costo`), fallback boutique `checkroom` en tabla y aurora viva `.prod-card-aurora` en grilla `4:5`, badge interactivo `Sin costo`, botón `Reactivar` 1-clic, paginación completa `« ‹ › »` en lienzo fijo desktop y modo consulta limpio para `VENDOR` | `src/app/features/inventory/productos-page/productos-page.component.*`, `src/app/features/inventory/inventory-layout.component.ts`, `src/styles.css` |

- **Verificación Fase 2B.15:** Backend `./mvnw test` (**74/74 tests PASS**); Frontend `npm run build` (**0 errores**) y `npx ng test --watch=false` (**54/54 archivos, 278/278 tests PASS**).

## 21. Fase 2B.16 — Inventario → Análisis: Precisión de Capital, Liquidación Asíncrona, Ventas Netas 30d y Sync SSE (Backend + Frontend)

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **Exclusión de Prendas Agotadas (`stock = 0`) en Liquidación y Rotación (`denraf-backend` + Frontend)** | `LiquidacionService.calcularLiquidacion()` filtra `p.getStock() != null && p.getStock() > 0` para no clasificar prendas agotadas como `CONGELADO` ni sugerir liquidarlas; `classifyFairRotation()` y el fallback local de `computeCapitalHealth()` excluyen `stock <= 0` para que Rotación Feria no liste prendas sin unidades físicas como estancadas | `denraf-backend/.../LiquidacionService.java`, `LiquidacionServiceTest.java`, `src/app/features/inventory/domain/inventory-analytics.rules.ts` |
| **Eliminación de Race Condition al Aplicar Precio de Liquidación** | `AnalisisPageComponent.confirmApplyLiquidationPrice()` espera `await productService.updateProductAsync(...)` con bloqueo `isApplyingDiscount` antes de invocar `fetchLiquidaciones(false)` y cerrar el diálogo, garantizando que el backend recalcule sobre el precio persistido | `src/app/features/inventory/analisis-page/analisis-page.component.ts`, `src/app/features/inventory/analisis-page/analisis-page.component.html` |
| **Ingresos Netos 30d con Descuento, Umbral Dinámico y `Sin costo` (`cost = 0`)** | `InventoryService` pondera `sale.discount` proporcionalmente sobre las ventas válidas de 30 días, lee `lowStockThreshold` desde Ajustes y excluye prendas `archived` en `productsByCategory`; `InventoryAbcItem` y `LiquidationPlanItem` exponen `missingCost` (`cost <= 0`) mostrando `Sin costo` / `Costo pendiente de registro` en Matriz ABC, Liquidación y exportación Excel en lugar de márgenes ficticios del `100%` | `src/app/core/services/inventory.service.ts`, `src/app/features/inventory/domain/inventory-analytics.rules.ts`, `src/app/features/inventory/analisis-page/analisis-page.component.html` |
| **Sincronización Multi-Dispositivo en Vivo por SSE** | `AnalisisPageComponent` escucha `NotificationService.latestRealtimeEvent()` (`sales` / `stock`) para refrescar `/api/inventario/liquidacion` automáticamente ante ventas, anulaciones o movimientos desde otros dispositivos, manteniendo intacto el diseño visual del módulo | `src/app/features/inventory/analisis-page/analisis-page.component.ts`, `src/app/features/inventory/analisis-page/analisis-page.component.spec.ts` |

- **Verificación Fase 2B.16:** Backend `./mvnw test` (**74/74 tests PASS**); Frontend `npm run build` (**0 errores**) y `npx ng test --watch=false` (**54/54 archivos, 279/279 tests PASS**).

## 22. Fase 2B.17 — Inventario → Compras y Kardex: Costo Atómico, Lote Transaccional, Snapshot `V4`, Búsqueda/Fechas Server-Side y UI M3 Expressive (Backend + Frontend)

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **Costo Atómico, Lote `POST /api/movimientos/lote`, Snapshot `V4` y Búsqueda (`denraf-backend`)** | Migración Flyway `V4__movimientos_variant_snapshot.sql` (`size`, `color` + backfill desde `variantes`); `RegistrarMovimientoUseCase` actualiza `producto.cost` y `updatedAt` dentro de la misma transacción en entradas con `unitCost > 0` (eliminando el bug donde el frontend pisaba el stock nuevo con un `PUT /api/productos` viejo), bloquea movimientos sin `varianteId` en prendas con variantes y agrega `ejecutarLote()` publicando 1 solo `MovimientoLoteRegistradoEvent` consolidado por prenda en `NotificacionEventosListener`; `GET /api/movimientos` añade búsqueda `search` sobre 8 campos | `denraf-backend/.../V4__movimientos_variant_snapshot.sql`, `RegistrarMovimientoUseCase.java`, `MovimientoController.java`, `MovimientoRepositoryAdapter.java`, `NotificacionEventosListener.java`, `RegistrarMovimientoUseCaseTest.java` |
| **Servicio Reactivo con Lote, Fechas y Sync SSE / Multi-Pestaña** | `InventoryMovementService` incorpora `registerBatch()`, `refreshSilent()`, filtros persistentes `search` + `desde`/`hasta` (`currentSearchFilter`, `currentDateRange`) y escucha activa tanto de `BroadcastChannel('denraf-sales-sync')` como de `NotificationService.latestRealtimeEvent()` (`category === 'stock'`) | `src/app/core/services/inventory-movement.service.ts`, `src/app/core/services/inventory-movement.service.spec.ts` |
| **Tira de Abastecimiento, Rango M3, Llenado de Curva y Calculadora por Paquete** | Identidad propia de **Recepción y Kardex** (`.ledger-pulse-strip` con barra proporcional Entradas/Ajustes, proveedores en vista, balance físico y acceso directo `Contar stock`), búsqueda server-side con debounce + `<app-m3-date-range-dialog>` con Container Transform (`movements-range-transform`), paginación completa `« ‹ › »`, scroll móvil corregido, View Transitions bidireccionales entre pasos (`product-wizard-stage`), llenado rápido de curva (`Aplicar` / `Limpiar`), calculadora desplegable **«Compré por paquete»** (`.m3-accordion-morph`) y tokens puros de `src/styles/` | `src/app/features/inventory/inventory-movements/inventory-movements.component.*`, `src/app/features/inventory/domain/inventory-movements.rules.ts`, `src/styles.css` |

- **Verificación Fase 2B.17:** Backend `./mvnw test` (**76/76 tests PASS**); Frontend `npm run build` (**0 errores**) y `npx ng test --watch=false` (**54/54 archivos, 282/282 tests PASS**).

## 23. Fase 2B.18 — Clientes CRM: Borrado Seguro `ADMIN`, Escala Unificada `500/2000`, Teléfono Único, Paginación Completa y UI Clienteling M3 Expressive (Backend + Frontend)

| Artefacto | Responsabilidad / Corrección Principal | Ruta |
|---|---|---|
| **Borrado Seguro, Escala Unificada `500/2000`, Limpieza de Opcionales y Teléfono Único (`denraf-backend`)** | Nuevo `EliminarClienteUseCase` + `DELETE /api/clientes/{id}` protegido solo para `ADMIN` en `SecurityConfig` (desvincula `customer_id = NULL` en `ventas` históricas sin afectar caja); migración `V5__clientes_unificar_tier_escala.sql` y `Cliente.actualizarTier()` alineados a `silver >= S/ 500` y `gold >= S/ 2,000` con `ZoneId.of("America/Lima")`; `Cliente.actualizarPerfil()` permite limpiar `email`/`address`/`phone` opcionales y `CrearClienteUseCase`/`ActualizarClienteUseCase` bloquean celulares duplicados normalizados (`409 Conflict`); búsqueda `search` en `GET /api/clientes` y cobertura en `ClienteLifecycleUseCaseTest` | `denraf-backend/.../V5__clientes_unificar_tier_escala.sql`, `EliminarClienteUseCase.java`, `Cliente.java`, `CrearClienteUseCase.java`, `ActualizarClienteUseCase.java`, `ClienteController.java`, `SecurityConfig.java`, `ClienteLifecycleUseCaseTest.java` |
| **Drenaje Paginado Sin Tope de 100 Clientes, Sync SSE y Talla `26`** | `ClientService` drena todas las páginas de `size=100` (eliminando el truncamiento silencioso a 100 clientes en CRM y POS), escucha `NotificationService.latestRealtimeEvent()` (`sales`) + `BroadcastChannel` y propaga mensajes reales `409` del servidor; `client.rules.ts` unifica umbrales exactos `>= 500` / `>= 2,000`, incorpora talla `26` en pantalón y filtro `atRisk` (`+30 días`) | `src/app/core/services/client.service.ts`, `src/app/features/clients/domain/client.rules.ts`, `src/app/features/clients/domain/client.rules.spec.ts` |
| **Consola Clienteling Boutique M3 Expressive + Responsive Móvil** | Cabecera propia de **Cartera & Retención** con barra de composición y 3 filtros interactivos (`VIP`, `Recurrentes` y `Por reactivar +30d`), flujo scroll natural en móvil (`< lg`) sin recortes, buscador + orden compacto en 1 fila, paginación completa `« ‹ › »`, ocultamiento RBAC de *Eliminar* para `VENDOR`, insight *Suele llevar* en modal móvil y View Transitions direccionales entre `1 · Contacto` y `2 · Tallas y estilo` | `src/app/features/clients/clients-page.component.*`, `src/app/features/clients/clients-page.component.spec.ts` |

- **Verificación Fase 2B.18:** Backend `./mvnw test` (**80/80 tests PASS**); Frontend `npm run build` (**0 errores**) y `npx ng test --watch=false` (**54/54 archivos, 282/282 tests PASS**).

---

## 6. Ruta de Estudio (Ingeniería Inversa — Dashboard)

1. Revisar [period-selector.component.ts](file:///home/migattedev/Documentos/Sistemas/frontend/denraf-frontend/src/app/shared/ui/period-selector/period-selector.component.ts) y su test [period-selector.component.spec.ts](file:///home/migattedev/Documentos/Sistemas/frontend/denraf-frontend/src/app/shared/ui/period-selector/period-selector.component.spec.ts) para estudiar el control de zona horaria local y el invariante `fin >= inicio`.
2. Inspeccionar `resolveCssColor()` en [apex-chart-config.service.ts](file:///home/migattedev/Documentos/Sistemas/frontend/denraf-frontend/src/app/core/services/apex-chart-config.service.ts) para comprender cómo se puentea CSS OKLCH hacia librerías SVG/Canvas legacy.
3. Comparar [dashboard-page.component.ts](file:///home/migattedev/Documentos/Sistemas/frontend/denraf-frontend/src/app/features/dashboard/dashboard-page.component.ts) y [dashboard-page.component.html](file:///home/migattedev/Documentos/Sistemas/frontend/denraf-frontend/src/app/features/dashboard/dashboard-page.component.html) para ver cómo `computed()` elimina lógica pesada del template y alimenta `<m3-tabs>` y `<m3-linear-progress>`.
