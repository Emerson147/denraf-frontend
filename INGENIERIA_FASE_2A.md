# Documentación de Ingeniería — Fase 2A: Cimientos Material 3 Expressive (`denraf-frontend`)

> Documento técnico de referencia y estudio mediante ingeniería inversa para la **Fase 2A (Adopción del Sistema de Diseño Material 3 Expressive)** sobre Angular 21 + Tailwind CSS v4.
>
> **Estado de referencia:** Construido sobre el commit de Fase 1 (`4e581d3`). Todas las cifras de compilación y pruebas corresponden a la verificación ejecutada al cierre de Fase 2A.

---

## 1. Propósito, Alcance y Estrategia de Adopción

El objetivo de la **Fase 2A** es introducir el sistema de diseño **Material 3 Expressive** (derivado del kit portable `m3-expressive-ui`) en `denraf-frontend` sin romper ninguna de las 12 vistas operativas existentes, aplicando el patrón **Strangler Fig** a nivel de capa de estilos y componentes de presentación.

### Arquitectura de Coexistencia en 3 Capas

```mermaid
flowchart TB
  subgraph L1["Nivel 1 — Semilla Cromática Dinámica (Runtime DOM)"]
    SEED["--seed-hue: 275 / --seed-chroma: 0.16"]
    ATTRS["data-theme, data-contrast, data-motion-scheme"]
    LEGACY_CLS[".dark en html y body (puente legacy)"]
  end

  subgraph L2["Nivel 2 — Pipeline de Tokens OKLCH (src/styles/)"]
    REF["Reference Tokens (_token.css: hue, chroma, typography)"]
    SYS["System Tokens (_token.css, _shape.css, _motion.css, _elevation.css)"]
    TW["Tailwind v4 @theme (_theme.css + src/styles.css)"]
  end

  subgraph L3["Nivel 3 — Consumidores de Interfaz"]
    M3["12 Componentes M3 Puros (src/app/shared/components/)"]
    MIG["Vistas Migradas 2A: MainLayout, LoginPage, Settings Appearance"]
    OLD["Vistas Legacy (Pendientes 2B/2C: POS, Sales, Inventory, Dashboard...)"]
  end

  SEED --> REF
  ATTRS --> SYS
  REF --> SYS
  SYS --> TW
  TW --> M3
  M3 --> MIG
  TW --> OLD
  LEGACY_CLS --> OLD
```

### Alcance Exacto de Fase 2A

