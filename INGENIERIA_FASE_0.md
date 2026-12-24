# Documentación de Ingeniería — Fase 0: Estabilización y Limpieza (`denraf-frontend`)

Este documento describe con rigor de ingeniería los cambios aplicados durante la **Fase 0** sobre `denraf-frontend` (Angular 21 + Tailwind CSS v4 + PWA + API REST Spring Boot). Incluye casos de uso, diagramas UML, flujos antes/después, registros de decisiones arquitectónicas (ADR) y una guía práctica para estudiar la implementación mediante ingeniería inversa.

---

## 1. Propósito y Frontera de la Fase 0

La Fase 0 elimina defectos críticos (P0) de estado, autenticación, reglas fiscales, caché offline y código muerto **sin reestructurar todavía las carpetas de features** (reservado para la Fase 1 — arquitectura Hexagonal/Clean) ni cambiar el sistema visual (reservado para la Fase 2 — migración a Material 3).

### Resumen de problemas raíz resueltos
1. **Cascada HTTP sin autenticación al arrancar** (`App` instanciaba `SalesService` y toda su cadena de dependencias desde `/login`).
2. **Desincronización de sesión** (`authInterceptor` borraba solo el token sin limpiar `currentUser` ni `denraf_backend_user`, y `ApiService` duplicaba el header `Authorization`).
3. **Corrupción silenciosa de analíticas e invalidación rota** (`InventoryService` leía la página de 10 ventas en lugar del conjunto completo, y `SalesService.forceSync()` no invalidaba `fullFilteredSales`).
4. **Reglas de negocio inconsistentes** (IGV hardcodeado a `1.18`, UUID de vendedor hardcodeado como fallback en POS, desfase UTC en fechas del Dashboard).
5. **Mutación directa de Signals** (`[(ngModel)]="form().campo"` en Usuarios y Ajustes).
6. **RBAC inconsistente en navegación móvil y Command Palette** (rutas de `ADMIN` expuestas a `VENDEDOR` y ruta rota `/inventory`).
7. **Caché PWA peligroso para un POS** (`/api/products/**` cacheado 24h con estrategia `performance` cache-first) y assets/manifest desincronizados.
8. **Dependencias vulnerables o obsoletas** (`xlsx@0.18.5`, `@angular/animations` deprecado, `@spartan-ng/*`, `idb`, `tw-animate-css`, `tailwind.config.js` ignorado por Tailwind v4).

---

## 2. Actores y Casos de Uso

### 2.1 Diagrama de Casos de Uso y Fronteras RBAC

```mermaid
flowchart LR
    Anon["Actor: Usuario No Autenticado"]
    Vendor["Actor: Vendedor (VENDEDOR)"]
    Admin["Actor: Administrador (ADMIN)"]
    Backend["Sistema Externo: Spring Boot API"]
    SW["Sistema: Angular Service Worker (PWA)"]

    subgraph Frontera["Frontera del Sistema: denraf-frontend"]
        UC1["CU-01: Iniciar y Validar Sesion JWT"]
        UC2["CU-02: Sincronizar Datos por Ciclo de Sesion"]
        UC3["CU-03: Registrar Venta POS con IGV Dinamico"]
        UC4["CU-04: Navegar segun Rol (Sidebar, Mobile, Cmd+K)"]
        UC5["CU-05: Exportar Reportes con Carga Diferida"]
        UC6["CU-06: Administrar Usuarios y Ajustes (Signals Inmutables)"]
    end

    Anon --> UC1
    Vendor --> UC1
    Vendor --> UC2
    Vendor --> UC3
    Vendor --> UC4
    Admin --> UC1
    Admin --> UC2
    Admin --> UC3
    Admin --> UC4
    Admin --> UC5
    Admin --> UC6

    UC1 --> Backend
    UC2 --> Backend
    UC3 --> Backend
    UC6 --> Backend
    UC2 -.-> SW
    UC3 -.-> SW
```

---

### 2.2 Especificación de Casos de Uso

