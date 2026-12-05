# Módulo C — Cupones y fidelización

Cupones por empresa (desde **PLUS**) y puntos de fidelización (solo **MAX**), con **un único punto de cálculo en el servidor** usado tanto por la cotización como por la creación del pedido.

## Decisiones

| # | Decisión | Dónde |
|---|---|---|
| D6 | Cupones desde PLUS; puntos solo MAX (402 `PLAN_LIMIT_FEATURE` con `requiredPlan`) | `plans.can_coupons`, `plans.can_loyalty_points`, `PlanLimitsService.assertModule` |
| D7 | El cupón y el descuento automático MAX **no se combinan: se aplica el mayor** (empate → automático, sin consumir el cupón). Los puntos canjeados **se suman** al ganador con tope del **30 % del subtotal** | `calculatePricing` (`apps/back/src/coupons/pricing-rules.ts`) |
| D8 | `expectedTotal` es opcional al crear el pedido, **obligatorio con cupón o puntos** (400 `EXPECTED_TOTAL_REQUIRED`); si cambió → 409 `TOTAL_CHANGED` con la cotización nueva en `details.quote` | `OrdersRepository.createOnline` |
| — | Redondeo único: 2 decimales, mitad hacia arriba (`roundMoney` en `packages/contracts/src/coupons.ts`, robusto ante el error binario, p. ej. 4,995 → 5,00). Total mínimo tras descuentos: 1 BOB (los pagos exigen monto > 0) | `MIN_ORDER_TOTAL` |
| — | Puntos ganados al pasar a `FULFILLED` sobre el **total pagado** (`floor(total / tasa)`), idempotentes por pedido; **nunca se revierten**. Al cancelar antes de entregar se devuelven los puntos **canjeados** y el uso del cupón | `earnOrderPoints`, `releaseOrderDiscounts` (`apps/back/src/coupons/order-discounts.ts`) |
| — | Sin conexión no hay cupones ni puntos: la sincronización los rechaza con 422 `OFFLINE_DISCOUNT_NOT_ALLOWED` | `OrdersService.syncOffline` |
| — | Configuración por empresa: por defecto 1 punto cada **10 BOB** y 1 punto = **0,10 BOB** | `companies.loyalty_earn_per_amount`, `companies.loyalty_point_value` |

## Tablas (V38 `packages/database/migrations/V38__coupons_and_loyalty.sql`)

- `coupons` — `company_id`, `code` (único por empresa sin distinguir mayúsculas: `uq_coupons_company_code`), `kind` `PERCENT|FIXED`, `value` (PERCENT ≤ 100), `max_discount`, `min_subtotal`, `starts_at`, `ends_at`, `max_uses`, `max_uses_per_customer`, `uses_count` (≤ `max_uses` por CHECK), `active`.
- `coupon_redemptions` — un canje por pedido (`uq_coupon_redemptions_order`), `amount`, `status` `APPLIED → RELEASED`.
- `loyalty_accounts` — saldo por (empresa, cliente), `CHECK (balance >= 0)`.
- `loyalty_ledger` — `EARN` (+), `REDEEM` (−), `RETURN` (+); **un movimiento de cada tipo por pedido** (`uq_loyalty_ledger_order_kind`).
- `orders` — lo aplicado para auditoría: `coupon_id`, `coupon_code`, `coupon_discount`, `points_redeemed`, `points_discount`. `discount_amount` sigue siendo el descuento **total** (la parte automática = el resto), así POS y pedidos sincronizados no cambian. CHECK `coupon_discount + points_discount ≤ discount_amount`.
- `plans.can_coupons` (PLUS, MAX) y `plans.can_loyalty_points` (MAX).

## Interacción con el checkout y los pagos