| Categoría | Artefactos Incorporados o Migrados | Ruta en Repositorio |
|---|---|---|
| **Pipeline CSS M3 Expressive** | 18 hojas modulares OKLCH + punto de entrada `m3-expressive.css` | `src/styles/` |
| **Librería de 12 Componentes M3** | `button`, `card`, `checkbox`, `chip`, `dialog`, `progress`, `radio`, `slider`, `snackbar`, `switch`, `tabs`, `text-field` (+ 15 specs unitarios) | `src/app/shared/components/` |
| **Servicios Core M3** | `AdaptiveLayoutService` (5 breakpoints oficiales M3), `StageOverlayService` (portal externo + spatial blur + Container Transform) y `RouteTransitionCoordinator` (`withViewTransitions`) | `src/app/core/layout/`, `src/app/core/dialog/`, `src/app/core/routing/` |
| **Utilidades Top-Layer** | `closeTopLayerDialog`, `dismissPopover`, detección `allow-discrete` / `overlay` para `<dialog>` nativo y `[popover]` | `src/app/shared/utils/top-layer.utils.ts` |
| **Puente de Estilos, Fuentes y View Transitions** | `Plus Jakarta Sans`, `Geist Mono`, `Material Symbols Rounded` (+ `Outlined`); `@custom-variant dark`, aliases `@theme`, coreografía completa de `#route-stage`, Container Transform (`500ms`/`250ms`), Shared Element Transitions y `.stage-recessed` | `src/index.html`, `src/styles.css`, `src/app/app.config.ts` |
| **Motor de Temas Reactivo** | `ThemeService` extendido con 6 presets OKLCH (default Google Iris), `contrastLevel`, `motionScheme`, transición circular `ViewTransition` + fallback WAAPI | `src/app/core/theme/theme.service.ts` |
| **Shell Adaptativo Google Workspace M3** | `#app-stage` en `bg-surface-low` con sidebar libre sin caja/borde ("en el aire", patrón Gmail/Gemini) + auto-rail responsive en tablet (`< 1024px`) vía `AdaptiveLayoutService` + barra inferior móvil como hijo flex `shrink-0` (evita que `#route-stage` en top-layer tape la barra durante View Transitions) + única hoja de contenido `#route-stage` (`bg-surface rounded-m3-xl`), 3 grupos limpios (`Operación`, `Gestión`, `Administración`), **píldora activa deslizante GPU en DOM puro (`.m3-nav-glider` en `z-0` detrás del texto en `z-10`, cero oclusión)**, colapso/expansión fluida sin parpadeo global, sello `SoftBurst DR`, **Command Palette M3 híbrido (`search-transform` por Container Transform al hacer clic en sidebar/lupa móvil y resorte instantáneo `190ms` en `Ctrl+K`, OKLCH claro/oscuro, `S/` y 11 módulos indexados)**, acordeón `grid-rows`, íconos activos `FILL: 1`, **Container Transform anclado en el lugar (`profile-card-transform`, superficie única traslúcida `254px` con blur sutil, ítems de 1 línea y header único que muta arrastrando `profile-avatar`/`profile-name`/`profile-role` y `profile-subview-icon`/`title`)** y banner PWA migrado a M3 | `src/app/layout/main-layout.component.*`, `src/app/core/services/search.service.ts`, `src/app/shared/ui/ui-command-palette/`, `src/app/shared/ui/ui-notification-center/`, `src/app/shared/ui/pwa-install-prompt/` |
| **Autenticación Migrada (Google Workspace + Boutique Atelier)** | Tarjeta horizontal arquitectónica (`max-w-[940px]`, `32px`) sobre lienzo OKLCH Aurora + retícula arquitectónica desvanecida + grano editorial fino, dock unificado de paletas y tema líquido bidireccional, sello `DR` con morph de 4 polígonos (`SoftBurst/Cookie9/Sunny/Cookie4`) → `<m3-loading-indicator>`, ventana lookbook local `/images/denraf-atelier.webp` (`61 kB`) con morph `28px ↔ 14px`, y Container Transform real (`dialog-transform`) + blur espacial `.stage-recessed` hacia `<m3-dialog variant="expressive" [aurora]="true">` | `src/app/features/auth/login-page/`, `public/images/denraf-atelier.webp` |
| **Estudio de Apariencia (Settings)** | Tab `Apariencia` reconstruido con superficie tonal limpia sin aurora (enfoque ejecutivo), `<m3-loading-indicator>` (morph de 7 polígonos a 60fps), `m3-card` interactivo con morph de forma, `<m3-button-group variant="connected">` con resortes de expansión/compresión vecina y prueba viva de háptica visual | `src/app/features/settings/settings-page.component.*` |

---

## 2. Casos de Uso Implementados

### CU-201: Cambio Dinámico de Semilla OKLCH, Contraste y Movimiento
- **Actor:** Administrador o vendedor en cualquier vista (`MainLayout`) o en `Ajustes > Apariencia`.
- **Precondición:** `ThemeService` inicializado en `root` con lectura previa desde `StorageService`.
- **Flujo Principal:**
  1. El usuario selecciona una paleta predefinida (`Iris Google`, `Azul Google`, `Verde Salvia Pixel`, `Terracota / Coral`, `Ámbar Cálido` o `Piedra Editorial`) desde el menú de perfil o desde `SettingsPageComponent`.
  2. `ThemeService.applyThemePreset()` actualiza las señales `currentHue` y `seedChroma`, persiste los valores (`m3-seed-hue`, `m3-seed-chroma`) e inyecta `--seed-hue` y `--seed-chroma` en `document.documentElement.style`.
  3. El motor CSS OKLCH en `src/styles/_token.css` recalcula en tiempo real las 40+ variables `--md-sys-color-*` (superficies, contenedores, primary, secondary, tertiary y outlines) sin recompilar estilos ni provocar reflows de layout.
  4. Al cambiar `contrastLevel` (`standard` | `medium` | `high`) o `motionScheme` (`expressive` | `standard`), `ThemeService` actualiza `data-contrast` y `data-motion-scheme` en `<html>`.