#### CU-01: Iniciar, Validar y Recuperar Sesión JWT
- **Actores:** Usuario No Autenticado, Vendedor, Administrador.
- **Precondiciones:** La aplicación carga en el navegador con `localStorage` vacío, con sesión vigente o con datos corruptos/expirados.
- **Flujo Principal:**
  1. Al inicializar `BackendAuthService`, `loadValidSessionFromStorage()` lee `denraf_token` y `denraf_backend_user`.
  2. Si el token tiene formato JWT (3 segmentos), se decodifica el payload Base64URL y se compara `exp * 1000` contra `Date.now()`.
  3. Si es válido y el JSON contiene `id` y `rol`, se hidrata `currentUser`.
  4. En el login manual (`POST /api/auth/login`), `authInterceptor` detecta `isLoginUrl` y **no** adjunta cabecera `Authorization`.
  5. Al recibir `AuthResponse`, `BackendAuthService.login()` persiste token + usuario y actualiza `currentUser.set(response)`.
- **Flujos Alternativos / Excepción:**
  - **FA-1 (JSON corrupto en `localStorage`):** El bloque `try/catch` captura el error, elimina ambas claves de `localStorage` y retorna `null` sin romper el arranque.
  - **FA-2 (JWT expirado):** `isTokenExpired()` retorna `true`, se invoca `clearSession()` y `authGuard` redirige a `/login`.
  - **FA-3 (Backend responde 401 o 403 en ruta protegida):** `authInterceptor` invoca `authService.clearSession()` (limpia storage + signal `currentUser`) y redirige a `/login` una sola vez.
- **Postcondiciones:** Estado en memoria (`currentUser`) y persistencia (`localStorage`) siempre permanecen sincronizados.
- **Trazabilidad:** `src/app/core/services/backend-auth.service.ts`, `src/app/core/interceptors/auth.interceptor.ts`, `src/app/core/services/api.service.ts`.

#### CU-02: Sincronización Reactiva de Datos por Ciclo de Vida de Sesión
- **Actores:** Vendedor, Administrador.
- **Precondiciones:** Servicios de datos singleton (`ProductService`, `SalesService`, `ClientService`, `GamificationService`, `SettingsService`) registrados en raíz.
- **Flujo Principal:**
  1. En `/login`, `App` ya no inyecta `SalesService`, y los servicios observan `authService.currentUser()` dentro de un `effect()` con `untracked()`.
  2. Mientras `currentUser()` sea `null`, no se emite ninguna petición HTTP y las colecciones permanecen vacías.
  3. Cuando `currentUser()` cambia a una sesión autenticada, cada servicio dispara su carga inicial una vez.
  4. Al ejecutar `logout()` o recibir `401/403`, `currentUser()` pasa a `null` y todos los servicios limpian inmediatamente sus signals y cachés internas (`productsSignal`, `salesSignal`, `allLoadedSalesSignal`, `fullFilteredSales`, `clientsSignal`, `config`, etc.).
- **Postcondiciones:** Cero llamadas HTTP sin sesión en `/login` y cero fuga de datos en memoria al cambiar de cuenta.
- **Trazabilidad:** `src/app/app.ts`, `product.service.ts`, `sales.service.ts`, `client.service.ts`, `gamification.service.ts`, `settings.service.ts`.

#### CU-03: Registro de Venta en POS con IGV Dinámico y Trazabilidad Real
- **Actores:** Vendedor, Administrador.
- **Precondiciones:** Sesión activa con `currentUser().id` válido y carrito con al menos un producto con stock disponible.
- **Flujo Principal:**
  1. `PosPageComponent` calcula `total` (precio final con impuesto incluido), `subtotal = total / (1 + settingsService.taxRate)` y `tax = total - subtotal`.
  2. Al confirmar la venta (`completeSale()`), verifica que exista `loggedUser?.id` (sin UUID fallback hardcodeado).
  3. Envía `VentaRequest` a `SalesService.createVenta()`.
  4. Tras confirmar en backend, `SalesService` sincroniza productos (`productService.forceSync()`) e invalida su caché local (`fullFilteredSales = null`) antes de recargar ventas (`forceSync()`).
  5. `SalesService` actualiza tanto `sales` (página actual) como `allSales` (dataset completo), manteniendo consistentes `InventoryService` y `NotificationEngineService`.
- **Flujo Alternativo:** Si `loggedUser?.id` no existe, se muestra un error vía `ToastService` y se aborta la operación sin limpiar el carrito.
- **Trazabilidad:** `src/app/features/pos/pos-page/pos-page.component.ts`, `src/app/core/services/sales.service.ts`, `src/app/core/services/inventory.service.ts`.

