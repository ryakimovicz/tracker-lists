# Pathd - Frontend SPA 🌌

Frontend oficial de **Pathd (v0.14.3)**, desarrollado como una Single Page Application (SPA) y PWA moderna, rápida y adaptable construida con **React 19, TypeScript y Vite**.

---

## 🛠️ Stack Tecnológico y Arquitectura de UI

- **Framework & Build**: React 19, TypeScript 5, Vite
- **Iconografía**: [lucide-react](https://lucide.dev/)
- **Cliente HTTP**: Axios (`src/api/client.ts`) con timeout global (`20s`), renovación transparente de JWT mediante cookies `HttpOnly` y propagación automática de idioma (`Accept-Language`).
- **Diseño & Sistema Visual**:
  - Vanilla CSS modular basado en variables personalizadas (**Solar Amber `#f59e0b`** y **Deep Cinema Charcoal `#090d16`**), tema oscuro y tema claro con contraste accesible WCAG AA.
  - Tipografía **Plus Jakarta Sans** (títulos/UI) y **DM Sans** (lectura).
  - Efectos *Glassmorphism* optimizados, skeletons animados (`skeleton`) en cargas y colores temáticos por categoría (*Movies, Series, Anime, Books, Comics, Manga, Games*).
  - **Logo Interactivo**: `BrandLogo` y `BrandLogoEasterEggs` con detección de secuencias por ventana deslizante (escritorio y táctil), modo boceto adaptado a tema claro y oscuro, y fuegos artificiales SVG automáticos cada **1 de enero** según la fecha local del dispositivo.
- **Navegación Móvil y Rendimiento (0 ms)**:
  - **Pestañas Principales Persistentes (`MainTabsKeeper.tsx`)**: mantiene montadas Inicio, Social, Guías, Explorar y Perfil para cambiar de sección al instante sin recargas.
  - **Paginación Táctil Controlada (`SwipeViewPager.tsx`)**: ventana física de 3 slides que limita cada gesto a un máximo de 1 pestaña sin rebotes ni saltos.
  - **Barras Ocultables sin Oscilación (`useHideOnScroll.ts`)**: seguimiento real de dirección táctil (`touchstart` / `touchmove`) y cooldown adaptativo para móviles de gama baja.
  - **Code-Splitting y Resiliencia**: `React.lazy` + `Suspense` (`PathdLoader`), `ErrorBoundary` global, `OfflineDetector`, `NotFound` (404) y monitoreo en producción con Sentry.
  - **Caché Multicapa & Batching**: `shelfCache.ts` ($O(1)$), `seriesCache.ts` (memoria + `localStorage` con poda segura), `prefetch.ts` (*Idle Warmup* + *Hover/Touch*), y sincronización en lote (`/lists/batch-items`, `/search/series/batch-episodes`) en Inicio.
  - **Deep-Linking de Modales**: apertura directa y compartible (`/item/:type/:id`, `/post/:id`, `?modal=premium`) con hidratación instantánea desde el estado del usuario actual.
- **Estadísticas, Búsqueda y Comunidad**:
  - **Estadísticas de Perfil (`ProfileStatsTab.tsx`)**: bloques diferenciados por plan (Gratis y Premium), gráficos de estrellas, actividad mensual, top gustos, comparativa anual, filtro por guía y switch de re-consumos.
  - **Búsqueda Multilingüe & Avisos de Límite**: soporte de traducción automática de consultas en Explorar, Guías (`SearchPanel.tsx`), Extensiones (`ExtensionEditor.tsx`) y Estantería, con botones de limpieza inmediata y avisos de espera ante límites temporales de API (`X-Category-Rate-Limited` / `429`).
  - **KLIPY API Integrada (`KlipyPicker.tsx`)**: selector de GIFs, Stickers, Memes y Clips de Audio en comentarios y reseñas con favoritos persistentes y auto-silenciado en scroll.
  - **SEO / GEO / AEO en Cliente y Edge**: `useDocumentMeta.ts` para títulos, descripciones, Open Graph y JSON-LD dinámico por vista, **Cloudflare Pages Functions** (`frontend/functions/_seo.ts`) para previsualizaciones dinámicas al compartir enlaces (`/guide/[id]`, `/item/[type]/[id]`, `/post/[id]`, `/user/[username]`), junto a `index.html`, `robots.txt`, `llms.txt` y `llms-full.txt` con cobertura de seguimiento por categoría individual o combinada, funcionalidades sociales/comunitarias completas y comparativa detallada Free vs. Premium.
- **PWA**:
  - Service Worker **Network-First** (`public/sw.js`) para instalabilidad sin bloquear actualizaciones de producción.

---

## 🚀 Comandos Disponibles

En el directorio `frontend/`:

```bash
# Instalar dependencias
npm install

# Iniciar servidor de desarrollo con HMR
npm run dev

# Verificar tipos TypeScript
npx tsc -b

# Compilar bundle de producción optimizado
npm run build

# Previsualizar el build de producción localmente
npm run preview

# Ejecutar linter
npm run lint
```

---

## 🗂️ Estructura del Proyecto

```text
frontend/
├── functions/    # Cloudflare Pages Functions (inyección SEO / Open Graph en el edge):
│   ├── _seo.ts                      # Helper compartido de metadatos dinámicos
│   ├── guide/[id].ts                # Metadatos OG para guías públicas
│   ├── item/[type]/[id].ts          # Metadatos OG para obras
│   ├── post/[id].ts                 # Metadatos OG para publicaciones sociales
│   └── user/[username].ts           # Metadatos OG para perfiles públicos
└── src/
├── api/          # Cliente Axios centralizado (timeout 20s, auth JWT, refresh, Accept-Language)
├── components/   # Componentes modulares y reutilizables:
│   ├── ItemDetailsModal.tsx         # Modal de obra: sinopsis + traducir, progreso, temporadas/episodios, números, reseñas y comentarios
│   ├── ItemRouteModal.tsx           # Enrutador deep-linked para /item/:type/:id con apertura inmediata (0 ms)
│   ├── PostRouteModal.tsx           # Enrutador modal deep-linked para publicaciones
│   ├── PremiumRouteModal.tsx        # Enrutador modal deep-linked para ?modal=premium
│   ├── ProModal.tsx                 # Selector y checkout de plan Premium (mensual / anual)
│   ├── ProfileStatsTab.tsx          # Pestaña de estadísticas de perfil por plan y filtros de fecha/categoría/guía
│   ├── GuideExtensionsTab.tsx       # Exploración y adopción de extensiones comunitarias en guías
│   ├── InlineExtensionComposer.tsx  # Creación rápida de extensiones inline
│   ├── SearchPanel.tsx              # Buscador de obras para guías con botón X y avisos de rate-limit
│   ├── MainTabsKeeper.tsx           # Persistencia instantánea de las 5 secciones principales
│   ├── SwipeViewPager.tsx           # Paginador táctil móvil de ventana física (3 slides)
│   ├── BrandLogo.tsx                # Logo interactivo con ventana deslizante para easter eggs
│   ├── BrandLogoEasterEggs.tsx      # Efectos y animaciones de los easter eggs del logo
│   ├── KlipyPicker.tsx              # Selector multimedia KLIPY (GIFs, Memes, Stickers, Audio)
│   ├── MediaCard.tsx                # Tarjeta visual con badges de progreso, tipo y acciones rápidas
│   ├── MediaPoster.tsx              # Portada optimizada con fallbacks y anti-spoiler
│   ├── HorizontalScroll.tsx         # Carrusel con máscaras de gradiente y hold-to-scroll
│   ├── Sidebar.tsx                  # Barra lateral de escritorio con prefetch al hover
│   ├── MobileBottomNav.tsx          # Barra de navegación inferior móvil con warmup instantáneo
│   ├── MobileHeader.tsx             # Cabecera móvil compacta con perfil y notificaciones
│   ├── ErrorBoundary.tsx            # Error Boundary global con recuperación
│   ├── OfflineDetector.tsx          # Detector reactivo de pérdida y recuperación de red
│   ├── PathdLoader.tsx              # Loader animado nativo
│   ├── ReportModal.tsx              # Modal unificado de reportes (guías, reseñas, comentarios, perfiles) adaptado a móvil
│   ├── ConfirmModal.tsx             # Modal de confirmación reutilizable (cerrar sesión, acciones destructivas)
│   ├── ServiceStatusBanner.tsx      # Aviso discreto cuando una API externa presenta degradación o rate-limit
│   ├── MobilePushPrompt.tsx         # Aviso no intrusivo para activar notificaciones push en móvil
│   ├── ProfileArtworkRepositioner.tsx # Encuadre de banner/fondo (Desktop/Móvil) y zoom de avatar (slider / pellizco)
│   ├── ImportProgressToast.tsx      # Indicador flotante de progreso de importación de bibliotecas
│   ├── NotificationFlyout.tsx       # Panel desplegable de notificaciones en escritorio
│   ├── ShareCardModal.tsx           # Tarjetas gráficas compartibles de perfil y favoritos
│   ├── ShareGuideModal.tsx          # Modal para compartir guías cronológicas
│   ├── ShareReviewModal.tsx         # Modal para compartir reseñas
│   ├── ReplaceFavoriteModal.tsx     # Reemplazo guiado al alcanzar el límite de favoritos
│   ├── ReplaceSavedGuideModal.tsx   # Reemplazo guiado al alcanzar el límite de guías guardadas
│   └── ...
├── context/      # Contextos globales de estado:
│   ├── AuthContext.tsx              # Sesión, usuario activo, plan efectivo, roles y refresh
│   ├── LanguageContext.tsx          # Internacionalización dinámica (ES / EN)
│   └── ThemeContext.tsx             # Tema oscuro/claro y personalización de color
├── hooks/        # Custom hooks de React:
│   ├── useHideOnScroll.ts           # Ocultamiento estable de barras en scroll móvil (sin rebote)
│   ├── useDocumentMeta.ts           # Metadatos dinámicos por ruta (SEO/OG)
│   ├── useEffectiveSearchParams.ts  # Lectura segura de query params en pestañas persistentes
│   ├── useContinuousScroll.ts       # Desplazamiento continuo por clic sostenido en carruseles
│   └── useLongPress.ts              # Detección de pulsación larga táctil
├── pages/        # Vistas de la aplicación (lazy-loaded con React.lazy):
│   ├── Landing.tsx                  # Portada pública, funcionalidades, planes y FAQ
│   ├── Home.tsx                     # Inicio (Continuar, Guías, No comenzado, Terminado, Abandonado, Próximos)
│   ├── Social.tsx                   # Feed social (Siguiendo, Descubrir, Reseñas, Mi Actividad)
│   ├── Guides.tsx                   # Explorador de guías comunitarias
│   ├── Search.tsx                   # Explorar: búsqueda multilingüe, Novedades y Tendencias
│   ├── Profile.tsx                  # Perfil: banner borde a borde, Estantería, Guías, Favoritos (Drag & Drop), Estadísticas, Actividad y reporte de perfil
│   ├── CreateGuide.tsx              # Constructor interactivo de guías cronológicas (Drag & Drop)
│   ├── ViewGuide.tsx                # Vista y seguimiento de guías + extensiones
│   ├── ExtensionEditor.tsx          # Editor completo de extensiones comunitarias de guías
│   ├── Customize.tsx                # Personalización de interfaz, banner (Desktop/Móvil), fondo, zoom de avatar y orden de categorías
│   ├── Settings.tsx                 # Cuenta, seguridad, suscripción y versión (Pathd v0.14.3)
│   ├── ImportLibrary.tsx            # Importación de bibliotecas desde otras plataformas
│   ├── AdminPanel.tsx               # Panel administrativo, métricas y moderación
│   ├── TermsOfService.tsx           # Términos del servicio y atribuciones
│   ├── PrivacyPolicy.tsx            # Política de privacidad y tratamiento de datos
│   └── NotFound.tsx                 # Página 404 global
└── utils/        # Utilidades, permisos y caché:
    ├── shelfCache.ts                # Caché local y diccionario hash O(1) de estantería
    ├── seriesCache.ts               # Caché de metadatos de series, episodios y listas
    ├── prefetch.ts                  # Motor de prefetching anticipado y warmup
    ├── planPermissions.ts           # Reglas de permisos por plan (Gratis y Premium)
    ├── pushNotifications.ts         # Registro y gestión de notificaciones Web Push
    ├── shareCardCanvas.ts           # Generación en canvas de tarjetas para compartir
    ├── categoryOrder.ts             # Orden de las 7 categorías, iconos y etiquetas
    ├── comicOrder.ts                # Ordenamiento híbrido de números de cómics
    ├── guideExtensions.ts           # Utilidades y aplicación de parches de extensiones
    ├── guideImportance.ts           # Niveles de prioridad en guías
    ├── guideSeriesEpisodes.ts       # Sincronización de episodios dentro de guías
    ├── klipyFavorites.ts            # Persistencia local de favoritos de KLIPY
    ├── languageDetect.ts            # Detección de idioma para botón de traducción
    ├── artworkPosition.ts           # Encuadre personalizado de banners y fondos
    ├── commentSort.ts               # Ordenamiento de comentarios y respuestas
    └── profileThemes.ts             # Paletas temáticas y colores de perfil
```
