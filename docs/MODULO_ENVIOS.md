# Módulo B — Seguimiento de envíos y repartidor

Pedidos con entrega a domicilio (`DELIVERY`) asignados por la tienda a un **repartidor** (rol `COURIER`, "Repartidor" en pantalla), con línea de tiempo, código de entrega que ve el cliente y cobro contra entrega al entregar. Desde el plan **PLUS**.

## Decisiones

| # | Decisión | Dónde |
|---|---|---|
| D1 | Rol `COURIER` (texto "Repartidor"). Un correo, un rol (`app_users.email` único). Ligado a **una** sucursal, como el encargado | V37 `ck_app_users_role`, `ck_store_manager_requires_store`; `TenantScopeService.resolve` |
| — | No se agregan estados al pedido: el seguimiento vive en `delivery_assignments`/`delivery_events`; `DELIVERED` pasa el pedido a `FULFILLED` por el servicio existente | `OrderOperationsRepository.fulfill(actor, orderId, afterFulfill)` |
| D3 | **Contra entrega:** al confirmar con el código, el repartidor registra el cobro con `PaymentsRepository.confirm` (mismo camino y auditoría `payment_status_history` que la confirmación del encargado). Para asignar, el pedido debe tener un pago `PAID` **o** un `COD` pendiente. No cambió ningún contrato de pago: solo `requireStoreAccess` de pagos y pedidos acepta al `COURIER` de la **misma sucursal**, y las rutas HTTP de pagos siguen limitadas a ADMIN/STORE_MANAGER | `DeliveryService.deliver` |
| D5 | Notificaciones dentro de la app derivadas de `delivery_events` (sin tabla nueva); push solo si Firebase está configurado | `GET /api/customer/notifications`, `CustomerPushService.deliveryUpdated` |
| D6 | Desde PLUS: 402 `PLAN_LIMIT_FEATURE` al registrar repartidores o asignar. Si la empresa baja de plan, las entregas en curso se pueden terminar | `PlanLimitsService.assertModule("DELIVERY_TRACKING")` |

## Tablas (V37 `packages/database/migrations/V37__delivery_tracking.sql`)

- `delivery_assignments` — `order_id`, `company_id`, `store_id`, `courier_id`, `assigned_by`, `status` (`ASSIGNED`, `PICKED_UP`, `ON_THE_WAY`, `DELIVERED`, `FAILED`, `REASSIGNED`), `active`, `code_attempts`, `failure_reason`, `closed_at`. **Un repartidor activo por pedido**: índice único parcial `uq_delivery_assignments_active_order (order_id) WHERE active`. `FAILED` exige motivo.
- `delivery_events` — línea de tiempo: `event_type` (`ASSIGNED`, `PICKED_UP`, `ON_THE_WAY`, `DELIVERED`, `FAILED`), `actor_id` (autor), `note`, `occurred_at` (hora).
- `plans.can_delivery_tracking` (PLUS y MAX).

### Código de entrega

No se guarda: `HMAC-SHA256(sha256("velora-delivery-code:v1:" + VELORA_JWT_SECRET), assignmentId) mod 10⁶` (`apps/back/src/delivery/delivery-code.ts`). Se compara en tiempo constante; **5 intentos fallidos** bloquean la asignación (423 `DELIVERY_CODE_LOCKED`) y la tienda debe reasignar (otra asignación → otro código). Solo lo ve el **cliente dueño** mientras la entrega está en curso; ni el encargado ni el repartidor lo reciben.

## Transiciones

```
(sin asignación) ──asignar──▶ ASSIGNED ──repartidor──▶ PICKED_UP ──▶ ON_THE_WAY ──código OK──▶ DELIVERED (pedido FULFILLED)
ASSIGNED | PICKED_UP | ON_THE_WAY ──"No se pudo entregar" + motivo──▶ FAILED  (el pedido vuelve a ser asignable)
cualquier activa ──el encargado reasigna──▶ REASSIGNED + nueva ASSIGNED
```
El cliente no puede cancelar un pedido que ya salió (`PICKED_UP`/`ON_THE_WAY`: 409 "El pedido ya salió con el repartidor"); si solo estaba asignado, la asignación se cierra como `FAILED` en la misma transacción (`OrdersRepository.cancel`).

## Endpoints