- **Postcondición:** Toda la aplicación (tanto componentes M3 como vistas legacy enlazadas por el puente `@theme`) refleja la nueva paleta inmediatamente y la conserva tras recargar la página.

### CU-202: Alternancia Claro/Oscuro Bidireccional Líquida (Estilo Telegram + Puente Dual)
- **Actor:** Usuario autenticado (`MainLayout` / `Settings`) o no autenticado (`LoginPage`).
- **Flujo Principal:**
  1. El usuario hace clic en el botón de modo oscuro/claro, entregando el `MouseEvent`.
  2. `ThemeService.getRadialGeometry()` ancla el origen al centro geométrico exacto del ícono (`[data-theme-origin]` en botones anchos como `"Modo claro [luna]"` o `getBoundingClientRect()` en botones circulares) y calcula el radio máximo `endRadius = hypot(max(x, W-x), max(y, H-y))`.
  3. Al activar `html.theme-transition`, `src/styles/m3-expressive.css` congela temporalmente todas las transiciones/animaciones CSS del DOM (`transition: none !important; animation-play-state: paused !important;`) y desactiva `view-transition-name` en descendientes (`html.theme-transition body *`), evitando que vistas legacy con `transition-colors duration-300` re-rastericen cada frame del snapshot.
  4. Al pasar de **Claro → Oscuro** (`html.theme-transition.theme-to-dark`), el snapshot oscuro nuevo se expande desde el centro del ícono (`0px → endRadius`, `540ms cubic-bezier(0.22, 1, 0.36, 1)`); al volver de **Oscuro → Claro** (`theme-to-light`), el snapshot oscuro saliente se retrae suavemente hacia el mismo ícono (`endRadius → 0px`, `500ms cubic-bezier(0.32, 0.72, 0, 1)`).
  5. Dentro del callback sincrónico de `startViewTransition`, `syncDomTheme()` sincroniza `data-theme="dark"` y `.dark` (deduplicado con `lastSyncedDark`), mientras que la señal `settledDarkMode` se actualiza recién al finalizar `transition.finished` (con guardia `themeTransitionId` contra clics rápidos) para que gráficos pesados (`ApexChartConfigService`) no reconstruyan SVGs en medio del reveal circular.
- **Flujo Alternativo (Fallback):** Si el navegador no soporta `startViewTransition`, `runRippleThemeTransition()` ejecuta el mismo comportamiento bidireccional (expansión/retracción) vía Web Animations API. Si `prefers-reduced-motion: reduce` está activo, el cambio es instantáneo.

### CU-203: Navegación Adaptativa M3 en `MainLayoutComponent`
- **Actor:** Usuario en Desktop (`>= 1024px`) o Móvil (`< 1024px`).
- **Flujo Principal:**
  1. `MainLayoutComponent` corre con `ChangeDetectionStrategy.OnPush` e inyecta `AdaptiveLayoutService`.
  2. En escritorio, el sidebar actúa como Navigation Drawer expandible/colapsable sobre `bg-surface-low` con ítems activos resaltados en `bg-sec-box text-on-sec-box` (semántica oficial de M3 Navigation Drawer/Rail) e íconos `material-symbols-rounded`.
  3. En móvil, la barra inferior presenta el indicador activo canónico de M3 (píldora `w-14 h-8 rounded-m3-full bg-sec-box`) y una hoja modal "Más" sobre `bg-surface-high` filtrada estrictamente por rol (`ADMIN` vs `VENDEDOR`).