1. **Cotización** `POST /api/customer/checkout/quote` → `OrderPricingService.price(db, …, lock=false)` sobre la bolsa activa.
2. **Creación** `POST /api/customer/orders` → la MISMA función con `lock=true`, **antes** de bloquear stock: orden fijo **cupón (`FOR UPDATE`) → cuenta de puntos (`FOR UPDATE`) → stock**. Luego se inserta el pedido con lo aplicado y, en la misma transacción, `recordOrderDiscounts` consume el uso (`update … where uses_count < max_uses`) y descuenta los puntos (`update … where balance >= puntos`). El último uso de un cupón lo gana un solo pedido (probado con dos pedidos simultáneos).
3. **Pagos**: Stripe, QR y transferencia usan `order.total` (ya cotizado); no hay forma de cobrar otro monto.
4. **Webhook de Stripe de pedidos**: `checkout.session.completed` y `async_payment_succeeded` comparan `amount_total` y `currency` del evento firmado con el pago del pedido (`StripeCharged` en `payments.repository.ts`, `StripeWebhookService.charged`). Si no coinciden, el pago pasa a **`PENDING_REVIEW`** con el detalle en `payment_status_history` (no a `PAID`); si el evento no trae monto, se mantiene el comportamiento anterior (no rompe pedidos existentes).
5. **Cancelación** (antes de `FULFILLED`): `releaseOrderDiscounts` en la transacción de `OrdersRepository.cancel`. **Entrega**: `earnOrderPoints` en la transacción de `OrderOperationsRepository.fulfill` (también cuando entrega el repartidor del módulo B).

## Endpoints

| Método | Ruta | Roles | Notas |
|---|---|---|---|
| GET | `/api/admin/coupons?companyId` | ADMIN | Con estado (`ACTIVE`, `SCHEDULED`, `EXPIRED`, `EXHAUSTED`, `INACTIVE`) y descuento otorgado |
| POST | `/api/admin/coupons` | ADMIN | PLUS+; 409 si el código existe |
| PATCH | `/api/admin/coupons/:couponId` | ADMIN | `{active?, endsAt?, maxUses?}` (máximo ≥ usos) |
| GET | `/api/admin/coupons/:couponId/redemptions` | ADMIN | Usos (aplicados y devueltos) |
| GET / PUT | `/api/admin/loyalty/settings` | ADMIN | Tasa y valor del punto (PUT: MAX) |
| POST | `/api/customer/checkout/quote` | CUSTOMER | `{companyId, couponCode?, pointsToRedeem?}` → desglose completo |
| GET | `/api/customer/loyalty?companyId` | CUSTOMER | Saldo, valor y movimientos |
| POST | `/api/customer/orders` | CUSTOMER | + `couponCode?`, `pointsToRedeem?`, `expectedTotal?` (opcionales; compatibles con clientes anteriores) |

Contratos: `packages/contracts/src/coupons.ts` y `orders.ts` (campos opcionales nuevos en `createOrderRequestSchema` y `orderResponseSchema`).

## Pantallas

- **Web:** checkout con cupón, canje de puntos y desglose desde la cotización (`features/coupons/CheckoutPricing.tsx`, `useCheckoutPricing.ts`); ante `TOTAL_CHANGED` se vuelve a cotizar. `/admin/cupones` (crear, activar/desactivar, ver usos y configurar puntos). `/mis-puntos` (saldo y movimientos).
- **Móvil:** checkout con `PricingCard` (la estimación local se retiró del checkout; el aviso del carrito ya no muestra montos calculados en el teléfono) y saldo en "Mi cuenta" (`LoyaltyCard`). Con cupón o puntos no se guarda el pedido sin conexión.

## Reportes

Capa semántica: medidas `COUPON_DISCOUNT` (descuento por cupones, mismo reparto que `DISCOUNT`) y `COUPON_ORDERS` (pedidos pagados con cupón) en `semantic-layer.ts` y `REPORT_MEASURES`.

## Pruebas

- `apps/back/src/coupons/pricing-rules.test.ts` — redondeo, mayor entre automático y cupón, topes, mínimo, puntos 30 %, cupón inválido.
- `apps/back/src/test-support/coupons.integration.test.ts` — 402 FREE, código único, solo propietario, cotización = creación, `EXPECTED_TOTAL_REQUIRED`/`TOTAL_CHANGED`, uso por cliente, cancelación devuelve uso y puntos, **concurrencia del último uso**, puntos al entregar (una vez), canje con tope, PLUS sin puntos, offline 422, **webhook con monto o moneda distintos → `PENDING_REVIEW`** e iguales → `PAID`.
- `tenant-isolation.integration.test.ts` — 6 rutas nuevas en la prueba A/B.

## Datos y demo

- `node scripts/seed-coupons.mjs` — 4 cupones por tienda (uno vencido) y 3 compras reales entregadas por tienda que generan puntos (con un canje de BIENVENIDA10 donde gana al automático). Idempotente.
- `node scripts/demo-cupones.mjs` — 15 comprobaciones HTTP.

## Límites conocidos

- Un pago en `PENDING_REVIEW` se resuelve fuera del sistema (panel de Stripe / reembolso); no hay pantalla de revisión.
- Los cupones aplican a pedidos en línea; el POS no los usa.
