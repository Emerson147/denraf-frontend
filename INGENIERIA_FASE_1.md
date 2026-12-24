# Documentación de Ingeniería — Fase 1: Cimientos Arquitectónicos (`denraf-frontend`)

Este documento detalla la refactorización estructural ejecutada en la **Fase 1** sobre `denraf-frontend`, aplicando **Arquitectura Hexagonal (Puertos y Adaptadores)**, **Clean Architecture por vertical slices**, **patrón Container-Presentational** y una **suite de pruebas unitarias en Vitest**. Está diseñado para estudiar el código mediante ingeniería inversa.

---

## 1. Propósito, Alcance y Regla de Dependencia

En la Fase 0 se estabilizaron los bugs críticos de sesión, datos y caché. En la **Fase 1** se establecieron los cimientos arquitectónicos sobre los tres dominios comerciales críticos (`pos`, `sales` e `inventory`) y la capa transversal `core`, manteniendo 100% de compatibilidad con la API REST de Spring Boot mediante el patrón **Strangler Fig**.

### Regla de Dependencia aplicada al Frontend Angular

```mermaid
flowchart TD
    subgraph UI["Capa de Presentacion (ui/ y pages)"]
        POSPage["PosPageComponent (Container)"]
        POSModals["PosVariantModal / PosClientModal (Presentational)"]
        SalesPage["SalesHistoryComponent (Container)"]
        SalesModals["SaleDetailModal / SaleCancelModal (Presentational)"]
        ProdPage["ProductosPageComponent (Container)"]
        ProdModal["ProductFormModalComponent (Wizard Presentational)"]
    end

    subgraph APP["Capa de Aplicacion (application/ y facades)"]
        PosFacade["PosFacade"]
        SalesSvc["SalesService (Facade compatible)"]
        ProdSvc["ProductService (Facade compatible)"]
    end

    subgraph DOM["Capa de Dominio (domain/ - TypeScript puro, 0 imports Angular)"]
        MoneyRules["money.rules.ts"]
        PosRules["pos-cart.rules.ts"]
        SalesRules["sales.rules.ts"]
        ProdRules["product.rules.ts"]
        SalesPort["SalesPort (abstract class)"]
        ProdPort["ProductPort (abstract class)"]
    end

    subgraph INFRA["Capa de Infraestructura (infrastructure/ y core/services)"]
        SalesHttp["SalesHttpAdapter"]
        SalesMapper["sales.mapper.ts"]
        SalesPdf["SalesReportExporterService"]
        ProdHttp["ProductHttpAdapter"]
        ProdMapper["product.mapper.ts"]
        ApiSvc["ApiService (Transporte HTTP unificado)"]
    end

    POSPage --> POSModals
    POSPage --> PosFacade
    SalesPage --> SalesModals
    SalesPage --> SalesSvc
    SalesPage --> SalesPdf
    ProdPage --> ProdModal
    ProdPage --> ProdSvc

    PosFacade --> PosRules
    PosFacade --> SalesSvc
    SalesSvc --> SalesRules
    SalesSvc --> SalesPort
    ProdSvc --> ProdRules
    ProdSvc --> ProdPort

    PosRules --> MoneyRules
    SalesMapper --> MoneyRules

    SalesHttp -.->|"implementa"| SalesPort
    SalesHttp --> ApiSvc
    SalesSvc --> SalesMapper
    ProdHttp -.->|"implementa"| ProdPort
    ProdHttp --> ProdMapper
    ProdHttp --> ApiSvc
```

> **Invariante clave:** Ningún archivo dentro de `*/domain/` importa `@angular/core`, `HttpClient` ni `rxjs`. Las reglas de negocio dependen únicamente de tipos TypeScript y de `money.rules.ts`, permitiendo ejecutar pruebas en milisegundos sin levantar contenedores HTTP.

---

## 2. Casos de Uso Refactorizados