### CU-204: Inicio de Sesión Privado de Tienda (Dirección Google Workspace + Boutique Atelier)
- **Actor:** Administrador o vendedor en `/login`.
- **Flujo Principal:**
  1. `LoginPageComponent` renderiza un lienzo atmosférico OKLCH (`bg-surface-low` + `.m3-aurora-glow` GPU compositor-only + retícula de puntos desvanecida radialmente + grano editorial fino sin adornos en esquinas) equilibrado arriba con un reloj vivo de terminal POS (`tabular-nums`) y el dock flotante de paletas/tema líquido.
  2. En el centro flota una única tarjeta arquitectónica horizontal (`max-w-[940px]`, `rounded-m3-xl-inc` de `32px`, `surface` al 91% + `backdrop-filter: blur(24px)`) con divisor vertical hairline (`5/12` marca + lookbook boutique sin obstrucciones vs `7/12` formulario) y luz especular perimetral reactiva a `:focus-within`.
  3. Presenta saludo dinámico según horario local (`Buenos días` / `Buenas tardes` / `Buenas noches`) y el emblema `DR` con morph de 4 polígonos (`SoftBurst/Cookie9/Sunny/Cookie4`) que se transforma en el `<m3-loading-indicator>` de 7 polígonos durante la verificación HTTP y en un estado de confirmación verde (`Acceso concedido`) antes de transicionar al dashboard.
  4. Al autenticar con éxito, guarda metadatos locales seguros (`nombre`, `email`, `rol`; nunca contraseñas ni tokens) en `StorageService` (`recent_terminal_accounts`, máx. 3) y los muestra como `<m3-chip type="input" [removable]="true">` en sesiones futuras para acelerar el cambio de turno en caja.
  5. Los campos utilizan `<m3-text-field variant="filled">` con floating label vivo, validación inline por campo, `[clearable]="true"`, `[showValidState]="true"`, `[passwordToggle]="true"` y detector de **Bloq Mayús** (`getModifierState('CapsLock')`).
  6. La acción `"¿Problemas de acceso?"` ejecuta un **Container Transform** (`dialog-transform`) + desenfoque espacial `.stage-recessed` hacia `<m3-dialog variant="expressive" [aurora]="true">`.

### CU-205: Navegación con View Transitions Aisladas en `#route-stage` y Desenfoque Espacial
- **Actor:** Usuario autenticado navegando entre módulos o abriendo overlays gestionados por `StageOverlayService`.
- **Flujo Principal:**
  1. Angular Router ejecuta `withViewTransitions()` delegando la clasificación a `RouteTransitionCoordinator.onViewTransitionCreated()`.
  2. Si el usuario cambia entre módulos top-level (`dashboard` ↔ `pos` ↔ `sales` ↔ `settings`), se asignan las clases `vt-route-nav` y `vt-nav-top-level` sobre `<html>`, aislando únicamente `#route-stage` para ejecutar **M3 Fade Through** (`90ms` salida / `200ms` entrada) mientras el sidebar y la barra móvil permanecen fijos e interactivos.
  3. Si navega entre vistas hermanas secuenciales (`inventario/productos` ↔ `inventario/analisis` ↔ `inventario/compras`), se clasifica como `forward` o `backward` ejecutando **M3 Shared-Axis X** (`translateX`).
  4. Si la transición cruza el límite de autenticación (`/login` ↔ `/dashboard`), se clasifica como `auth-boundary` y permite un crossfade limpio del documento completo sin ocultar `root`.
  5. Si un módulo abre un overlay vía `StageOverlayService`, `#app-stage` recibe `.stage-recessed` + `inert` (blur espacial `6px` + escala `0.988`) mientras el template del modal se monta en el portal externo sin sufrir recorte ni desenfoque.

---

## 3. Diagramas UML

### 3.1 Diagrama de Clases UML — Motor de Temas, Layout Adaptativo y Componentes M3

