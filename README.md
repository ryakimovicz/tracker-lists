<div align="center">
  <a href="https://pathd.net">
    <img src="frontend/public/logo-horizontal-transparent.png" alt="Pathd Logo" width="300" />
  </a>
  <p><strong>La plataforma definitiva para el seguimiento de tu universo multimedia, guías cronológicas, estadísticas y biblioteca personal</strong></p>

  <p>
    <a href="https://pathd.net"><img src="https://img.shields.io/badge/Version-v0.14.3-f59e0b?style=for-the-badge&logo=rocket" alt="Pathd Version" /></a>
    <a href="https://github.com/ryakimovicz/tracker-lists/actions"><img src="https://img.shields.io/badge/CI-Passing-10b981?style=for-the-badge&logo=githubactions" alt="CI Status" /></a>
    <a href="https://pathd.net"><img src="https://img.shields.io/badge/Production-Online-10b981?style=for-the-badge&logo=cloudflare" alt="Production Status" /></a>
    <a href="https://react.dev/"><img src="https://img.shields.io/badge/Frontend-React_19_+_TypeScript-61dafb?style=for-the-badge&logo=react" alt="React" /></a>
    <a href="https://fastapi.tiangolo.com/"><img src="https://img.shields.io/badge/Backend-FastAPI-009688?style=for-the-badge&logo=fastapi" alt="FastAPI" /></a>
    <a href="https://railway.com/"><img src="https://img.shields.io/badge/Database-PostgreSQL_(Railway)-4169e1?style=for-the-badge&logo=postgresql" alt="PostgreSQL" /></a>
  </p>
</div>

**Pathd** (`pathd.net`) es una plataforma web unificada de alto rendimiento diseñada para indexar, organizar y hacer seguimiento detallado de tu consumo cultural y entretenimiento en un único lugar: **Películas, Series, Anime, Libros, Cómics, Manga y Juegos**.

Cuenta con un potente constructor de **Guías Cronológicas interactivas** con **Extensiones comunitarias**, **Estadísticas avanzadas de perfil** por plan, un **Feed Social y Reseñas con soporte multimedia KLIPY**, búsqueda multilingüe con traducción automática, calendario inteligente de próximos lanzamientos y una interfaz bilingüe (ES/EN) optimizada para escritorio y móvil (PWA).

---

## ✨ Características Principales

### 🎯 Todo tu Entretenimiento en un Solo Lugar
- **7 Categorías Unificadas**: Películas, Series, Anime, Libros, Cómics, Manga y Juegos en una sola estantería personal con orden personalizable.
- **Estantería Inteligente con Subcategorías por Estado**: Organización automática por medios y estados contextuales (*Viendo / Al día, En curso, Terminadas / Leídas, 🏆 100%, Por ver/leer/jugar y Abandonadas*) con buscador interno con traducción automática y vistas en *Grid* o *Lista*.
- **Selectores de Progreso Inteligentes por Formato**:
  - *Series y Anime*: Detección automática del siguiente episodio regular por ver, avance con un solo clic, estado "Al día" en emisión, diferenciación visual entre temporadas y episodios, confirmación inteligente de episodios anteriores consecutivos, alcance configurable en *Todo visto* (regulares / regulares + especiales / todo) e indicadores de progreso en acciones masivas.
  - *Libros, Cómics y Manga*: Contador interactivo de páginas, capítulos o números leídos, porcentaje en tiempo real, sincronización de grapas/números sueltos dentro de volúmenes de cómic y confirmación consecutiva de números anteriores.
  - *Juegos y Películas*: Registro dinámico de tiempo dedicado (*horas y minutos*), soporte para películas pausadas, juegos infinitos/continuos y distinciones entre completado estándar y **100% completado**.
- **Calendario de Próximos Estrenos**:
  - Pestaña *Próximos* con vista de *Calendario* mensual persistente y sección *Por Confirmar (TBA)* para obras anunciadas sin fecha exacta.
  - Persistencia permanente de fechas de estreno (`release_date`) en la base de datos para carga inmediata.
- **Importación y Exportación de Biblioteca**: Respaldo completo descargable en **JSON** (estantería + guías propias) o **CSV** universal desde `/settings`, y soporte para re-importar el backup JSON nativo de Pathd u otras plataformas (hasta 5.000 obras por importación).

### 📊 Estadísticas de Perfil y Análisis Personal
- **Resumen y Calificaciones (Gratis y todos los planes)**: Totales por categoría (completadas, en curso, guías completadas), nota promedio global, distribución de estrellas (1 a 5) y conteo de obras únicas vs. re-consumos.
- **Volumen Real y Tendencias (Premium)**:
  - Tiempo real visto (días/horas) y episodios totales en películas, series y anime.
  - Páginas leídas en libros, números de cómics y capítulos de manga.
  - Estadísticas de **Juegos**, gráficos mensuales unificados *cross-media*, comparativa **año contra año**, filtro por guía específica y rangos personalizados de fecha.