### CU-101: Checkout en POS con Reglas Puras y Actualización Segura de LTV
- **Actor:** Vendedor / Administrador en `/pos`.
- **Precondiciones:** Sesión activa (`currentUser().id` presente), carrito con artículos dentro del stock disponible y método de pago seleccionado.
- **Flujo Principal:**
  1. `PosPageComponent` delega las operaciones de carrito al `PosFacade` (scoped a la ruta mediante `providers: [PosFacade]`).
  2. `PosFacade` aplica las funciones puras de `pos-cart.rules.ts` (`addCartItem`, `updateCartItemQuantity`, `calculateCartTotals`) consumiendo `SettingsService.taxRate`.
  3. Al confirmar el ticket (`finalizeCheckout()`), el facade captura **antes** de limpiar el estado los valores `saleTotal`, `saleTax` y `customerId`.
  4. Persiste la venta a través de `SalesService.createVenta()` -> `SalesPort.create()`.
  5. Actualiza el LTV del cliente con los valores capturados (`updateClientLtvLocally(customerId, saleTotal)`) — corrigiendo el bug previo donde el carrito y el cliente se limpiaban antes de calcular el LTV — y resetea el estado local únicamente si la persistencia tuvo éxito.
- **Flujo Alternativo:** Si no hay usuario autenticado o falla la petición al backend, se lanza error y el carrito permanece intacto.

### CU-102: Búsqueda Global Pre-Paginación y Exportación PDF Desacoplada
- **Actor:** Administrador en `/sales`.
- **Precondiciones:** Historial cargado para el período seleccionado (`getPeriodDateRange()` en hora local).
- **Flujo Principal:**
  1. `SalesService` obtiene los DTOs vía `SalesPort.fetchAllByFilter()`, los transforma mediante `mapSaleDtoToDomain()` y mantiene `periodSalesSignal` completo.
  2. Al escribir en el buscador (`setSearchQuery()`), `matchingSales` ejecuta `filterSalesByQuery()` sobre **todas** las ventas del período antes de aplicar `paginateSales()` (resolviendo el bug donde buscar una factura de la página 2 devolvía 0 resultados).
  3. Los totales ejecutivos (`computeSalesSummary()`) excluyen ventas anuladas y reflejan exactamente el conjunto coincidente.
  4. Al exportar a Excel o PDF Zen, `SalesHistoryComponent` delega la construcción multi-sección y la generación diferida (`import('jspdf')`) a `SalesReportExporterService`, usando `toLocalDateString()` para el nombre del archivo.

### CU-103: Gestión de Catálogo de Productos con `ProductPort` y Asistente Desacoplado
- **Actor:** Administrador / Vendedor en `/inventario/productos`.
- **Flujo Principal:**
  1. `ProductService` obtiene y persiste productos exclusivamente a través de `ProductPort` (`ProductHttpAdapter` en producción).
  2. `ProductHttpAdapter` traduce `ProductDto` -> `Product` vía `mapProductDtoToDomain()`, calculando el stock agregado desde las variantes mediante `calculateProductStock()`.
  3. `ProductosPageComponent` delega el filtrado y la paginación a `filterProducts()` / `paginateProducts()`, y el asistente de 3 pasos (Información + Foto Cloudinary, Matriz de Variantes Talla/Color, Precios y Margen) al componente presentacional `ProductFormModalComponent`.
  4. El modal valida invariantes (`salePrice > costPrice`, variantes válidas) usando `isProductFormValid()` y emite `ProductSavePayload` al contenedor.

### CU-104: Inversión de Dependencias en Pruebas con Adaptadores In-Memory
- **Actor:** Desarrollador / Pipeline de CI ejecutando `ng test`.
- **Flujo Principal:**
  1. En producción (`app.config.ts`), Angular resuelve `SalesPort -> SalesHttpAdapter` y `ProductPort -> ProductHttpAdapter`.
  2. En pruebas (`pos.facade.spec.ts`), `TestBed` sustituye los puertos por `InMemorySalesPort` e `InMemoryProductPort`, verificando el flujo completo de checkout, cálculo de IGV y actualización de LTV sin depender de URLs HTTP ni del backend Spring Boot.

---

## 3. Diagramas UML

### 3.1 Diagrama de Clases UML — Puertos, Adaptadores y Facades

