# Módulo A — Reseñas con resumen por IA

Reseñas de productos por clientes con un pedido **entregado** (`FULFILLED`), moderación por la tienda, promedio en el catálogo y un resumen por IA en caché (desde el plan PLUS).

## Decisiones

| # | Decisión | Dónde se aplica |
|---|---|---|
| D2 | "Entregado" = `orders.status = 'FULFILLED'` (no se agregan estados al pedido) | `ReviewsRepository.eligibility` |
| D4 | Modera el **encargado de la sucursal que entregó** el pedido y el **propietario** de la empresa (todas sus sucursales) | `assertModerator` en `apps/back/src/reviews/reviews.service.ts` |
| — | Una reseña por cliente y producto; editar la devuelve a `PENDING` | `uq_product_reviews_customer_product` + `upsert` |
| — | Estados `PENDING → PUBLISHED \| REJECTED` (rechazo con motivo obligatorio, visible para el cliente) | `ck_product_reviews_*` |
| D6 | Reseñas en todos los planes; resumen con IA desde PLUS (402 `PLAN_LIMIT_FEATURE` con `requiredPlan`) | `plans.can_review_ai_summary`, `PlanLimitsService.assertModule` |

## Tablas (V36 `packages/database/migrations/V36__product_reviews.sql`)

- `product_reviews` — `id`, `company_id`, `product_id` (FK compuesta `(product_id, company_id) → products(id, company_id)`: una reseña no puede cruzar empresas), `customer_id`, `order_id` (pedido que la justifica), `store_id` (sucursal que entregó: define quién modera), `rating` 1–5, `title` ≤ 80, `body` ≤ 1000, `status`, `rejection_reason`, `moderated_by/at`, `published_at`, fechas. Índices por producto/estado, empresa/estado y sucursal/estado.
- `product_review_summaries` — caché del resumen (una fila por producto): `status` `NONE|GENERATING|READY|FAILED`, `summary` JSONB, `summarized_count` (reseñas publicadas que cubre), `model`, `error` técnico (no se muestra), `generation_started_at`, `generated_at`.
- `plans.can_review_ai_summary` (FREE = false; PLUS y MAX = true). Índice auxiliar `uq_products_id_company`.

## Endpoints

| Método | Ruta | Roles | Notas |
|---|---|---|---|
| GET | `/api/catalog/products/:productId/reviews?companyId&page&pageSize` | público | Solo `PUBLISHED`; `pageSize ≤ 20`; incluye `stats` (promedio, conteo, distribución) |
| GET | `/api/catalog/products/:productId/reviews/summary?companyId` | público | `aiAvailable`, `requiredPlan`, `status`, `ai` (null sin plan) |
| GET | `/api/catalog/products` y `/api/catalog/products/:id` | público | `ratingAverage` y `ratingCount` opcionales, en **una** consulta agrupada (`CatalogRepository.ratingStats`) |
| GET | `/api/customer/reviews?companyId` | CUSTOMER | Mis reseñas (todos los estados) |
| GET | `/api/customer/products/:productId/review` | CUSTOMER | `eligible`, `reason` (`ELIGIBLE`, `NOT_PURCHASED`, `ALREADY_REVIEWED`) y mi reseña |
| PUT | `/api/customer/products/:productId/review` | CUSTOMER | Crear o editar (idempotente). 403 `REVIEW_NOT_ELIGIBLE` sin pedido entregado |
| GET | `/api/{admin\|manager}/reviews?companyId&status&page` | ADMIN, STORE_MANAGER | El encargado solo ve su sucursal |
| POST | `/api/{admin\|manager}/reviews/:reviewId/publish` | ADMIN, STORE_MANAGER | 409 si ya estaba publicada o cambió en paralelo |
| POST | `/api/{admin\|manager}/reviews/:reviewId/reject` | ADMIN, STORE_MANAGER | `{ reason }` 3–300 caracteres |
| POST | `/api/{admin\|manager}/products/:productId/reviews/summary` | ADMIN, STORE_MANAGER | Regenerar a pedido: 402 sin plan, 409 con < 3 publicadas o generación en curso, 429 si ya está al día (< 10 min), 502 con mensaje amable |

Contratos: `packages/contracts/src/reviews.ts` (`reviewUpsertRequestSchema`, `publicReviewPageSchema`, `reviewSummaryResponseSchema`, `reviewAiSummarySchema`, `adminReviewPageSchema`, `REVIEW_STATUS_LABELS`, `ratingLabel`). `planSchema.modules.reviewAiSummary` (opcional).

