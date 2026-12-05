# Casos de uso de los módulos extra (CU51 – CU66)

Formato listo para el documento ICONIX: actor, flujo principal, flujos alternos, pantalla y pruebas que lo verifican. Rutas reales del repositorio. Numeración a partir de CU51 (el catálogo CU1–CU50 vive fuera del repositorio).

Abreviaturas de pruebas: **INT-A** `apps/back/src/test-support/reviews.integration.test.ts`, **INT-B** `delivery.integration.test.ts`, **INT-C** `coupons.integration.test.ts`, **AB** `tenant-isolation.integration.test.ts`, **U-A** `apps/back/src/reviews/review-prompt.test.ts`, **U-B** `apps/back/src/delivery/delivery-code.test.ts`, **U-C** `apps/back/src/coupons/pricing-rules.test.ts`, **NAV** `packages/contracts/src/navigation.test.ts`; demos `scripts/demo-resenas.mjs` (DA), `demo-envios.mjs` (DB), `demo-cupones.mjs` (DC).

---

## Módulo A — Reseñas con resumen por IA

### CU51 · Calificar y reseñar un producto comprado
- **Actor:** Cliente.
- **Flujo principal:** 1) Abre el detalle del producto. 2) El sistema verifica que tiene un pedido `FULFILLED` de esa empresa con el producto. 3) Elige 1–5 estrellas y opcionalmente título (≤ 80) y comentario (≤ 1000). 4) Envía; la reseña queda `PENDING` y se le informa que la tienda la revisará.
- **Alternos:** 2a) Sin pedido entregado → aviso "Podrás calificar… cuando recibas un pedido" y la API responde 403 `REVIEW_NOT_ELIGIBLE`. 3a) Ya tenía reseña → la edita y vuelve a `PENDING`. 3b) Sin conexión (móvil) → aviso, no se permite reseñar.
- **Pantalla:** web `/catalogo/:slug` (`ProductReviews.tsx`); móvil `(customer)/product/[id].tsx`.
- **Pruebas:** INT-A "antes de la entrega no es elegible", "crea y edita UNA reseña"; DA 1).

### CU52 · Moderar reseñas
- **Actor:** Encargado de la sucursal que entregó el pedido; Propietario (todas las sucursales).
- **Flujo principal:** 1) Abre "Reseñas" con el filtro "En moderación". 2) Lee la reseña. 3) Publica (pasa a `PUBLISHED` y aparece en el catálogo) o rechaza indicando un motivo (pasa a `REJECTED`, el cliente ve el motivo).
- **Alternos:** 3a) Rechazo sin motivo → 400. 3b) Otro moderador la cambió antes → 409. 1a) Encargado de otra sucursal → no la ve; si intenta moderarla, 403.
- **Pantalla:** web `/admin/resenas`, `/sucursal/resenas` (`ReviewsModerationPage.tsx`).
- **Pruebas:** INT-A "modera el encargado de la sucursal que entregó…", "el propietario rechaza con motivo"; AB (4 rutas); U-A regla del moderador; DA 2).

### CU53 · Consultar reseñas y calificación de un producto
- **Actor:** Visitante o Cliente.
- **Flujo principal:** 1) Ve estrellas y conteo en el catálogo y el detalle. 2) Abre la sección de reseñas: promedio, distribución y lista paginada de reseñas publicadas (nombre e inicial del apellido).
- **Alternos:** 2a) Sin reseñas → "Aún no hay reseñas publicadas". 2b) Producto de otra empresa en la consulta → 404.
- **Pantalla:** web catálogo y detalle; móvil detalle de producto.
- **Pruebas:** INT-A promedio y catálogo, aislamiento; DA "el catálogo trae promedio y conteo".

### CU54 · Generar y regenerar el resumen de reseñas con IA
- **Actor:** Sistema (automático); Encargado o Propietario (a pedido).
- **Flujo principal:** 1) Al publicarse la 5.ª reseña nueva desde el último resumen, el sistema reclama la generación (`FOR UPDATE`). 2) Arma el prompt con las reseñas publicadas del producto como datos delimitados y escapados. 3) Valida la salida (JSON + Zod + sin enlaces/correos/teléfonos). 4) Guarda el resumen en caché; el detalle lo muestra con la nota "generado con IA".
- **Alternos:** 3a) Salida inválida → un reintento; si vuelve a fallar se conserva el resumen anterior y se muestra un mensaje amable (502). 1a) Plan FREE → 402 con plan requerido PLUS. 1b) Menos de 3 publicadas → 409. 1c) Ya generando → 409. 1d) Sin reseñas nuevas en 10 min → 429.
- **Pantalla:** web detalle de producto y botón "Regenerar resumen IA" en moderación; móvil detalle.
- **Pruebas:** INT-A "JSON inválido → un reintento…", "dos salidas inválidas → 502…", "sin doble generación simultánea", "al publicar la 5.ª reseña…", "FREE → 402"; U-A anti inyección; DA 4).

---