#### CU-04: Navegación y Control de Acceso (RBAC) Consistente
- **Actores:** Vendedor, Administrador.
- **Precondiciones:** Usuario autenticado dentro de `MainLayoutComponent`.
- **Flujo Principal:**
  1. `visibleSections()` filtra secciones, ítems principales y subítems (`children`) de Inventario según `isAdmin()`.
  2. `visibleBottomTabs()` muestra en móvil `Home / POS / Inventario / Reportes` para `ADMIN`, y únicamente `POS / Inventario / Clientes` para `VENDEDOR`.
  3. `moreSheetItems()` solo expone módulos administrativos a usuarios `ADMIN`.
  4. El atajo global `Cmd+K / Ctrl+K` solo abre `SearchService` si `authService.isAuthenticated()` es verdadero, filtrando comandos administrativos por rol y navegando a `/inventario/productos`.
- **Trazabilidad:** `src/app/layout/main-layout.component.ts`, `src/app/layout/main-layout.component.html`, `src/app/core/services/search.service.ts`, `src/app/app.ts`.

#### CU-05: Exportación Diferida y Caché PWA Seguro
- **Actores:** Administrador.
- **Precondiciones:** El usuario solicita exportar una tabla a Excel/PDF o navega con Service Worker habilitado en producción.
- **Flujo Principal:**
  1. `UiExportMenuComponent` inyecta el singleton `ExportService` vía `inject(ExportService)`.
  2. `ExportService.exportToExcel()` carga `exceljs` bajo demanda con `await import('exceljs')` (reemplazando `xlsx`) y libera la URL temporal con `URL.revokeObjectURL()`.
  3. `ExportService.exportToPDF()` carga `jspdf` y `jspdf-autotable` bajo demanda con `Promise.all([import(...), import(...)])`.
  4. En producción, `ngsw-config.json` usa estrategia `freshness` (network-first con timeout de 3s) para `/api/productos/**`, `/api/ventas/**` y `/api/settings/**`, evitando stock congelado por 24 horas.
- **Trazabilidad:** `src/app/core/services/export.service.ts`, `src/app/shared/ui/ui-export-menu/ui-export-menu.component.ts`, `ngsw-config.json`.

---

## 3. Diagramas UML y Arquitectura

### 3.1 Arquitectura de Dependencias (Antes vs Después)

#### Antes (Acoplamiento en arranque + doble inyección de token)
```mermaid
flowchart TD
    AppOld["App (app-root)"] --> SalesOld["SalesService (HTTP en constructor)"]
    AppOld --> SearchOld["SearchService"]
    SearchOld --> SalesOld
    SalesOld --> ProdOld["ProductService (HTTP en constructor)"]
    SalesOld --> ClientOld["ClientService (HTTP en constructor)"]
    SalesOld --> GamifOld["GamificationService (4 HTTP en constructor)"]
    ProdOld --> ApiOld["ApiService (lee localStorage y pone Bearer)"]
    ApiOld --> InterOld["authInterceptor (tambien lee localStorage y bloquea /api/auth/*)"]
    InvOld["InventoryService"] -->|"lee pagina de 10 items"| SalesOld
```

#### Después (Bootstrap limpio + sesión reactiva + fuente única de auth)
```mermaid
flowchart TD
    AppNew["App (app-root)"] --> Auth["BackendAuthService (signal currentUser + JWT exp)"]
    AppNew --> SearchNew["SearchService (RBAC + /inventario/productos)"]
    Auth -.->|"effect() reactivo"| ProdNew["ProductService"]
    Auth -.->|"effect() reactivo"| SalesNew["SalesService"]
    Auth -.->|"effect() reactivo"| ClientNew["ClientService"]
    Auth -.->|"effect() reactivo"| GamifNew["GamificationService"]
    Auth -.->|"effect() reactivo"| SettingsNew["SettingsService"]
    ProdNew --> ApiNew["ApiService (solo Content-Type)"]
    ApiNew --> InterNew["authInterceptor (unica fuente de Bearer + clearSession)"]
    SalesNew --> InterNew
    SettingsNew --> InterNew
    InvNew["InventoryService"] -->|"lee allSales() completo"| SalesNew
    POS["PosPageComponent"] -->|"taxRate dinamico"| SettingsNew
```