```mermaid
classDiagram
    class SalesPort {
        <<abstract>>
        +fetchAllByFilter(filters: SalesFilter) Promise~SaleDto[]~
        +create(request: VentaRequest) Promise~VentaResponse~
        +cancel(saleId: string) Promise~void~
    }

    class SalesHttpAdapter {
        -ApiService api
        +fetchAllByFilter(filters: SalesFilter) Promise~SaleDto[]~
        +create(request: VentaRequest) Promise~VentaResponse~
        +cancel(saleId: string) Promise~void~
    }

    class InMemorySalesPort {
        +VentaRequest[] createdRequests
        +fetchAllByFilter() Promise~SaleDto[]~
        +create(request: VentaRequest) Promise~VentaResponse~
        +cancel() Promise~void~
    }

    class ProductPort {
        <<abstract>>
        +fetchAll() Promise~Product[]~
        +create(product: Product) Promise~Product~
        +update(id: string, product: Product) Promise~void~
        +remove(id: string) Promise~void~
    }

    class ProductHttpAdapter {
        -ApiService api
        +fetchAll() Promise~Product[]~
        +create(product: Product) Promise~Product~
        +update(id: string, product: Product) Promise~void~
        +remove(id: string) Promise~void~
    }

    class PosFacade {
        +Signal~CartItem[]~ cart
        +Signal~Client|null~ selectedClient
        +Signal~TaxBreakdown~ totals
        +addItem(product, variant) boolean
        +updateQuantity(productId, variantId, delta) void
        +handleBarcodeScan(code) boolean
        +finalizeCheckout() Promise~void~
    }

    class SalesService {
        -SalesPort salesPort
        +Signal~Sale[]~ sales
        +Signal~Sale[]~ allSales
        +Signal~Sale[]~ matchingSales
        +setSearchQuery(query) void
        +fetchPaginatedSales(page, size, filters) Promise~void~
        +createVenta(request) Promise~VentaResponse~
    }

    class ProductService {
        -ProductPort productPort
        +Signal~Product[]~ products
        +forceSync() Promise~void~
        +addProduct(product) Product|null
        +updateProduct(id, updates) boolean
        +deleteProduct(id) Promise~boolean~
    }

    SalesPort <|-- SalesHttpAdapter : implementa (prod)
    SalesPort <|-- InMemorySalesPort : implementa (test)
    ProductPort <|-- ProductHttpAdapter : implementa (prod)
    SalesService --> SalesPort : depende del puerto
    ProductService --> ProductPort : depende del puerto
    PosFacade --> SalesService : orquesta venta
    PosFacade --> ProductService : lee catalogo
```

---

### 3.2 Diagramas de Secuencia

#### Secuencia 1: Checkout POS con Captura Correcta de LTV
```mermaid
sequenceDiagram
    actor C as Cajero
    participant View as PosPageComponent
    participant Facade as PosFacade
    participant Rules as pos-cart.rules / money.rules
    participant Sales as SalesService
    participant Port as SalesPort (Adapter)
    participant Clients as ClientService

    C->>View: Confirma cobro en Ticket
    View->>Facade: finalizeCheckout()
    Facade->>Rules: calculateCartTotals(cart, taxRate)
    Rules-->>Facade: total=118, subtotal=100, tax=18
    Note over Facade: Captura saleTotal=118 y customerId ANTES de limpiar signals
    Facade->>Sales: createVenta(ventaRequest)
    Sales->>Port: create(ventaRequest)
    Port-->>Sales: VentaResponse (201)
    Sales-->>Facade: VentaResponse
    Facade->>Clients: updateClientLtvLocally(customerId, 118)
    Facade->>Facade: cart.set([]), selectedClient.set(null)
    Facade->>Clients: forceSync()
    Facade-->>View: Checkout completado
```

#### Secuencia 2: Búsqueda Pre-Paginación y Exportación PDF en Sales History
```mermaid
sequenceDiagram
    actor A as Administrador
    participant View as SalesHistoryComponent
    participant Sales as SalesService
    participant Rules as sales.rules
    participant Port as SalesPort
    participant Exporter as SalesReportExporterService

    A->>View: Selecciona periodo "Mes"
    View->>Sales: fetchPaginatedSales(0, 10, getPeriodDateRange('month'))
    Sales->>Port: fetchAllByFilter(filters)
    Port-->>Sales: SaleDto[]
    Sales->>Sales: mapSaleDtoToDomain() -> periodSalesSignal

    A->>View: Escribe "VENTA-0042" en buscador
    View->>Sales: setSearchQuery("VENTA-0042")
    Sales->>Rules: filterSalesByQuery(periodSalesSignal, "VENTA-0042")
    Rules-->>Sales: matchingSales (busca en TODAS las paginas)
    Sales->>Rules: paginateSales(matchingSales, 0, 10)
    Rules-->>View: sales() actualizado

    A->>View: Click en "Exportar PDF"
    View->>Exporter: exportZenPdf(matchingSales(), summary(), periodLabel)
    Exporter->>Exporter: await import('jspdf') + import('jspdf-autotable')
    Exporter-->>A: Descarga ventas-denraf-mes-YYYY-MM-DD.pdf
```

---