## Módulo B — Seguimiento de envíos y repartidor

### CU55 · Registrar repartidores de la sucursal
- **Actor:** Propietario (cualquier sucursal propia) o Encargado (solo la suya).
- **Flujo principal:** 1) Abre "Repartidores". 2) Ingresa nombre, apellido, correo y sucursal (y opcionalmente contraseña). 3) El sistema crea la cuenta con rol `COURIER`; si no dio contraseña, genera una segura y la muestra una sola vez.
- **Alternos:** 3a) Correo ya usado por otro rol → 409. 2a) Encargado elige otra sucursal → 403. 1a) Plan FREE → 402 (desde PLUS).
- **Pantalla:** web `/admin/repartidores`, `/sucursal/repartidores` (`CouriersPage.tsx`).
- **Pruebas:** INT-B "alta de repartidores…"; AB; U-B contraseña inicial; DB 1).

### CU56 · Asignar o reasignar un repartidor
- **Actor:** Encargado (o Propietario).
- **Flujo principal:** 1) En la tarjeta del pedido a domicilio elige un repartidor activo de la sucursal. 2) El sistema verifica `DELIVERY`, `RESERVED` y pago `PAID` o contra entrega pendiente. 3) Crea la asignación `ASSIGNED` y el evento; notifica al cliente.
- **Alternos:** 2a) Retiro en tienda o sin pago válido → 409. 1a) Repartidor de otra sucursal → 409. 3a) Ya tenía repartidor → la asignación anterior queda `REASSIGNED` y se crea otra (nuevo código).
- **Pantalla:** web `/admin/pedidos`, `/sucursal/pedidos` (`DeliveryPanel`).
- **Pruebas:** INT-B "asignación…", "un pedido, un repartidor activo"; AB; DB 2).

### CU57 · Registrar el avance de la entrega
- **Actor:** Repartidor.
- **Flujo principal:** 1) Abre su lista y el detalle (dirección, teléfono, cobro). 2) Marca "Recogido" y luego "En camino".
- **Alternos:** 2a) Estado fuera de orden → 409. 2b) "No se pudo entregar" con motivo → `FAILED`, el pedido vuelve a ser asignable. 1a) Sin conexión → solo lectura.
- **Pantalla:** móvil `(courier)/deliveries.tsx`, `(courier)/delivery/[id].tsx`; web `/repartidor`.
- **Pruebas:** INT-B "estados en orden…", "FAILED con motivo…", aislamiento; NAV rol COURIER; DB 4).

### CU58 · Confirmar la entrega con código
- **Actor:** Repartidor (el Cliente dicta el código).
- **Flujo principal:** 1) Ingresa los 6 dígitos. 2) El sistema los compara (HMAC, tiempo constante). 3) Si el pedido es contra entrega, registra el cobro con el servicio de pagos. 4) Pasa el pedido a `FULFILLED` y cierra la asignación en la misma transacción; suma puntos si aplica (CU64).
- **Alternos:** 2a) Código errado → 422 con intentos restantes. 2b) 5 intentos → 423 bloqueado; la tienda reasigna.
- **Pantalla:** móvil detalle de entrega; web `/repartidor`.
- **Pruebas:** INT-B "código correcto cobra el contra entrega…", "5 códigos errados bloquean"; U-B; DB 4).

### CU59 · Seguir el envío de mi pedido
- **Actor:** Cliente.
- **Flujo principal:** 1) En "Mis pedidos" ve el estado, el repartidor y la línea de tiempo con horas. 2) Mientras la entrega está en curso, ve su código. 3) Recibe novedades en la app ("Novedades") y push si Firebase está configurado.
- **Alternos:** 1a) Pedido ajeno → 404. 2a) Código bloqueado → aviso. 1b) Intenta cancelar con el pedido en camino → 409.
- **Pantalla:** web `/mis-pedidos` (`CustomerDeliveryTracking`, `DeliveryNotifications`); móvil `(customer)/orders.tsx`.
- **Pruebas:** INT-B aislamiento y notificaciones; DB 5).

---

## Módulo C — Cupones y fidelización

### CU60 · Gestionar cupones
- **Actor:** Propietario.
- **Flujo principal:** 1) Abre "Cupones y puntos". 2) Crea un cupón (código, porcentaje o monto fijo, tope, mínimo, vigencia, usos máximos y por cliente). 3) Lo activa/desactiva y revisa sus usos.
- **Alternos:** 2a) Código repetido (sin distinguir mayúsculas) → 409. 2b) Porcentaje > 100 → 400. 1a) Plan FREE → 402 (desde PLUS). 1b) Encargado → 403.
- **Pantalla:** web `/admin/cupones` (`CouponsPage.tsx`).
- **Pruebas:** INT-C "alta de cupones…"; AB (6 rutas); DC 1).