---

### 3.2 Diagrama de Clases UML (Núcleo Estabilizado)

```mermaid
classDiagram
    class BackendAuthService {
        +Signal~AuthResponse|null~ currentUser
        +login(credentials: LoginRequest) Observable~AuthResponse~
        +logout() void
        +clearSession() void
        +getToken() string|null
        +isAuthenticated() boolean
        +isAdmin() boolean
        -loadValidSessionFromStorage() AuthResponse|null
        -isTokenExpired(token: string) boolean
    }

    class ApiService {
        -HttpClient http
        -string baseUrl
        +get~T~(endpoint, params) Observable~T~
        +post~T~(endpoint, body) Observable~T~
        +put~T~(endpoint, body) Observable~T~
        +delete~T~(endpoint) Observable~T~
        -getHeaders() HttpHeaders
    }

    class SettingsService {
        +Signal~BusinessConfig|null~ config
        +taxRate: number
        +currencySymbol: string
        +loadConfig() Observable~BusinessConfig|null~
        +updateConfig(cfg: BusinessConfig) Observable~BusinessConfig~
    }

    class SalesService {
        -Signal~Sale[]~ salesSignal
        -Signal~Sale[]~ allLoadedSalesSignal
        +ReadonlySignal~Sale[]~ sales
        +ReadonlySignal~Sale[]~ allSales
        +fetchPaginatedSales(page, size, filters) Promise~void~
        +forceSync() Promise~void~
        +createVenta(req: VentaRequest) Promise~VentaResponse~
        -resetState() void
        -mapRawSale(raw: any) Sale
    }

    class ProductService {
        -Signal~Product[]~ productsSignal
        +ReadonlySignal~Product[]~ products
        +forceSync() Promise~void~
        -loadProducts() void
        -mapProductsResponse(res: any) Product[]
    }

    class InventoryService {
        +Signal~ProductAnalysis[]~ productAnalytics
        +Signal~StockAlert[]~ stockAlerts
        +Signal~InventoryMetrics~ metrics
    }

    BackendAuthService --> ApiService : usa
    SettingsService --> BackendAuthService : observa currentUser
    ProductService --> BackendAuthService : observa currentUser
    ProductService --> ApiService : usa
    SalesService --> BackendAuthService : observa currentUser
    SalesService --> SettingsService : lee taxRate
    SalesService --> ProductService : sincroniza stock
    InventoryService --> ProductService : lee products()
    InventoryService --> SalesService : lee allSales()
```

---

### 3.3 Diagramas de Secuencia

#### Secuencia A: Arranque, Login, Carga Reactiva y Expiración 401
```mermaid
sequenceDiagram
    actor U as Usuario
    participant App as App / Router
    participant Auth as BackendAuthService
    participant Inter as authInterceptor
    participant Svc as Servicios de Datos
    participant API as Spring Boot API

    Note over App,Svc: 1. Arranque en /login (sin token)
    App->>Auth: loadValidSessionFromStorage()
    Auth-->>App: currentUser = null
    Svc->>Auth: effect() lee currentUser() == null
    Note over Svc: 0 peticiones HTTP emitidas

    Note over U,API: 2. Inicio de sesion
    U->>App: Ingresa email y password
    App->>Auth: login(credentials)
    Auth->>Inter: POST /api/auth/login
    Inter->>API: POST /api/auth/login (sin Bearer)
    API-->>Inter: 200 OK (AuthResponse + JWT)
    Inter-->>Auth: AuthResponse
    Auth->>Auth: guarda localStorage + currentUser.set(user)

    Note over Auth,API: 3. Carga reactiva automatica
    Auth-->>Svc: signal currentUser cambia a no-nulo
    Svc->>Inter: GET /api/productos, /api/ventas, /api/clientes, /api/settings
    Inter->>API: Requests con Authorization: Bearer JWT
    API-->>Svc: 200 OK (datos de la sesion)

    Note over Svc,API: 4. Token expirado o revocado (401/403)
    Svc->>Inter: GET /api/auth/users
    Inter->>API: Request con token expirado
    API-->>Inter: 401 Unauthorized
    Inter->>Auth: clearSession()
    Auth->>Auth: borra localStorage + currentUser.set(null)
    Auth-->>Svc: effect() ejecuta resetState() en memoria
    Inter->>App: router.navigate(['/login'])
```

