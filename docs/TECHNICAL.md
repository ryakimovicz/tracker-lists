# Pathd - Especificación Técnica & Referencia de API ⚡

Documento de referencia para desarrolladores, arquitectura del sistema y catálogo de endpoints REST de **Pathd (v0.14.3)**.

---

## 🏗️ Arquitectura y Stack Tecnológico

### Backend
- **Framework**: FastAPI (Python 3.11+)
- **Base de Datos y ORM**: PostgreSQL gestionado en **Railway** (producción) / SQLite en modo WAL (desarrollo local) vía SQLAlchemy (`pool_size=10`, `max_overflow=20`, `pool_pre_ping=True`, `pool_recycle=240`).
- **Migraciones y Esquema**: Alembic (`alembic/` y `alembic.ini`) + registro completo de modelos (`import app.models`) y migraciones incrementales seguras en el arranque (`app/main.py`).
- **Autenticación & Criptografía**: OAuth2 Password Bearer con JWT, hash `bcrypt` (`gensalt()`), rotación de refresh tokens en cookies `HttpOnly`/`SameSite=Lax`/`Secure` en producción y Google OAuth2.
- **Monitoreo & Observabilidad**: Sentry (`sentry-sdk`) para excepciones y rendimiento en producción, monitor periódico de salud de APIs externas (`app/services/api_health_monitor.py`) con alertas por correo al administrador + `GET /health` monitorizado 24/7.
- **Resiliencia & Rate Limiting**:
  - Patrón **Circuit Breaker** (`app/core/circuit_breaker.py`) por servicio externo (Trakt, TVMaze, AniList, IGDB, Open Library, Inventaire, Metron, Fanart.tv).
  - **Rate Limiter de TVMaze sin bloqueo de hilo** (`app/services/tvmaze.py`): cálculo de ventana deslizante (`18 req / 10s`) fuera del `Lock` con *fast-fail* para evitar convoys de hilos, uso de `?embed=seasons` en `get_series_detail` y conservación de títulos originales (manteniendo búsqueda por AKAs).
  - **Propagación de límites al cliente**: headers `X-Category-Rate-Limited`, `X-Categories-Rate-Limited`, `X-Category-Rate-Limit-Reset` y `X-Category-Rate-Limit-Reason`.
  - **Protección anti-abuso**: `slowapi` por IP en endpoints sensibles (búsqueda: `60/min`, login: `10/min`, registro: `5/min`, recuperación: `5/min`, Google auth: `15/min`).
- **Estadísticas y Caché de Metadatos Compartida**:
  - Tabla `media_metadata_cache` (`app/models/media_metadata.py`) + enriquecimiento por lotes en segundo plano (`app/services/stats_metadata.py`) para duración, episodios, páginas, géneros, estudios, autores, editoriales y plataformas.
  - Motor de estadísticas por plan (`app/services/profile_stats.py`) con consultas SQL en lote, filtros por rango de fecha / categoría / estado / calificación mínima / guía, comparativa año contra año y toggle de re-consumos (preparado para Recap anual).
- **Optimización de Consultas & Batching**:
  - `GET /api/v1/library/` consolidado a consultas SQL en lote (**0 llamadas HTTP externas**), reduciendo la latencia de bibliotecas grandes (250+ obras) de decenas de segundos a ~50 ms.
  - `POST /api/v1/lists/batch-items`: hidrata en **1 sola petición** (3 queries SQL) todas las listas de seguimiento activas + `completed_external_ids` desde `ItemProgress`.
  - `POST /api/v1/search/series/batch-episodes`: obtiene episodios de hasta 30 series/animes activos en paralelo en una sola petición.
- **Búsqueda Multilingüe Automática**:
  - `app/services/translation.py` (`translate_query_to_english_if_needed`) + caché en BD para detectar automáticamente consultas fuera del inglés y combinar resultados originales y traducidos.
  - `rank_search_results` puntúa tanto `title` como `original_title` y variaciones traducidas.
