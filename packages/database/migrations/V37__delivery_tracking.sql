-- V37 · Módulo B: seguimiento de envíos y repartidor
-- Aditivo. No agrega estados al pedido (orders.status sigue RESERVED/FULFILLED/CANCELLED).
--   * Rol COURIER ("Repartidor"): un correo, un rol; asociado a UNA sucursal (como el encargado).
--   * delivery_assignments: una fila por asignación; a lo sumo UNA activa por pedido
--     (uq_delivery_assignments_active_order). FAILED o reasignar cierran la activa y el pedido vuelve a ser asignable.
--   * delivery_events: línea de tiempo con hora y autor (ASSIGNED, PICKED_UP, ON_THE_WAY, DELIVERED, FAILED).
--   * El código de entrega NO se guarda: se deriva con HMAC (secreto del servidor + id de la asignación);
--     solo se guardan los intentos fallidos para limitar la fuerza bruta.

ALTER TABLE app_users DROP CONSTRAINT ck_app_users_role;
ALTER TABLE app_users ADD CONSTRAINT ck_app_users_role
    CHECK (role IN ('PLATFORM_ADMIN', 'ADMIN', 'STORE_MANAGER', 'COURIER', 'CUSTOMER'));

ALTER TABLE app_users DROP CONSTRAINT ck_store_manager_requires_store;
ALTER TABLE app_users ADD CONSTRAINT ck_store_manager_requires_store
    CHECK (role NOT IN ('STORE_MANAGER', 'COURIER') OR store_id IS NOT NULL);

CREATE TABLE delivery_assignments (
    id UUID PRIMARY KEY,
    order_id UUID NOT NULL REFERENCES orders(id),
    company_id UUID NOT NULL REFERENCES companies(id),
    store_id UUID NOT NULL REFERENCES stores(id),
    courier_id UUID NOT NULL REFERENCES app_users(id),
    assigned_by UUID NOT NULL REFERENCES app_users(id),
    status VARCHAR(20) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    code_attempts SMALLINT NOT NULL DEFAULT 0,
    failure_reason VARCHAR(300),
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    closed_at TIMESTAMPTZ,

    CONSTRAINT ck_delivery_assignments_status
        CHECK (status IN ('ASSIGNED', 'PICKED_UP', 'ON_THE_WAY', 'DELIVERED', 'FAILED', 'REASSIGNED')),
    CONSTRAINT ck_delivery_assignments_active
        CHECK ((active AND status IN ('ASSIGNED', 'PICKED_UP', 'ON_THE_WAY')) OR (NOT active AND status IN ('DELIVERED', 'FAILED', 'REASSIGNED'))),
    CONSTRAINT ck_delivery_assignments_failure
        CHECK (status <> 'FAILED' OR failure_reason IS NOT NULL),
    CONSTRAINT ck_delivery_assignments_attempts
        CHECK (code_attempts BETWEEN 0 AND 10)
);

CREATE UNIQUE INDEX uq_delivery_assignments_active_order
    ON delivery_assignments(order_id) WHERE active;
CREATE INDEX idx_delivery_assignments_courier
    ON delivery_assignments(courier_id, active, updated_at DESC);
CREATE INDEX idx_delivery_assignments_store
    ON delivery_assignments(store_id, active);
CREATE INDEX idx_delivery_assignments_order
    ON delivery_assignments(order_id, created_at);

CREATE TABLE delivery_events (
    id UUID PRIMARY KEY,
    assignment_id UUID NOT NULL REFERENCES delivery_assignments(id),
    order_id UUID NOT NULL REFERENCES orders(id),
    event_type VARCHAR(20) NOT NULL,
    actor_id UUID NOT NULL REFERENCES app_users(id),
    note VARCHAR(300),
    occurred_at TIMESTAMPTZ NOT NULL,

    CONSTRAINT ck_delivery_events_type
        CHECK (event_type IN ('ASSIGNED', 'PICKED_UP', 'ON_THE_WAY', 'DELIVERED', 'FAILED'))
);

CREATE INDEX idx_delivery_events_order
    ON delivery_events(order_id, occurred_at);

-- Capacidad por plan: seguimiento con repartidor desde PLUS.
ALTER TABLE plans
    ADD COLUMN can_delivery_tracking BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE plans SET can_delivery_tracking = TRUE WHERE code IN ('PLUS', 'MAX');