```mermaid
classDiagram
  class ThemeService {
    +Signal~boolean~ darkMode
    +Signal~boolean~ isDarkMode
    +Signal~number~ currentHue
    +Signal~number~ seedChroma
    +Signal~ContrastLevel~ contrastLevel
    +Signal~MotionScheme~ motionScheme
    +readonly ThemeOption[] themes
    +setDarkMode(isDark, event) void
    +toggleThemeMode(event) void
    +applyThemePreset(preset) void
    +setThemeHue(hue) void
    +setSeedChroma(chroma) void
    +setContrastLevel(level) void
    +setMotionScheme(scheme) void
  }

  class AdaptiveLayoutService {
    +Signal~number~ windowWidth
    +Signal~number~ windowHeight
    +Signal~WindowSizeClass~ windowSizeClass
    +Signal~WindowHeightClass~ heightSizeClass
    +Signal~boolean~ isCompact
    +Signal~boolean~ isExpandedOrLarger
    +Signal~number~ recommendedPanes
    +Signal~string~ recommendedNavigation
  }

  class StorageService {
    +get(key) T
    +set(key, value) void
    +remove(key) void
  }

  class MainLayoutComponent {
    +Signal~boolean~ sidebarCollapsed
    +Signal~boolean~ moreSheetOpen
    +Signal~boolean~ userMenuOpen
    +Signal~NavSection[]~ visibleSections
    +Signal~NavItem[]~ visibleBottomTabs
  }

  class LoginPageComponent {
    +Signal~string~ email
    +Signal~string~ password
    +Signal~string~ error
    +Signal~boolean~ isLoggingIn
    +onSubmit(event) void
    +login() void
  }

  class SettingsPageComponent {
    +Signal~SettingsTab~ activeTab
    +contrastOptions
    +motionOptions
    +selectDarkMode(isDark, event) void
    +isActivePreset(preset) boolean
  }

  class M3ButtonComponent {
    +input variant
    +input size
    +input icon
    +input loading
    +output action
  }

  class M3TextFieldComponent {
    +input variant
    +input label
    +input passwordToggle
    +model value
  }

  class M3CardComponent {
    +input variant
    +input interactive
    +input padding
    +input shape
    +output action
  }

  class M3ChipComponent {
    +input type
    +input selected
    +input icon
    +output action
  }

  ThemeService --> StorageService : persiste preferencias
  MainLayoutComponent --> ThemeService : usa
  MainLayoutComponent --> AdaptiveLayoutService : inyecta
  LoginPageComponent --> ThemeService : toggle modo visual
  LoginPageComponent ..> M3ButtonComponent : compone
  LoginPageComponent ..> M3TextFieldComponent : compone
  SettingsPageComponent --> ThemeService : controla estudio M3
  SettingsPageComponent ..> M3CardComponent : compone
  SettingsPageComponent ..> M3ChipComponent : compone
```

### 3.2 Diagrama de Secuencia — Alternancia de Tema con View Transitions y Puente Dual

```mermaid
sequenceDiagram
  actor Usuario
  participant UI as "Settings / MainLayout / Login"
  participant TS as "ThemeService"
  participant DOM as "documentElement & body"
  participant CSS as "Pipeline OKLCH + Tailwind v4"
  participant LS as "StorageService"

  Usuario->>UI: Click en boton de modo oscuro (MouseEvent)
  UI->>TS: toggleThemeMode(event) / setDarkMode(true, event)
  TS->>TS: Evalua prefersReducedMotion() y hasViewTransitions()
  alt Navegador soporta View Transitions
    TS->>DOM: Set --theme-x, --theme-y, --theme-r + .theme-transition
    TS->>DOM: document.startViewTransition(callback)
    DOM->>TS: Ejecuta callback sincronico
  else Fallback WAAPI / Instantaneo
    TS->>TS: Crea ripple temporal o aplica directo
  end
  TS->>TS: darkMode.set(nextDark)
  TS->>DOM: setAttribute("data-theme", "dark")
  TS->>DOM: classList.toggle("dark", true) en html y body
  TS->>LS: set("theme", "dark")
  DOM-->>CSS: Activa overrides [data-theme="dark"] y @custom-variant dark
  CSS-->>Usuario: Repinta componentes M3 y vistas legacy en armonia
```