- **Top Gustos, Ritmo y Rachas**: Géneros favoritos, décadas, estudios/directores, autores/editoriales, plataformas de juego, ritmo semanal y mes más activo, con switch para incluir o excluir re-consumos según historial fechado.
- **Visibilidad Social**: Al visitar el perfil de un usuario Premium, cualquier visitante puede ver sus estadísticas completas.

### 🧭 Exploración, Búsqueda Multilingüe y Destacados
- **Búsqueda Multilingüe Automática**: Escribe en español u otros idiomas en Explorar, Guías o Estantería y Pathd detecta automáticamente el idioma y consulta también la traducción al inglés en segundo plano, respetando siempre los títulos originales en series y anime y manteniendo búsqueda por AKAs.
- **Tendencias y Novedades**: Descubre lo más popular y los últimos lanzamientos en las 7 categorías, además de una pestaña dedicada a **Guías Comunitarias**.
- **Vitrina de Obras Destacadas (Favoritos)**:
  - 1 obra por categoría (hasta 7 en Gratis) o hasta 10 por categoría (Top 10 / hasta 70 en Premium).
  - Reordenamiento mediante **Arrastrar y Soltar (*Drag & Drop*)**, filtros adaptativos y vistas en *Grid* o *Lista*.

### ✏️ Creador de Guías Cronológicas y Extensiones
- **Constructor Multinivel**: Diseña el orden de visualización o lectura para sagas complejas mediante secciones, bloques de prioridad (1 a 5 estrellas: *Opcional, Recomendado, Obligatorio*) y notas contextuales.
- **Arrastrar y Soltar (*Drag & Drop*)**: Reordena temporadas, películas, tomos y bloques con fluidez.
- **Sistema de Extensiones Comunitarias**: Crea expansiones o bloques complementarios sobre guías públicas de otros usuarios (incluyendo obras manuales con selector de categoría) y adóptalas con un clic.

### 👥 Comunidad, Reseñas, Notificaciones & KLIPY Multimedia
- **Feed Social y Actividad Estandarizada**:
  - 4 pestañas especializadas (*Siguiendo, Descubrir, Reseñas y Mi Actividad*) con botón flotante inteligente de actualización y protección táctil contra likes accidentales al scrollear en móvil.
  - Agrupación inteligente de actividad en ventanas de 24 horas (*24h batching*) y likes idempotentes.
- **Reseñas y Puntuaciones de Precisión**: Calificación con soporte para **medias estrellas** (0.5 a 5.0 ⭐), traducción bajo demanda de sinopsis, guías, reseñas y comentarios, y soporte multimedia KLIPY.
- **Moderación y Reportes Unificados**: Reporte de **perfiles de usuario**, **guías**, **extensiones**, **reseñas con texto** (incluyendo eventos desde Social) y **obras del catálogo** mediante un modal unificado adaptado a móvil y escritorio. Las obras baneadas se bloquean en búsquedas de catálogo, guías y selección de imágenes de perfil, portada y fondo.
- **Integración KLIPY**: Selector enriquecido de **GIFs, Stickers, Memes y Clips de Audio** en comentarios y reseñas con favoritos persistentes y auto-silenciado en scroll.
- **Perfil y Personalización**: Banner de borde a borde con esquinas inferiores redondeadas y vista previa Desktop/Móvil en `/customize`, zoom de imagen de perfil (barra deslizable en escritorio y pellizco táctil en móvil), arte SVG oficial para la cuenta `Pathd`, perfiles públicos o privados, notificaciones push/in-app opcionales y personalizables, y confirmación al cerrar sesión desde la barra lateral o Ajustes.