| Método | Ruta | Roles | Notas |
|---|---|---|---|
| GET | `/api/{admin\|manager}/couriers?companyId` | ADMIN, STORE_MANAGER | El encargado ve solo su sucursal |
| POST | `/api/{admin\|manager}/couriers` | ADMIN, STORE_MANAGER | `{companyId, storeId, firstName, lastName, email, password?}`; sin `password` se genera una segura (12 caracteres) y se devuelve **una vez**. 409 si el correo existe. Encargado: solo su sucursal |
| GET | `/api/{admin\|manager}/orders/:orderId/delivery` | ADMIN, STORE_MANAGER | Seguimiento (sin código) |
| PUT | `/api/{admin\|manager}/orders/:orderId/delivery` | ADMIN, STORE_MANAGER | Asignar/reasignar `{courierId}`; solo `DELIVERY` + `RESERVED` + pago válido; repartidor activo de la misma sucursal |
| GET | `/api/courier/deliveries` | COURIER | Activas y cerradas de los últimos 7 días |
| GET | `/api/courier/deliveries/:assignmentId` | COURIER | Dirección, teléfono, total, método y estado del pago, eventos |
| POST | `/api/courier/deliveries/:assignmentId/status` | COURIER | `{status: PICKED_UP \| ON_THE_WAY}` o `{status: FAILED, reason}` |
| POST | `/api/courier/deliveries/:assignmentId/deliver` | COURIER | `{code}`: 422 `DELIVERY_CODE_INVALID` (con `attemptsLeft`), 423 bloqueado |
| GET | `/api/courier/company` | COURIER | Empresa y marca de su sucursal (tema en el móvil) |
| GET | `/api/customer/orders/:orderId/delivery` | CUSTOMER | Línea de tiempo y código, solo de sus pedidos (otro → 404) |
| GET | `/api/customer/notifications` | CUSTOMER | Novedades de envíos (30 días) derivadas de los eventos |

Contratos: `packages/contracts/src/delivery.ts` (`createCourierRequestSchema`, `assignCourierRequestSchema`, `courierStatusRequestSchema`, `deliverRequestSchema`, `deliveryTrackingSchema`, `courierDeliverySchema`, `customerNotificationSchema`, `DELIVERY_STATUS_LABELS`, `COURIER_NEXT_STATUS`). `userRoleSchema` incluye `COURIER`; `navigation.ts`: área web `/repartidor`, `homePathForRole("COURIER") = "/repartidor"`, `mobileHomePath → "/deliveries"`, `mobileGroupForRole → "courier"`.

## Pantallas

- **Web:** asignación y línea de tiempo en cada pedido a domicilio de `/admin/pedidos` y `/sucursal/pedidos` (`DeliveryPanel`); gestión en `/admin/repartidores` y `/sucursal/repartidores` (`CouriersPage`); seguimiento y código en "Mis pedidos" (`CustomerDeliveryTracking`); botón "Novedades" con contador en la barra del cliente (`DeliveryNotifications`, "visto" en `localStorage`); área del repartidor `/repartidor` (`CourierShell` + `CourierHomePage`).
- **Móvil:** grupo `apps/mobile/src/app/(courier)/` — `deliveries.tsx` (lista) y `delivery/[id].tsx` (detalle con llamada, botones de estado, código y "No se pudo entregar"). Tema por tienda con la empresa de su sucursal (`useCourierCompany`). **Sin conexión: solo lectura** (copia en caché; botones deshabilitados). Línea de tiempo y código del cliente en `(customer)/orders.tsx`.

## Pruebas

- `apps/back/src/delivery/delivery-code.test.ts` — código HMAC estable y en tiempo constante, contraseña inicial, alcance operativo.
- `apps/back/src/test-support/delivery.integration.test.ts` — 402 FREE; alta por propietario/encargado (contraseña generada usable); asignación solo DELIVERY con pago válido y repartidor de la sucursal; aislamiento (otro repartidor, otra sucursal, otra empresa, otro cliente → 404; repartidor a rutas de gestión → 403); estados en orden; código errado e intentos; código correcto → COD `PAID` auditado con el repartidor y pedido `FULFILLED`; notificaciones; `FAILED` deja asignable; bloqueo a los 5 intentos; índice único de asignación activa.
- `tenant-isolation.integration.test.ts` — 4 rutas nuevas en la prueba A/B. `navigation.test.ts` — rol COURIER.

## Datos y demo

- `node scripts/seed-delivery.mjs` — un repartidor por tienda (VÉLORA, Casa Montalvo, Ímpetu Sport, Brote) y 3 entregas de ejemplo por tienda (asignada, en camino y entregada con el código real). Idempotente. En VÉLORA la tercera quedó "En camino" porque su cliente no es sintético (no hay contraseña para leer su código).
- `node scripts/demo-envios.mjs` — 14 comprobaciones HTTP.

## Límites conocidos

- Sin geolocalización ni mapa; sin desactivar repartidores desde la UI (se puede por BD).
- Sin cambio obligatorio de contraseña al primer ingreso: ese mecanismo **no existe** en el proyecto (verificado); la contraseña inicial generada se muestra una sola vez.
- La web del repartidor es un complemento; la herramienta principal es la app móvil.