---

## 4. Registro de Decisiones de Arquitectura (ADRs)

### ADR-12: Adopción del Kit Portable M3 Expressive por Copia Directa de Código Fuente
- **Contexto:** Existía la disyuntiva entre reescribir componentes Material 3 desde cero o copiar el núcleo portable desde `m3-expressive-ui`.
- **Decisión:** Copiar exclusivamente los archivos portables (`src/styles/`, `src/app/shared/components/`, `src/app/core/layout/`, `src/app/core/dialog/stage-overlay.service.ts`) sin arrastrar vistas de demostración, rutas sandbox ni dependencias exclusivas de Angular 22.
- **Consecuencias:** Ahorro significativo de tiempo, cero riesgo de divergencia respecto al sistema de diseño oficial del usuario e incorporación inmediata de 16 suites unitarias pre-validadas (115 tests de componentes M3 + layout).

### ADR-13: Puente Dual de Modo Oscuro (`data-theme="dark"` + `.dark`) y Aliases `@theme`
- **Contexto:** Material 3 Expressive controla el modo oscuro mediante `[data-theme="dark"]` sobre `<html>`, mientras que las 10 vistas legacy de DenRaf usan utilidades Tailwind `dark:*` acopladas a la clase `.dark` y tokens como `--color-card` o `--color-border`.
- **Decisión:** Declarar `@custom-variant dark (&:where(.dark, .dark *, [data-theme="dark"], [data-theme="dark"] *));` en `src/styles.css`, mapear los tokens semánticos legacy en `@theme` directamente a variables `--md-sys-color-*`, y sincronizar tanto `data-theme="dark"` como `.dark` en `ThemeService.syncDomTheme()`.
- **Consecuencias:** Permite una migración incremental pantalla por pantalla (Fases 2A -> 2B -> 2C) sin pantallas rotas ni contradicciones visuales entre vistas migradas y pendientes. Este puente se retirará al finalizar la Fase 2C.

### ADR-14: Semilla Cromática Google Vibrant (`Iris Google`, Hue `275°`, Chroma `0.16`) con Selector Multitema
- **Contexto:** Las pantallas originales de DenRaf usaban una estética monocromática neutra (`stone-900` / `#FBFBFA`), mientras que el usuario solicitó incorporar la identidad cromática vibrante de Google Material 3 con opción de cambiar libremente desde Ajustes.
- **Decisión:** Configurar `Iris Google` (`hue: 275`, `chroma: 0.16`) como semilla por defecto en `ThemeService`, exponiendo 6 presets (5 paletas Google vibrantes + `Piedra Editorial` de baja saturación `chroma: 0.03`) en `Ajustes > Apariencia` y accesos rápidos en el menú de usuario de `MainLayout`.
- **Consecuencias:** Identidad moderna de Google Design out-of-the-box sin perder la opción neutra editorial para quien prefiera un perfil sobrio en tienda.

### ADR-15: Formularios de Autenticación Basados en Señales Puras (`model()` en `m3-text-field`)
- **Contexto:** `LoginPageComponent` importaba `CommonModule` y `FormsModule` únicamente para `[(ngModel)]` y `(ngSubmit)`, además de gestionar manualmente el estado `showPassword` y el ícono de carga.
- **Decisión:** Migrar `LoginPageComponent` a `ChangeDetectionStrategy.OnPush` usando el two-way binding de señales `[(value)]` de `M3TextFieldComponent` (`[passwordToggle]="true"`), `(submit)="onSubmit($event)"` nativo y `[loading]="isLoggingIn()"` de `M3ButtonComponent`.
- **Consecuencias:** Menos boilerplate, mejor accesibilidad nativa (labels flotantes, `aria-invalid`, `role="alert"`, objetivo táctil de 48px) y menor acoplamiento a módulos legacy de Angular.