### ⚡ Rendimiento, Experiencia Móvil (PWA) & SEO/GEO/AEO
- **Carga Rápida incluso con Cientos de Obras**: Consultas SQL en lote en `GET /api/v1/library/` (cero llamadas HTTP externas), carga unificada de listas activas (`POST /api/v1/lists/batch-items`) y episodios en paralelo (`POST /api/v1/search/series/batch-episodes`), y rate-limiter de TVMaze sin bloqueo de hilos.
- **Navegación Instantánea tipo App**: Caché persistente de pestañas principales (`MainTabsKeeper`), cambio por gestos táctiles con ventana de 3 slides (`SwipeViewPager`, 1 pestaña por deslizamiento) y barras ocultables en scroll sin rebotes (`useHideOnScroll`).
- **Resiliencia y Observabilidad**: `React.lazy` code-splitting, `ErrorBoundary` global, `OfflineDetector`, `CircuitBreaker` por API externa, monitor periódico de salud de APIs (`ServiceStatusBanner`), timeouts de red y monitoreo de errores en producción con Sentry.
- **SEO, GEO y AEO**:
  - `sitemap.xml` dinámico (`/api/v1/sitemap.xml`), `robots.txt`, `llms.txt` y `llms-full.txt`, metadatos dinámicos por ruta (`useDocumentMeta`), **Cloudflare Pages Functions** (`frontend/functions/`) para inyección Open Graph / SEO en el edge (`/guide/[id]`, `/item/[type]/[id]`, `/post/[id]`, `/user/[username]`) y datos estructurados **JSON-LD** (WebApplication, FAQPage, etc.).
  - Cobertura explícita tanto para seguimiento de **una sola categoría** o **cualquier combinación** de las 7 categorías (Películas, Series, Anime, Libros, Cómics, Manga y Juegos).
  - Descripción completa de funcionalidades clave (guías/listas y extensiones comunitarias, valoraciones, reseñas, comentarios con GIFs/stickers/memes/clips, social con likes y ordenamientos, seguidores, estantería con estados, favoritos, estadísticas, perfiles públicos/privados, notificaciones personalizables, importación desde otras plataformas, tema claro/oscuro, ES/EN y traducción automática) y comparativa detallada **Free vs. Premium**.
- **Detalles de Producto**: Fuegos artificiales automáticos en el logo `Pathd` cada **1 de enero** según la hora local del dispositivo.

### 🔒 Seguridad y Privacidad
- **Cifrado de Contraseñas**: `bcrypt` con sal dinámica (`gensalt()`).
- **Rate Limiting**: Protección con `slowapi` en autenticación y búsqueda, más avisos claros en interfaz cuando una API externa alcanza su límite temporal.
- **Sesión Segura**: JWT + rotación automática de refresh tokens en cookies `HttpOnly`, `SameSite=Lax` y `Secure` en producción.
- **Pagos Seguros**: Suscripciones gestionadas externamente vía Dodo Payments bajo cumplimiento PCI-DSS.

---

## 💎 Planes y Membresías

| Beneficio | Gratis ($0) | Premium ($3.99/mes · $29.99/año) |
|---|:---:|:---:|
| **Biblioteca y seguimiento en las 7 categorías** | ✅ Ilimitado | ✅ Ilimitado |
| **Estadísticas de perfil** | Básicas (totales, notas, guías) | Completas + Juegos + Cross-Media + Año vs. Año |
| **Filtros y rangos de estadísticas** | Histórico + Categoría | + Cualquier año / Rango personalizado / Estado / Nota / Filtro por Guía |
| **Re-consumos** | Contador simple | Historial fechado en todas las categorías |
| **Obras destacadas (Favoritos)** | 1 por categoría (hasta 7) | Hasta 10 por categoría (hasta 70) |
| **Protección anti-spoilers** | — | En todas las categorías |
| **Guías cronológicas** | Hasta 2 públicas | Ilimitadas (públicas, privadas y no listadas) |
| **Personalización de interfaz** | Estándar | Color global, banner/fondo HD, orden libre e insignia |

---

## 🌐 Proveedores de Datos e Integraciones

- 🎬 **Películas**: [Trakt API](https://trakt.tv/) & [Fanart.tv](https://fanart.tv/)
- 📺 **Series y Anime**: [TVMaze](https://www.tvmaze.com/) & [AniList GraphQL](https://anilist.co/)
- 📚 **Libros**: [Open Library](https://openlibrary.org/) & [Inventaire / Wikidata](https://inventaire.io/)
- 💬 **Cómics**: [Metron API](https://metron.cloud/)
- 🌸 **Manga**: [AniList GraphQL](https://anilist.co/)
- 🎮 **Juegos**: [IGDB / Twitch](https://www.igdb.com/)
- 🎭 **GIFs, Stickers, Memes y Clips**: [KLIPY API](https://klipy.co/)
- 💳 **Pagos y Suscripciones**: [Dodo Payments](https://dodopayments.com/)
- 💌 **Correos Transaccionales**: [Resend](https://resend.com/)

---

## 📚 Documentación Técnica y Código

- 📖 **[Especificación Técnica y Catálogo de API REST](docs/TECHNICAL.md)**: Arquitectura, modelos, caché, optimizaciones de rendimiento, endpoints y guía de desarrollo local.
- 🎨 **[Documentación del Frontend (React + Vite)](frontend/README.md)**: Estructura del cliente, sistema de diseño, navegación móvil, estadísticas y utilidades.

---

<div align="center">
  <sub>Desarrollado con ❤️ para amantes del cine, las series, el anime, los libros, los cómics, el manga y los juegos.</sub><br>
  <sub>© 2026 Pathd (pathd.net). Todos los derechos reservados.</sub>
</div>