## 4. Impacto Medido en Complejidad (God Components Antes vs Después)

| Archivo | Antes (Fase 0) | Después (Fase 1) | Reducción | Responsabilidad extraída |
| :--- | ---: | ---: | ---: | :--- |
| `sales-history.component.ts` | 1,069 LOC | 245 LOC | **-77%** | `sales.rules.ts`, `sales.mapper.ts`, `SalesPort`, `SalesReportExporterService` |
| `sales-history.component.html` | 774 LOC | 500 LOC | **-35%** | `SaleDetailModalComponent`, `SaleCancelModalComponent` |
| `productos-page.component.ts` | 722 LOC | 258 LOC | **-64%** | `product.rules.ts`, `product.mapper.ts`, `ProductPort`, `ProductFormModalComponent` |
| `productos-page.component.html` | 1,339 LOC | 680 LOC | **-49%** | `product-form-modal.component.html` (asistente de 3 pasos) |
| `pos-page.component.ts` | 725 LOC | 353 LOC | **-51%** | `pos-cart.rules.ts`, `PosFacade` |
| `pos-page.component.html` | 864 LOC | 735 LOC | **-15%** | `PosVariantModalComponent`, `PosClientModalComponent` |
| **Total 6 archivos God Component** | **5,493 LOC** | **2,771 LOC** | **-50%** | **2,722 líneas redistribuidas en capas desacopladas** |

Además, se unificó el 100% del transporte HTTP del frontend sobre `ApiService` (agregando soporte `getBlob()` y limpieza de parámetros opcionales), eliminando inyecciones directas de `HttpClient` en `DashboardService`, `ReportService`, `SettingsService`, `InventoryMovementService`, `SalesService` y `ProductService`.

---

## 5. Registro de Decisiones de Arquitectura (ADRs)

### ADR-07: Clases abstractas como Puertos Hexagonales y Tokens DI en Angular
- **Contexto:** En TypeScript las `interface` desaparecen en tiempo de ejecución, lo que suele obligar a crear un `InjectionToken` adicional por cada interfaz de puerto.
- **Decisión:** Definir `SalesPort` y `ProductPort` como `abstract class` en `domain/` y registrarlos en `app.config.ts` mediante `{ provide: SalesPort, useClass: SalesHttpAdapter }`.
- **Beneficio:** Un único artefacto cumple como contrato estático de compilación y token DI en runtime, eliminando boilerplate innecesario.

### ADR-08: Reglas de dominio como funciones puras fuera de Angular DI
- **Contexto:** La lógica fiscal (IGV), el cálculo de márgenes, la validación de stock del carrito y el filtrado/paginación vivían acoplados a signals y componentes.
- **Decisión:** Extraer toda regla determinista a funciones puras (`money.rules.ts`, `date.utils.ts`, `pos-cart.rules.ts`, `sales.rules.ts`, `product.rules.ts`) sin imports de Angular.
- **Beneficio:** Reutilización transversal (POS, Sales, Inventory, Dashboard), cero efectos secundarios y pruebas unitarias instantáneas.

### ADR-09: Patrón Strangler Fig con Fachadas Compatibles
- **Contexto:** Múltiples módulos (`InventoryService`, `NotificationEngineService`, `SearchService`, `POS`) consumen `SalesService` y `ProductService`.
- **Decisión:** Mantener `SalesService` y `ProductService` como fachadas reactivas públicas mientras delegan internamente en `SalesPort`/`ProductPort`, mappers explícitos y reglas puras.
- **Beneficio:** Migración incremental segura sin reescritura big-bang ni regresiones entre features.

### ADR-10: Patrón Container-Presentational con Signal `input()` / `output()`
- **Contexto:** Los modales de POS, Ventas y Productos estaban embebidos en templates de hasta 1,339 líneas con estado mezclado.
- **Decisión:** Extraer `PosVariantModalComponent`, `PosClientModalComponent`, `SaleDetailModalComponent`, `SaleCancelModalComponent` y `ProductFormModalComponent` usando `ChangeDetectionStrategy.OnPush` y las APIs modernas de signals `input()`/`output()`.
- **Beneficio:** Componentes presentacionales enfocados que en la **Fase 2 (M3)** se podrán reestilizar pieza por pieza sin riesgo de alterar lógica de negocio.