### ADR-16: View Transitions Aisladas en `#route-stage` con Exclusión Explícita de `/login` (`auth-boundary`)
- **Contexto:** Habilitar `withViewTransitions()` sin aislamiento anima todo el viewport incluyendo la barra lateral (causando parpadeo del Navigation Chrome); por otro lado, aislar siempre `#route-stage` rompe la transición al entrar o salir de `/login`, que se renderiza fuera de `MainLayoutComponent`.
- **Decisión:** Implementar `RouteTransitionCoordinator` en `src/app/core/routing/route-transition.coordinator.ts` distinguiendo 4 direcciones (`top-level`, `forward`, `backward`, `auth-boundary`), activando `view-transition-name: route-stage` únicamente durante navegación interna y desactivándolo con `html.theme-transition #route-stage { view-transition-name: none !important; }` durante el reveal circular de tema.
- **Consecuencias:** Chrome de navegación estable a 60fps, transiciones M3 Fade Through y Shared-Axis X fieles a Google Material 3, y cero colisiones entre transiciones de ruta y cambio de tema.

### ADR-17: Portal `#app-stage` + Shape Morphing Acotado (Zero Zona Muerta `9999px`)
- **Contexto:** Las animaciones CSS de `border-radius: 9999px` hacia `12px` consumen casi toda la curva interpolando valores invisibles (`9999px → 24px`) antes de que el ojo note cambio geométrico; además, los modales montados dentro del contenedor de una vista quedan atrapados en el `overflow` y no pueden desenfocar el sidebar al unísono.
- **Decisión:** Adoptar radios píldora acotados (`24px` ↔ `12px` en `.m3-nav-item` y `<m3-button>`), incorporar `<m3-button-group variant="connected">` (resortes de expansión/compresión vecina con `:has()`), `<m3-loading-indicator>` (morph de 7 polígonos en 180 splines cúbicos) y montar tanto el portal de `StageOverlayService` como el diálogo de Perfil & Apariencia (`dialog-transform`) fuera de `#app-stage` con `.stage-recessed` + `inert` (manteniendo `filter: none; transform: none;` en `.stage-normal` para no sostener capas GPU innecesarias en reposo).
- **Consecuencias:** Morfeo inmediato desde `t = 0ms`, Container Transform real desde la tarjeta de perfil del sidebar hacia `<m3-dialog variant="expressive" [aurora]="true">` y soporte listo para Shared Element Transitions en Fase 2B.

### ADR-18: Píldora Activa GPU en DOM Puro (`.m3-nav-glider`) y Congelado Determinista en Reveal de Tema
- **Contexto:** Asignar `view-transition-name: nav-active-pill` sobre un fondo de ítem del sidebar promovía la cápsula sólida al top-layer `::view-transition`, tapando el texto e íconos durante el desplazamiento. En paralelo, al cambiar tema claro/oscuro dentro de `MainLayoutComponent`, las clases legacy `transition-colors duration-300` de vistas aún no migradas y la reconstrucción sincrónica de `ApexCharts` dentro de `startViewTransition` provocaban retardo y tirones ("stutter") inexistentes en `/login`.
- **Decisión:** (1) Reemplazar `nav-active-pill` por una capa única `.m3-nav-glider` en `z-0` estrictamente detrás de los enlaces (`z-10`), animada con `translate3d` + `width/height/border-radius` mediante el resorte espacial rápido de M3 y sincronizada por `NavigationEnd` + `ResizeObserver`. (2) Congelar transiciones/animaciones DOM y `view-transition-name` de descendientes bajo `html.theme-transition`, añadir `ThemeService.settledDarkMode` para `ApexChartConfigService`, proteger `cleanup` con `themeTransitionId` y anclar `getRadialGeometry()` al ícono `[data-theme-origin]` en botones anchos.
- **Consecuencias:** Deslizamiento de píldora fluido a 60–120fps sin tapar jamás el texto (tanto expandido como en rail colapsado y acordeón de Inventario) y reveal circular de tema igual de líquido en toda la aplicación que en `/login`.

---