### CU61 · Cotizar el pedido y aplicar un cupón
- **Actor:** Cliente.
- **Flujo principal:** 1) En el checkout ingresa un cupón. 2) El servidor cotiza: el mayor entre cupón y descuento automático MAX. 3) Ve el desglose y el total a pagar. 4) Confirma; el pedido se crea con el total esperado y guarda lo aplicado; el pago (QR/Stripe) usa ese total.
- **Alternos:** 2a) Cupón inválido/vencido/agotado/ya usado → motivo claro, sin descuento (en la creación, 409 `COUPON_INVALID`). 2b) El automático es mayor → aviso, no se consume el cupón. 4a) El total cambió → 409 `TOTAL_CHANGED`, se recotiza. 4b) Sin total esperado → 400. 4c) Último uso disputado → solo un pedido lo obtiene. 1a) Sin conexión → no se aplican cupones (422 al sincronizar).
- **Pantalla:** web `/checkout` (`CheckoutPricing.tsx`); móvil `(customer)/checkout.tsx` (`PricingCard`).
- **Pruebas:** INT-C cotización, decisión 8, uso por cliente, concurrencia, offline; U-C; DC 2)–3).

### CU62 · Consultar y canjear puntos
- **Actor:** Cliente.
- **Flujo principal:** 1) Ve su saldo en "Mis puntos" / "Mi cuenta". 2) En el checkout indica puntos a canjear. 3) El servidor los suma al descuento ganador con tope del 30 % del subtotal y del saldo. 4) Confirma con el total esperado.
- **Alternos:** 3a) Pide más del tope o del saldo → se ajusta y se avisa. 1a) Plan sin puntos → aviso con plan requerido (MAX).
- **Pantalla:** web `/mis-puntos`, `/checkout`; móvil "Mi cuenta" (`LoyaltyCard`), checkout.
- **Pruebas:** INT-C "canje…", "planes: PLUS…"; U-C puntos; DC 4).

### CU63 · Configurar el programa de puntos
- **Actor:** Propietario (plan MAX).
- **Flujo principal:** 1) Define BOB por punto ganado y valor del punto. 2) Guarda; aplica a los siguientes pedidos.
- **Alternos:** 1a) Plan sin puntos → 402. 1b) Valores fuera de rango → 400.
- **Pantalla:** web `/admin/cupones` (panel "Puntos de fidelización").
- **Pruebas:** AB `GET/PUT loyalty/settings`.

### CU64 · Acumular puntos al entregar un pedido
- **Actor:** Sistema.
- **Flujo principal:** 1) Un pedido en línea pasa a `FULFILLED` (encargado o repartidor). 2) En la misma transacción se calcula `floor(total / tasa)` y se registra `EARN` una sola vez.
- **Alternos:** 1a) Plan sin puntos → no acumula. 2a) Reintento → sin duplicar (índice único). Los puntos ganados no se revierten.
- **Pantalla:** "Mis puntos" (movimiento "Ganados").
- **Pruebas:** INT-C "puntos: se ganan al pasar a FULFILLED…"; DC 4).

### CU65 · Devolver uso de cupón y puntos al cancelar
- **Actor:** Cliente (cancela) / Sistema.
- **Flujo principal:** 1) El cliente cancela un pedido reservado. 2) En la misma transacción se libera el stock, el canje pasa a `RELEASED` (uso −1) y se registra `RETURN` con los puntos canjeados.
- **Alternos:** 1a) Pedido ya entregado → no se cancela (los puntos ganados no se revierten). 1b) Con pago pendiente o confirmado → primero cancelar/reembolsar el pago.
- **Pantalla:** web y móvil "Mis pedidos".
- **Pruebas:** INT-C "uso por cliente agotado… cancelar devuelve el uso", "canje… cancelar devuelve los puntos"; DC 2), 4).

### CU66 · Verificar el monto cobrado por Stripe
- **Actor:** Sistema (webhook firmado de Stripe).
- **Flujo principal:** 1) Llega `checkout.session.completed` de un pago de pedido. 2) Se compara `amount_total` y moneda con el pago. 3) Si coinciden, el pago pasa a `PAID`.
- **Alternos:** 2a) Monto o moneda distintos → `PENDING_REVIEW` con el detalle en el historial (no se confirma el pedido).
- **Pantalla:** gestión de pedidos (estado del pago).
- **Pruebas:** INT-C "webhook de Stripe…".

---

## Diagramas sugeridos por módulo

- **A:** casos de uso CU51–CU54; secuencia "publicar → umbral → reclamo FOR UPDATE → IA (reintento) → caché"; ER `product_reviews`, `product_review_summaries`.
- **B:** casos de uso CU55–CU59; máquina de estados de la asignación; secuencia "código → cobro COD → fulfill + cierre de asignación"; ER `delivery_assignments`, `delivery_events`; navegación del grupo móvil `(courier)`.
- **C:** casos de uso CU60–CU66; actividad del cálculo (mayor + puntos con tope + mínimo); secuencia de bloqueos (cupón → puntos → stock) y del último uso concurrente; ER `coupons`, `coupon_redemptions`, `loyalty_accounts`, `loyalty_ledger`.