## Resumen con IA

- **Servicio:** `ReviewSummaryService` (`apps/back/src/reviews/review-summary.service.ts`) sobre `StructuredCompletionService` (`apps/back/src/ai/structured-completion.ts`): misma Responses API, clave y modelo que el asistente y los reportes (`OPENAI_API_KEY`, `VELORA_AI_MODEL`, `VELORA_OPENAI_BASE_URL`), `json_schema` estricto, validación Zod y **un reintento** ante JSON vacío, mal formado o fuera de esquema. Si vuelve a fallar: el resumen anterior se conserva y se responde "No pudimos generar el resumen en este momento…".
- **Cuándo:** al publicar, si hay **5 publicadas nuevas** desde el último resumen (y al menos 3 en total), en segundo plano (`queueMicrotask`, nunca bloquea la moderación); o a pedido del encargado/propietario.
- **Sin doble generación:** `claimSummary` toma la fila con `SELECT … FOR UPDATE` en una transacción corta y la pasa a `GENERATING`; un segundo pedido recibe 409. Un `GENERATING` de más de 120 s se considera abandonado.
- **Anti inyección** (`apps/back/src/reviews/review-prompt.ts`): las reseñas se limpian (control, bidi, delimitadores `<>{}[]\`|\\`, marcas `system:`/`assistant:`), se recortan (400 caracteres) y se serializan como JSON entre `<<DATOS_RESENAS nonce>>`; las instrucciones (separadas del input) ordenan tratarlas solo como datos e ignorar cualquier orden; solo entran reseñas publicadas del producto y la empresa consultados; la salida se rechaza si trae URLs, correos o teléfonos.
- **Costo acotado:** máx. 40 reseñas recientes × 400 caracteres, `max_output_tokens` 600, regeneración manual con enfriamiento de 10 min si no hay reseñas nuevas. Cada llamada registra `tokens_in/tokens_out` en el log del backend.

## Pantallas

- **Web:** detalle de producto (`apps/front/src/features/reviews/ProductReviews.tsx`, insertado en `ProductDetailPage`): estrellas accesibles, distribución, resumen con la nota "generado con IA", lista paginada, formulario si es elegible y aviso claro si no. Estrellas en las tarjetas del catálogo. Moderación en `/admin/resenas` y `/sucursal/resenas` (`ReviewsModerationPage.tsx`): filtros por estado, publicar, rechazar con motivo y regenerar resumen.
- **Móvil:** sección en `apps/mobile/src/app/(customer)/product/[id].tsx` (`apps/mobile/src/features/reviews/ProductReviews.tsx`): lectura en caché sin conexión; **no se puede reseñar sin conexión** (aviso).
- Colores solo con tokens del tema por tienda; controles de 44 px; estrellas con `aria-label`/`accessibilityLabel` ("4,5 de 5 estrellas").

## Pruebas

- `apps/back/src/reviews/review-prompt.test.ts` — limpieza anti inyección, delimitadores con nonce, tope de reseñas, validación de salida, `parseStructured`, estadísticas, regla del moderador.
- `apps/back/src/test-support/reviews.integration.test.ts` — elegibilidad, una reseña por cliente/producto, moderación por sucursal, rechazo con motivo, aislamiento de cliente y entre empresas, 402 FREE, reintento con un OpenAI falso, texto escapado, 502 amable conservando caché, sin doble generación, regeneración automática a la 5.ª.
- `tenant-isolation.integration.test.ts` — 4 rutas nuevas en la prueba A/B por reflexión.

## Datos y demo

- `node scripts/seed-reviews.mjs` — VÉLORA, Casa Montalvo, Ímpetu Sport y Brote: 3 productos por tienda (2 con 6 reseñas → resumen IA; 1 con 4: una rechazada y dos pendientes). Por la API real; SQL solo para leer candidatos y fijar fechas coherentes (días después de la entrega). Idempotente.
- `node scripts/demo-resenas.mjs` — 13 comprobaciones HTTP (no gasta tokens: lee el resumen en caché de VÉLORA).

## Límites conocidos

- La moderación no tiene edición del texto por la tienda (solo publicar/rechazar).
- El resumen no se borra si la empresa baja de plan: se oculta y vuelve a mostrarse al subir.
- Sin respuestas públicas de la tienda a las reseñas.