## 5. Resultados de Verificación (Compilación y Pruebas)

### 5.1 Build de producción (`npm run build`)

| Métrica | Fase 1 (`4e581d3`) | Fase 2A (Actual) | Observación |
|---|---|---|---|
| **Initial Raw Size** | `618.44 kB` | `864.76 kB` | Incluye `styles.css` (`347.48 kB` raw / `32.55 kB` transfer) con OKLCH, Motion, View Transitions bidireccionales y `m3-dialog` / `m3-button-group` compartidos en Shell |
| **Initial Estimated Transfer** | `139.49 kB` | `175.93 kB` | `+36.44 kB` comprimidos para todo el sistema M3 Expressive + Shell Borderless + GPU Glider + Container Transform + `RouteTransitionCoordinator` |
| **Lazy chunk `login-page-component`** | — | `39.77 kB` (`9.97 kB` transfer) | Comparte `m3-dialog`/`m3-button` con el Shell + asset local `denraf-atelier.webp` (`61 kB`) |
| **Lazy chunk `settings-page-component`** | — | `32.66 kB` (`8.18 kB` transfer) | Comparte `m3-button-group`/`m3-button` con el Shell + `m3-card` y `m3-loading-indicator` |
| **Errores / Warnings nuevos** | `0` | `0` | Únicamente avisos CommonJS heredados de `canvg`, `html2canvas`, `exceljs` y `qrcode` |

### 5.2 Suite de pruebas unitarias (`npx ng test --watch=false` con Vitest 4)

| Grupo de Pruebas | Archivos | Tests | Resultado |
|---|---|---|---|
| **Fase 0 & Fase 1 (Dominio, Sesión, Fachadas, Utils)** | 8 | 28 | 28/28 PASS |
| **Nuevos Tests Fase 2A (`theme.service.spec.ts` + `route-transition.coordinator.spec.ts` + `login-page.component.spec.ts` + `main-layout.component.spec.ts`)** | 4 | 17 | 17/17 PASS |
| **Kit M3 Expressive (`shared/components/**` + `adaptive-layout.service.spec.ts`)** | 16 | 115 | 115/115 PASS |
| **TOTAL VERIFICADO** | **28** | **160** | **160/160 PASS (7.16s)** |

---

## 6. Guía de Ingeniería Inversa (Ruta de Estudio Paso a Paso)

Para estudiar y comprender cómo opera internamente la capa M3 Expressive sin perderse en el código, seguir este orden exacto de lectura:

1. **Entrada global y puente de coexistencia:** Abrir `src/index.html` (fuentes y `color-scheme`) y `src/styles.css` para observar cómo `@custom-variant dark` y `@theme` enlazan el CSS legacy con las variables `--md-sys-color-*`.
2. **Motor matemático OKLCH:** Revisar `src/styles/m3-expressive.css`, `src/styles/_token.css` y `src/styles/_theme.css` para ver cómo dos únicas variables (`--seed-hue`, `--seed-chroma`) generan toda la jerarquía tonal de 5 superficies y los 3 niveles de contraste WCAG.
3. **Orquestación de tema y View Transitions:** Leer `src/app/core/theme/theme.service.ts` junto con `src/app/core/theme/theme.service.spec.ts` para entender la hidratación sin parpadeo, la sincronización dual `data-theme` + `.dark` y la geometría radial `Math.hypot()` de la animación circular.
4. **Arquitectura de un componente puro M3:** Inspeccionar `src/app/shared/components/button/button.component.ts` y `src/app/shared/components/text-field/text-field.component.ts` para estudiar cómo se diseñan APIs con `input()`, `model()`, `output()`, `ControlValueAccessor` y zero-nesting accesible.
5. **Consumo real en pantallas:** Comparar `src/app/features/auth/login-page/login-page.component.html`, `src/app/layout/main-layout.component.html` y la pestaña `appearance` de `src/app/features/settings/settings-page.component.html` contra sus versiones en el commit `4e581d3` mediante `git diff 4e581d3 -- src/app/features/auth/login-page/`.