#### Secuencia B: Venta en POS, Recálculo de IGV e Invalidación de Caché
```mermaid
sequenceDiagram
    actor C as Cajero
    participant POS as PosPageComponent
    participant Set as SettingsService
    participant Auth as BackendAuthService
    participant Sales as SalesService
    participant Prod as ProductService
    participant Inv as InventoryService
    participant API as Spring Boot API

    C->>POS: Agrega productos y confirma cobro
    POS->>Set: lee taxRate (ej. 0.18)
    POS->>POS: subtotal = total / (1 + taxRate), tax = total - subtotal
    POS->>Auth: valida currentUser().id
    POS->>Sales: createVenta(ventaRequest)
    Sales->>API: POST /api/ventas
    API-->>Sales: 201 Created (VentaResponse)
    Sales->>Prod: forceSync() -> GET /api/productos?size=1000
    Sales->>Sales: fullFilteredSales = null (invalida cache)
    Sales->>API: GET /api/ventas?page=0&size=10000
    API-->>Sales: lista actualizada
    Sales->>Sales: actualiza sales() y allSales()
    Sales-->>Inv: computed productAnalytics se recalcula con allSales()
```

---

### 3.4 Diagrama de Estados: Ciclo de Vida de Sesión

```mermaid
stateDiagram-v2
    [*] --> EvaluandoStorage : Bootstrap de la app
    EvaluandoStorage --> SinSesion : Sin token / JSON corrupto / JWT expirado
    EvaluandoStorage --> SesionActiva : Token vigente + usuario valido

    SinSesion --> Autenticando : Usuario envia /login
    Autenticando --> SinSesion : Credenciales invalidas (error en vista)
    Autenticando --> SesionActiva : 200 OK (guarda storage + signal)

    SesionActiva --> SincronizandoDatos : effect() detecta currentUser != null
    SincronizandoDatos --> SesionActiva : Datos cargados en signals

    SesionActiva --> LimpiandoSesion : logout() manual O 401/403 en interceptor O JWT expira
    LimpiandoSesion --> SinSesion : clearSession() + resetState() + redirect /login
```

---

## 4. Registro de Decisiones de Arquitectura (ADRs)

### ADR-01: Fuente única para `Authorization` y exclusión exacta de `/auth/login`
- **Contexto:** `ApiService` agregaba `Authorization: Bearer` manualmente mientras `authInterceptor` excluía cualquier URL que contuviera `/api/auth/`. Al gestionar usuarios (`/api/auth/users`, `/api/auth/register`), la autenticación funcionaba solo por el acoplamiento accidental en `ApiService`.
- **Decisión:** `authInterceptor` es la única capa autorizada para adjuntar `Authorization` y excluye únicamente `req.url.endsWith('/auth/login')`. `ApiService` solo define `Content-Type: application/json`.
- **Consecuencia:** Tanto servicios que usan `ApiService` como servicios que usan `HttpClient` directo obedecen la misma política de seguridad y manejo de `401/403`.

### ADR-02: Ciclo de vida de servicios dirigido por `effect()` + `untracked()`
- **Contexto:** Cinco servicios disparaban peticiones HTTP en su `constructor()` usando un flag `initialized = true`, provocando llamadas 401 en `/login` y fugas de memoria al cambiar de usuario.
- **Decisión:** Reemplazar el flag booleano por `effect(() => { const user = this.authService.currentUser(); untracked(() => ...); })`.
- **Por qué `untracked()`:** Sin `untracked()`, cualquier lectura de otro signal dentro de `loadProducts()` o `fetchPaginatedSales()` (como `currentFilters()` o `settingsService.config()`) quedaría registrada como dependencia del `effect()`, causando bucles de recarga infinitos. Con `untracked()`, el `effect()` depende **exclusivamente** del ciclo de vida de `currentUser()`.

### ADR-03: Separación `sales` (vista paginada) vs `allSales` (analítica) e invalidación en `forceSync()`
- **Contexto:** `InventoryService` y `NotificationEngineService` dependían de `salesService.sales()`, que mutaba a 10 ítems al paginar el historial. Además, `forceSync()` no limpiaba `fullFilteredSales`, impidiendo recargas reales tras crear o anular ventas.
- **Decisión:** Mantener `sales` para la tabla paginada y exponer `allSales` desde `allLoadedSalesSignal` para analítica/búsqueda, e invalidar `fullFilteredSales = null` en `forceSync()`.
- **Deuda controlada (`ponytail`):** Se documenta explícitamente que la paginación server-side real con agregados filtrados pertenece a la Fase 1.

