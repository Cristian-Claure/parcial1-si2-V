-- V38 · Módulo C: cupones y fidelización (puntos)
-- Aditivo. Un solo punto de cálculo en el servidor (OrderPricingService) escribe lo aplicado en el pedido.
--   * coupons: por empresa; código único por empresa sin distinguir mayúsculas; PERCENT o FIXED; vigencia,
--     mínimo de compra, usos máximos y por cliente. uses_count se mueve en la misma transacción del pedido.
--   * coupon_redemptions: un canje por pedido (APPLIED → RELEASED al cancelar).
--   * loyalty_accounts + loyalty_ledger: saldo por cliente y empresa y libro de movimientos idempotente por
--     pedido (EARN al pasar a FULFILLED, REDEEM al crear, RETURN al cancelar).
--   * companies.loyalty_*: configuración por empresa (por defecto 1 punto cada 10 BOB y 1 punto = 0,10 BOB).
--   * orders: lo aplicado para auditoría. discount_amount sigue siendo el descuento TOTAL; la parte automática
--     (MAX) = discount_amount − coupon_discount − points_discount (POS y pedidos sincronizados no cambian).

CREATE TABLE coupons (
    id UUID PRIMARY KEY,
    company_id UUID NOT NULL REFERENCES companies(id),
    code VARCHAR(32) NOT NULL,
    description VARCHAR(160),
    kind VARCHAR(10) NOT NULL,
    value NUMERIC(12,2) NOT NULL,
    max_discount NUMERIC(12,2),
    min_subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ,
    max_uses INT,
    max_uses_per_customer INT NOT NULL DEFAULT 1,
    uses_count INT NOT NULL DEFAULT 0,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID NOT NULL REFERENCES app_users(id),
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,

    CONSTRAINT ck_coupons_code CHECK (code ~ '^[A-Z0-9_-]{3,32}$'),
    CONSTRAINT ck_coupons_kind CHECK (kind IN ('PERCENT', 'FIXED')),
    CONSTRAINT ck_coupons_value CHECK (value > 0 AND (kind <> 'PERCENT' OR value <= 100)),
    CONSTRAINT ck_coupons_max_discount CHECK (max_discount IS NULL OR max_discount > 0),
    CONSTRAINT ck_coupons_min_subtotal CHECK (min_subtotal >= 0),
    CONSTRAINT ck_coupons_window CHECK (ends_at IS NULL OR ends_at > starts_at),
    CONSTRAINT ck_coupons_uses CHECK (uses_count >= 0 AND (max_uses IS NULL OR (max_uses > 0 AND uses_count <= max_uses))),
    CONSTRAINT ck_coupons_per_customer CHECK (max_uses_per_customer > 0)
);

CREATE UNIQUE INDEX uq_coupons_company_code ON coupons(company_id, upper(code));
CREATE INDEX idx_coupons_company_active ON coupons(company_id, active);

CREATE TABLE coupon_redemptions (
    id UUID PRIMARY KEY,
    coupon_id UUID NOT NULL REFERENCES coupons(id),
    company_id UUID NOT NULL REFERENCES companies(id),
    order_id UUID NOT NULL REFERENCES orders(id),
    customer_id UUID NOT NULL REFERENCES app_users(id),
    amount NUMERIC(12,2) NOT NULL,
    status VARCHAR(10) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    released_at TIMESTAMPTZ,

    CONSTRAINT uq_coupon_redemptions_order UNIQUE (order_id),
    CONSTRAINT ck_coupon_redemptions_amount CHECK (amount > 0),
    CONSTRAINT ck_coupon_redemptions_status CHECK (status IN ('APPLIED', 'RELEASED')),
    CONSTRAINT ck_coupon_redemptions_released CHECK ((status = 'RELEASED') = (released_at IS NOT NULL))
);

CREATE INDEX idx_coupon_redemptions_coupon_customer ON coupon_redemptions(coupon_id, customer_id) WHERE status = 'APPLIED';

CREATE TABLE loyalty_accounts (
    company_id UUID NOT NULL REFERENCES companies(id),
    customer_id UUID NOT NULL REFERENCES app_users(id),
    balance INT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL,

    CONSTRAINT pk_loyalty_accounts PRIMARY KEY (company_id, customer_id),
    CONSTRAINT ck_loyalty_accounts_balance CHECK (balance >= 0)
);

CREATE TABLE loyalty_ledger (
    id UUID PRIMARY KEY,
    company_id UUID NOT NULL,
    customer_id UUID NOT NULL,
    order_id UUID REFERENCES orders(id),
    kind VARCHAR(10) NOT NULL,
    points INT NOT NULL,
    note VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL,

    CONSTRAINT fk_loyalty_ledger_account FOREIGN KEY (company_id, customer_id) REFERENCES loyalty_accounts(company_id, customer_id),
    CONSTRAINT ck_loyalty_ledger_kind CHECK (kind IN ('EARN', 'REDEEM', 'RETURN')),
    CONSTRAINT ck_loyalty_ledger_sign CHECK ((kind = 'REDEEM' AND points < 0) OR (kind IN ('EARN', 'RETURN') AND points > 0))
);

-- Idempotencia: a lo sumo un movimiento de cada tipo por pedido.
CREATE UNIQUE INDEX uq_loyalty_ledger_order_kind ON loyalty_ledger(order_id, kind) WHERE order_id IS NOT NULL;
CREATE INDEX idx_loyalty_ledger_account ON loyalty_ledger(company_id, customer_id, created_at DESC);

ALTER TABLE companies
    ADD COLUMN loyalty_earn_per_amount NUMERIC(10,2) NOT NULL DEFAULT 10,
    ADD COLUMN loyalty_point_value NUMERIC(10,4) NOT NULL DEFAULT 0.10;
ALTER TABLE companies
    ADD CONSTRAINT ck_companies_loyalty_settings CHECK (loyalty_earn_per_amount >= 1 AND loyalty_point_value > 0 AND loyalty_point_value <= 10);

ALTER TABLE orders
    ADD COLUMN coupon_id UUID REFERENCES coupons(id),
    ADD COLUMN coupon_code VARCHAR(32),
    ADD COLUMN coupon_discount NUMERIC(12,2) NOT NULL DEFAULT 0,
    ADD COLUMN points_redeemed INT NOT NULL DEFAULT 0,
    ADD COLUMN points_discount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE orders
    ADD CONSTRAINT ck_orders_applied_discounts CHECK (
        coupon_discount >= 0 AND points_discount >= 0 AND points_redeemed >= 0
        AND coupon_discount + points_discount <= discount_amount
        AND (coupon_discount = 0 OR coupon_id IS NOT NULL)
        AND ((points_redeemed = 0) = (points_discount = 0))
    );

-- Capacidades por plan: cupones desde PLUS; puntos solo MAX.
ALTER TABLE plans
    ADD COLUMN can_coupons BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN can_loyalty_points BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE plans SET can_coupons = TRUE WHERE code IN ('PLUS', 'MAX');
UPDATE plans SET can_loyalty_points = TRUE WHERE code = 'MAX';