- **Capa de Conocimiento Abierto & Tendencias**:
  - **Wikimedia Pageviews**, **Wikidata / Inventaire (CC0)**, **Wikimedia Commons** y **Wikipedia** como fuentes complementarias de tendencias y metadatos abiertos.
- **SEO / GEO / AEO**:
  - `app/api/v1/seo.py` expone `GET /api/v1/sitemap.xml` dinámico con rutas estáticas, guías públicas y perfiles públicos.
  - `robots.txt`, `llms.txt` y `llms-full.txt` en `frontend/public/` con cobertura de seguimiento por categoría individual o cualquier combinación, catálogo completo de funcionalidades sociales/comunitarias (guías, extensiones, valoraciones, reseñas, comentarios KLIPY, feed social, favoritos, estadísticas, privacidad, notificaciones, importación, tema claro/oscuro, ES/EN y traducción) y detalle **Free vs. Premium**.
  - `frontend/src/hooks/useDocumentMeta.ts` y `frontend/index.html` con metadatos dinámicos por ruta, Open Graph, Twitter Cards y **JSON-LD**.
  - **Cloudflare Pages Functions** (`frontend/functions/_seo.ts`) para inyección de metadatos Open Graph / SEO en el edge en `/guide/[id]`, `/item/[type]/[id]`, `/post/[id]` y `/user/[username]`.
- **Arte Oficial de `Pathd`**:
  - `app/main.py` aplica automáticamente al iniciar los assets estáticos SVG propios de `Pathd` (`/icon-512.png`, `/pathd-profile-banner.svg` y `/pathd-profile-bg.svg`) si la cuenta existe y no los tiene asignados.
- **Email & Pagos**:
  - **Resend API** (`noreply@pathd.net`) con plantillas bilingües (ES/EN) despachadas vía `BackgroundTasks`.
  - **Dodo Payments** (`app/api/v1/payments.py`) para el plan **Premium** mensual/anual (Checkout, Customer Portal y Webhooks).
- **Integración Continua (CI)**: GitHub Actions con `pytest` y validación de migraciones Alembic.

### Frontend
- **Framework**: React 19 + TypeScript + Vite
- **Cliente HTTP**: Axios (`timeout: 20000`, refresh JWT automático, `Accept-Language`).
- **Sistema de Diseño**: Vanilla CSS modular (**Solar Amber `#f59e0b`**, **Deep Cinema Charcoal `#090d16`**, tema claro WCAG AA), tipografía **Plus Jakarta Sans** + **DM Sans**, skeletons animados y 7 colores temáticos de categoría (*movie, series, anime, book, comic, manga, game*).
- **Navegación & Experiencia Móvil**:
  - `MainTabsKeeper.tsx` (cambio instantáneo entre Inicio, Social, Guías, Explorar y Perfil).
  - `SwipeViewPager.tsx` (ventana física de 3 slides, máximo 1 pestaña por gesto).
  - `useHideOnScroll.ts` (seguimiento táctil real para evitar rebotes de barras al scrollear en móviles lentos).
  - `ItemRouteModal.tsx` con apertura inmediata (0 ms) desde tarjetas/estantería y saneamiento automático de estado de usuario ajeno en `ItemDetailsModal.tsx`.
  - `KlipyPicker.tsx` para GIFs, Stickers, Memes y Clips de Audio en reseñas y comentarios.
  - `useDocumentMeta.ts` para metadatos dinámicos por página y `sw.js` (*Network-First*) para PWA.