### ADR-04: Inmutabilidad de Signals en formularios
- **Contexto:** `users-page.component.html` y `settings-page.component.html` usaban `[(ngModel)]="form().campo"`, mutando propiedades dentro del objeto contenido por el signal sin invocar `.set()` ni `.update()`.
- **Decisión:** Introducir helpers `updateFormField` / `updateField` / `updateNumberField` usando `.update(prev => ({ ...prev, [field]: value }))` y enlazar con `[ngModel]` + `(ngModelChange)`.
- **Consecuencia:** Se garantiza notificación reactiva consistente con `ChangeDetectionStrategy.OnPush` y tipos numéricos estrictos en campos `type="number"`.

### ADR-05: Eliminación de `xlsx` (CVE) y `@angular/animations` (deprecado)
- **Contexto:** `xlsx@0.18.5` tiene vulnerabilidades conocidas y estaba importado de forma estática junto con `exceljs`. `@angular/animations` (`provideAnimations()`) está deprecado en Angular 21 y se cargaba únicamente por un fade-slide en `UiToastComponent`.
- **Decisión:** Migrar `ExportService.exportToExcel()` a `await import('exceljs')` y `exportToPDF()` a `import('jspdf')`, reemplazar el trigger de `UiToastComponent` por CSS `@keyframes` nativo con soporte dark mode, y desinstalar los paquetes innecesarios.

### ADR-06: Normalización de Tailwind CSS v4, tipografías y PWA
- **Contexto:** `tailwind.config.js` (v3) era ignorado por Tailwind v4, rompiendo `animate-scale-in` y `animate-slideUp`. Además, `styles.css` bloqueaba el renderizado con `@import url(...)` de fuentes, `index.html` apuntaba a rutas de iconos inexistentes (`assets/icons/...`), `public/manifest.webmanifest` conservaba el nombre `sistema-master`, y `ngsw-config.json` cacheaba productos 24h con estrategia `performance`.
- **Decisión:** Mover animaciones a `@theme` + `@keyframes` en `src/styles.css`, cargar fuentes mediante `<link>` en `src/index.html`, mover `icon.svg` a `public/icons/icon.svg`, consolidar `public/manifest.webmanifest` y cambiar el catálogo en `ngsw-config.json` a estrategia `freshness`.

### Nota Operativa Pendiente (Infraestructura VPS — fuera del alcance del código frontend)
- [vercel.json](./vercel.json) redirige `/api/:path*` hacia `http://161.35.96.206:8080/api/:path*` sin TLS. No se modificó en esta fase porque cambiar el esquema a `https://` sin configurar previamente un certificado TLS en el VPS rompería producción.
- **Remediación recomendada en VPS:** asignar un subdominio (ej. `api.denraf.com`), instalar Nginx o Caddy como reverse proxy con certificado Let's Encrypt apuntando a `localhost:8080`, y actualizar `vercel.json` a `https://api.denraf.com/api/:path*`.

---

## 5. Resultados de Verificación (Compilación y Pruebas)

### 5.1 Impacto en el código fuente
- **Archivos modificados/eliminados:** 75 archivos en código fuente y configuración (`+667` inserciones / `-3,877` eliminaciones, excluyendo `package-lock.json` y este documento), logrando una reducción neta superior a **3,200 líneas de código muerto y configuración redundante**.
- **Dependencias removidas de `package.json`:** `xlsx` (con CVEs), `@angular/animations` (deprecado), `@spartan-ng/brain`, `@spartan-ng/cli`, `idb`, `tw-animate-css`. `@supabase/supabase-js` fue movido a `devDependencies` exclusivamente para los scripts históricos de `scripts/`.