### ADR-11: Unificación del Transporte HTTP en `ApiService`
- **Contexto:** La mitad de los servicios consumía `ApiService` y la otra mitad construía URLs con `HttpClient` + `environment.apiUrl`.
- **Decisión:** Extender `ApiService` con `getBlob()` y sanitización de query params opcionales, migrando todos los servicios y adaptadores HTTP sobre él.

---

## 6. Resultados de Verificación (Compilación y Pruebas)

### 6.1 Build de producción (`npm run build`)
- **Estado:** Compilación exitosa (`ng build --configuration production`) con **0 errores**.
- **Bundle inicial:** `618.44 kB` raw (`139.49 kB` transfer estimado), manteniendo `exceljs`, `apexcharts`, `jspdf` y `html2canvas` en chunks diferidos.

### 6.2 Suite de pruebas unitarias (`npx ng test --watch=false` con Vitest)
- **Resultado:** **8 suites aprobadas, 28/28 pruebas en verde**.
- **Desglose por capa:**
  - `src/app/core/domain/money.rules.spec.ts` (4 pruebas): IGV incluido 18%, tasa 0%, entradas inválidas, ganancia y margen.
  - `src/app/core/utils/date.utils.spec.ts` (4 pruebas): formato local sin desfase UTC-5 y rangos `today` / `week` (inicio lunes) / `month` / `all`.
  - `src/app/features/pos/domain/pos-cart.rules.spec.ts` (6 pruebas): alta/edición/borrado con variantes, límites de stock, código de barras, ferias por día, métodos de pago y filtrado.
  - `src/app/features/pos/application/pos.facade.spec.ts` (2 pruebas): integración hexagonal con `InMemorySalesPort` + `InMemoryProductPort`, captura de LTV antes de limpiar carrito y rechazo sin sesión.
  - `src/app/features/sales/domain/sales.rules.spec.ts` (3 pruebas): mapeo `SaleDto -> Sale`, resumen excluyendo anuladas y búsqueda pre-paginación.
  - `src/app/features/inventory/domain/product.rules.spec.ts` (4 pruebas): suma de stock de variantes, invariantes de formulario (`salePrice > costPrice`), extracción de tallas/colores y paginación.
  - `src/app/core/auth/phase0-session.spec.ts` (4 pruebas) + `src/app/app.spec.ts` (1 prueba): regresión de Fase 0 verificada sobre los nuevos Puertos Hexagonales.

---

## 7. Guía de Ingeniería Inversa (Ruta de Estudio Paso a Paso)

1. **Verificar la Regla de Dependencia**
   - Abre `src/app/core/domain/money.rules.ts`, `src/app/features/pos/domain/pos-cart.rules.ts`, `src/app/features/sales/domain/sales.rules.ts` y `src/app/features/inventory/domain/product.rules.ts`.
   - Comprueba que ninguno importa `@angular/*`: todo es TypeScript puro.

2. **Trazar un Puerto y sus dos Adaptadores (Producción vs Test)**
   - Abre `src/app/features/sales/domain/sales.port.ts` (contrato).
   - Compara `src/app/features/sales/infrastructure/sales-http.adapter.ts` (adaptador real HTTP) con `InMemorySalesPort` dentro de `src/app/features/pos/application/pos.facade.spec.ts` (adaptador en memoria).
   - Observa en `src/app/app.config.ts` cómo se inyecta la implementación de producción en solo dos líneas.

3. **Estudiar el bug de orden de estado corregido en `PosFacade`**
   - Revisa `finalizeCheckout()` en `src/app/features/pos/application/pos.facade.ts` y su prueba en `src/app/features/pos/application/pos.facade.spec.ts`.
   - Observa por qué capturar `saleTotal` y `customerId` antes de `cart.set([])` evita perder el LTV del cliente.

4. **Comparar Container vs Presentational**
   - Compara `src/app/features/inventory/productos-page/productos-page.component.ts` (Container: listado, paginación y coordinación con `ProductService`) frente a `src/app/features/inventory/ui/product-form-modal/product-form-modal.component.ts` (Wizard encapsulado con `input()`/`output()`).
   - Haz lo mismo con `SalesHistoryComponent` vs `SaleDetailModalComponent` / `SaleCancelModalComponent`.

5. **Ejecutar la suite de pruebas y experimentar**
   ```bash
   npx ng test --watch=false
   ```
   - Modifica temporalmente una regla en `money.rules.ts` (por ejemplo, cambia `1 + safeRate` por `1 - safeRate`) o en `pos-cart.rules.ts` y observa cómo la suite falla en segundos detectando la regresión antes de tocar la UI.