### Infraestructura de Despliegue
- **Frontend SPA**: [Cloudflare Pages](https://pages.cloudflare.com/) (Auto-deploy desde `main` / `dev` + Pages Functions en `frontend/functions/` para SEO/OG en el edge).
- **Backend API**: [Railway](https://railway.com/) (FastAPI / Uvicorn en `https://api.pathd.net`).
- **Base de Datos**: **PostgreSQL en Railway** (producción) / SQLite local (desarrollo).
- **DNS & SSL**: [Cloudflare](https://cloudflare.com/) (`pathd.net` y `api.pathd.net`).
- **Correos**: [Resend](https://resend.com/) (`noreply@pathd.net`).
- **Monitorización**: [UptimeRobot](https://uptimerobot.com/) (`GET /health`) y **Sentry**.

---

## ⚡ Referencia de la API REST

### Health Check & SEO
| Método | Ruta | Descripción |
|---|---|---|
| `GET`, `HEAD`, `POST`, `OPTIONS` | `/health`, `/api/v1/health` | Estado 24/7 del servicio (`200 OK`) |
| `GET` | `/api/v1/sitemap.xml` | Sitemap XML dinámico (rutas principales, guías públicas y perfiles públicos) |

### Autenticación (`/api/v1/auth`)
| Método | Ruta | Descripción |
|---|---|---|
| `POST` | `/register` | Registro de cuenta y correo de verificación (`5/min`) |
| `GET` | `/verify-email?token={token}` | Confirmación de correo y auto-login con cookie segura |
| `POST` | `/resend-verification` | Reenviar correo de confirmación (`5/min`) |
| `POST` | `/login` | Inicio de sesión (`10/min`, refresh token `HttpOnly`/`Secure`) |
| `POST` | `/refresh` | Renovación y rotación atómica de sesión |
| `POST` | `/logout` | Cierre de sesión y revocación de tokens |
| `POST` | `/forgot-password` | Envío de enlace de recuperación anti-enumeración (`5/min`) |
| `POST` | `/reset-password` | Validación de token y cambio de contraseña (`10/min`) |
| `POST` | `/google` | Autenticación/registro con Google OAuth2 (`15/min`) |

### Usuarios y Estadísticas (`/api/v1/users`)
| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/me` | Perfil del usuario autenticado y plan efectivo |
| `PUT` | `/me/username`, `/me/password`, `/me/avatar` | Gestión básica de perfil y seguridad |
| `PUT` | `/me/banner`, `/me/background`, `/me/color`, `/me/category-order` | Personalización de interfaz y orden de categorías (según plan) |
| `DELETE` | `/me` | Eliminación definitiva de la cuenta |
| `GET` | `/me/activity` | Historial de actividad personal con agrupación de 24h |
| `GET` | `/me/up-next` | Próximos ítems pendientes en guías seguidas |
| `GET` | `/me/feed/guides-updates`, `/me/feed/following-updates` | Actualizaciones recientes de guías y usuarios seguidos |
| `POST` | `/me/progress/bulk-check` | Verificación en lote de progreso (`ItemProgress`) por `external_id` |
| `GET` | `/profile/{id_or_username}` | Perfil público de un usuario |
| `POST` | `/{user_id}/report` | Reportar el perfil de otro usuario (`UserReport`) |
| `GET` | `/{user_id}/stats` | Estadísticas de perfil según plan del dueño del perfil (`range`, `year`, `date_from`, `date_to`, `category`, `status`, `min_rating`, `guide_id`, `include_reconsumptions`) |
| `GET` | `/{user_id}/activity` | Historial de actividad pública de un usuario |
| `GET` | `/search?q={query}` | Búsqueda de usuarios por nombre |

### Búsqueda y Exploración (`/api/v1/search`)
| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/?q={query}&type={type}` | Búsqueda por categoría con traducción automática, ranking por título/original y caché TTL (`60/min`) |
| `GET` | `/all?q={query}` | Búsqueda global unificada en las 7 categorías, usuarios y guías |
| `GET` | `/lookup?item_type={t}&external_id={id}` | Resolución de metadatos por ID externo (deep-linking) |
| `GET` | `/explore/tabs` | Novedades, Tendencias multimedia y Guías destacadas |
| `GET` | `/series/{id}` | Detalle de serie/anime (TVMaze con `?embed=seasons` o AniList) |
| `GET` | `/series/{id}/episodes` | Episodios estructurados por temporada |
| `POST` | `/series/batch-episodes` | Episodios de hasta 30 series/animes en paralelo en 1 petición |
| `GET` | `/movies/{movie_id}` | Detalle de película (Trakt / Fanart) |
| `GET` | `/game/{game_id}/relations` | Colecciones, ediciones, DLCs y expansiones (IGDB) |
| `GET` | `/comic/volume/{vol_id}`, `/comic/volume/{vol_id}/issues`, `/comic/issue/{issue_id}` | Metadatos y números de cómics (Metron) |
| `GET` | `/manga/{manga_id}/relations` | Precuelas, secuelas y spin-offs de manga (AniList) |

### Estantería Personal (`/api/v1/library`)
| Método | Ruta | Descripción |
|---|---|---|
| `POST` | `/` | Añadir obra a la estantería (con persistencia de `release_date`) |
| `GET` | `/` | Obtener estantería completa mediante consultas SQL en lote (0 llamadas externas) |
| `GET` | `/shelf` | Listado ligero ultrarrápido para indexación $O(1)$ en Explorar y modales |
| `GET` | `/export?format=json\|csv` | Exportar estantería completa en JSON (con guías propias) o CSV |
| `PUT` | `/{library_item_id}` | Actualizar estado, tiempo, páginas/capítulos, fecha, favorito o badge 100% |
| `PUT` | `/favorites/reorder` | Persistir orden Drag & Drop de destacados (`favorite_order`) |
| `DELETE` | `/{library_item_id}` | Eliminar obra de la estantería |
| `POST` | `/{library_item_id}/mark-consumed` | Registrar nuevo re-consumo |
| `GET` | `/{library_item_id}/consumption-history` | Historial cronológico de fechas de consumo (Premium) |
| `DELETE` | `/{library_item_id}/consumption-history/latest` | Desmarcar último consumo |
| `POST` | `/report-media` | Reportar una obra del catálogo |

### Guías Cronológicas y Listas de Seguimiento (`/api/v1/lists`)
| Método | Ruta | Descripción |
|---|---|---|
| `GET`, `POST` | `/` | Listar y crear guías cronológicas |
| `GET`, `PUT`, `DELETE` | `/{list_id}` | Ver detalle con progreso, editar o eliminar guía |
| `POST` | `/batch-items` | Obtener en lote ítems + progreso de múltiples listas de seguimiento + `completed_external_ids` en 3 queries SQL |
| `POST`, `DELETE` | `/{list_id}/save` | Seguir o dejar de seguir una guía |
| `POST`, `PUT`, `DELETE` | `/{list_id}/items`, `/{list_id}/items/{item_id}` | Gestión de ítems de la guía |
| `POST` | `/{list_id}/items/tv-import` | Importar temporada completa de una serie |
| `POST` | `/{list_id}/toggle-series-episode` | Marcar/desmarcar episodio individual (idempotente con `action=complete` / `mark_again`) |
| `POST` | `/{list_id}/bulk-toggle-season` | Marcar o desmarcar una temporada completa |
| `POST` | `/{list_id}/bulk-toggle-all-seasons` | Marcar o desmarcar todos los episodios según alcance (`seasons_only`, `seasons_and_specials`, `extras_only`, `all`) |
| `POST` | `/{list_id}/bulk-toggle-episodes` | Marcar un conjunto específico de episodios/números (ej. anteriores consecutivos) |
| `POST` | `/{list_id}/items/bulk-toggle`, `/{list_id}/sections/bulk-action` | Acciones masivas en guías |
| `POST` | `/items/{item_id}/toggle`, `/items/{item_id}/toggle-skip` | Marcar ítem de guía como completado o saltado |
| `GET` | `/explore`, `/items/lookup`, `/db/search` | Exploración y búsqueda de guías públicas |

### Extensiones de Guías (`/api/v1/additions`)
| Método | Ruta | Descripción |
|---|---|---|
| `POST` | `/lists/{list_id}/additions` | Crear extensión comunitaria sobre una guía |
| `POST` | `/additions/{addition_id}/items` | Añadir ítems a una extensión |
| `GET` | `/lists/{list_id}/additions/community` | Listar extensiones públicas de una guía |
| `POST`, `DELETE` | `/additions/{addition_id}/adopt` | Adoptar o desadoptar una extensión |
| `POST` | `/additions/{addition_id}/vote` | Votar una extensión |
| `GET`, `POST` | `/additions/{addition_id}/comments` | Comentarios de una extensión |
| `POST` | `/items/additions/{addition_item_id}/toggle`, `.../toggle-skip` | Seguimiento de ítems dentro de extensiones |

### Social, Reseñas y Notificaciones
- **Social (`/api/v1/social`)**: seguimiento de usuarios (`/users/{id}/follow`, `followers`, `following`), feeds (`/feed/following`, `/feed/discover`, `/feed/reviews`, `/feed/me`, `/users/feed/activity`, `/lists/feed/social`), votos/comentarios/reportes en guías y publicaciones de actividad (`/activity/{id}/like`, `/comments`).
- **Reseñas (`/api/v1/reviews`)**: publicar/editar/consultar reseñas con medias estrellas y KLIPY (`/{item_type}/{external_id}`), votos (`/{review_id}/vote`), reportes (`/{review_id}/report`) y reporte desde eventos de Social (`POST /report-by-item`).
- **Notificaciones (`/api/v1/notifications`)**: listado de notificaciones, conteo de no leídas, marcado como leídas y suscripción Web Push / VAPID (`pushNotifications.ts` + `MobilePushPrompt.tsx`).

### Importación de Bibliotecas (`/api/v1/import`)
Importación de obras desde plataformas externas (`app/api/v1/imports.py`) con procesamiento en segundo plano y consulta de progreso (`GET /api/v1/import/jobs/latest`).

### Traducción (`/api/v1/translate`)
| Método | Ruta | Descripción |
|---|---|---|
| `POST` | `/` | Traduce sinopsis o reseñas bajo demanda al idioma local (con caché en BD) |
| `POST` | `/query` | Detecta idioma y traduce consultas de búsqueda al inglés si corresponde (usado en estantería y buscadores) |

### Suscripciones y Pagos (`/api/v1/payments`)
| Método | Ruta | Descripción |
|---|---|---|
| `POST` | `/create-checkout-session` | Inicia checkout de Dodo Payments para el plan **Premium** (mensual o anual) |
| `POST` | `/create-portal-session` | Abre portal de gestión de suscripción y facturación |
| `POST` | `/cancel-subscription` | Cancela renovación automática |
| `POST` | `/webhook` | Webhook de Dodo Payments para altas, cambios de plan, renovaciones y cancelaciones |

### Administración (`/api/v1/admin`)
Gestión de métricas globales (`/stats`), usuarios (`/users`, cambio de ID, VIP, otorgar/cancelar plan, suspensión, advertencias, baneo), moderación de reportes (`/reports`, `GET/DELETE /reports/users`) y listas negras de obras y franquicias (`/media/ban`, `/franchises/ban`, aplicadas también en búsquedas de imágenes de perfil, portada y fondo de usuarios y guías).

---

## 🛠️ Instalación y Configuración para Desarrollo

### Backend

```bash
# 1. Crear entorno virtual
python -m venv venv
venv\Scripts\activate      # Windows
# source venv/bin/activate   # Linux / macOS

# 2. Instalar dependencias
pip install -r requirements.txt

# 3. Configurar variables de entorno
cp .env.example .env

# 4. Aplicar migraciones de base de datos
alembic upgrade head

# 5. Levantar el servidor de desarrollo
uvicorn app.main:app --reload
```

### Frontend

```bash
cd frontend
npm install
npm run dev       # Servidor de desarrollo con HMR (proxy /api -> localhost:8000)
npx tsc -b        # Verificación estricta de tipos
npm run build     # Build de producción
```