### 5.2 Build de producción (`npm run build`)
- **Estado:** Compilación exitosa (`ng build --configuration production`).
- **Bundle inicial total:** `616.84 kB` raw (`138.38 kB` transfer estimado).
- **Splitting diferido verificado:** `exceljs-min` (`946.35 kB`), `apexcharts-esm` (`577.87 kB`), `jspdf-es-min` (`410.16 kB`) y `html2canvas` (`203.21 kB`) se empaquetan exclusivamente como chunks lazy y no penalizan la carga inicial.
- **Warnings de aplicación resueltos:** eliminado import sin usar `UiButtonComponent` en `ProductosPageComponent` y corregido selector escapado `.bg-stone-900\\/40` en `UiTicketComponent`. *(Los únicos warnings restantes en build provienen de `canvg`, subdependencia transitiva interna de `jspdf`.)*

### 5.3 Pruebas unitarias (`npx ng test --watch=false` con Vitest)
- **Resultado:** `2` suites aprobadas, `5/5` pruebas en verde.
- **Cobertura verificada:**
  1. `src/app/app.spec.ts`: `App` arranca con **0 peticiones HTTP** cuando no existe sesión activa.
  2. `src/app/core/auth/phase0-session.spec.ts`:
     - Recuperación limpia ante JSON corrupto en `localStorage`.
     - Rechazo automático y limpieza de sesión ante JWT expirado (`exp`).
     - Exclusión de `Authorization` en `/auth/login`, inyección correcta en `/auth/users`, y limpieza completa (`clearSession()` + redirección `/login`) ante `401`.
     - Carga reactiva de `ProductService` al iniciar sesión y limpieza inmediata en memoria al ejecutar `logout()`.

---

## 6. Guía de Ingeniería Inversa (Ruta de Estudio Paso a Paso)

Para estudiar y reconstruir mentalmente cada decisión de la Fase 0, sigue este recorrido en orden:

1. **Inspeccionar el historial de cambios completo**
   ```bash
   git status
   git diff --stat
   ```
   Observa la proporción entre código eliminado (archivos muertos, huérfanos, dependencias sobrantes) y código modificado.

2. **Trazar la frontera de seguridad (Auth + Interceptor)**
   - Lee `src/app/core/services/backend-auth.service.ts` -> ubica `loadValidSessionFromStorage()`, `isTokenExpired()` y `clearSession()`.
   - Lee `src/app/core/interceptors/auth.interceptor.ts` -> comprueba por qué se usa `endsWith('/auth/login')` en vez de `includes('/api/auth/')`.
   - Verifica en `src/app/core/services/api.service.ts` que ya no existe lectura de `localStorage`.
   - **Prueba práctica en navegador:** abre `/login` con DevTools > Network abierto; confirma que hay **0 llamadas** a `/api/productos`, `/api/ventas` o `/api/clientes`.

3. **Trazar la reactividad por sesión con Signals (`effect` + `untracked`)**
   - Compara el constructor de `ProductService`, `SalesService`, `ClientService`, `GamificationService` y `SettingsService`.
   - Pregunta clave de estudio: *¿Qué ocurriría si quitamos `untracked()` en `SalesService` cuando `fetchPaginatedSales()` lee `this.currentFilters()`?*
   - **Prueba práctica:** revisa `src/app/core/auth/phase0-session.spec.ts` para ver cómo `TestBed.flushEffects()` dispara automáticamente la carga al hacer `currentUser.set(...)` y limpia el estado al ejecutar `logout()`.

4. **Verificar el aislamiento entre paginación de UI y analítica**
   - Lee `src/app/core/services/sales.service.ts` (`salesSignal` vs `allLoadedSalesSignal` y `forceSync()`).
   - Sigue el flujo hacia `src/app/core/services/inventory.service.ts` (`productAnalytics`) y `src/app/core/services/notification-engine.service.ts`.

5. **Contrastar mutación vs inmutabilidad en Signals**
   - Revisa `git diff src/app/features/users/` y `git diff src/app/features/settings/`.
   - Observa cómo `updateField` y `updateNumberField` producen nuevas referencias de objeto compatibles con `OnPush` y garantizan tipos numéricos.

6. **Auditar rendimiento de red, CSS v4 y PWA**
   - Revisa `src/index.html`, `src/styles.css`, `public/manifest.webmanifest` y `ngsw-config.json`.
   - En DevTools > Application > Manifest y Service Workers (en build de producción), comprueba que los iconos resuelven sin `404`, que el manifest muestra `DenRaf` y que el catálogo usa `freshness`.
