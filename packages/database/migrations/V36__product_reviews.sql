-- V36 · Módulo A: reseñas de productos con resumen por IA
-- Aditivo: dos tablas nuevas, un índice único auxiliar en products y una bandera de plan.
--   * Una reseña por cliente y producto (uq_product_reviews_customer_product).
--   * La reseña se justifica con un pedido FULFILLED de la misma empresa que incluye el producto
--     (lo valida el backend); store_id es la sucursal que entregó y define quién modera.
--   * Estados: PENDING (en moderación) → PUBLISHED | REJECTED (con motivo). Editar vuelve a PENDING.
--   * product_review_summaries es la caché del resumen por IA (una fila por producto).

-- FK compuesta (producto, empresa): garantiza que la reseña no cruce empresas.
CREATE UNIQUE INDEX IF NOT EXISTS uq_products_id_company
    ON products(id, company_id);

CREATE TABLE product_reviews (
    id UUID PRIMARY KEY,
    company_id UUID NOT NULL REFERENCES companies(id),
    product_id UUID NOT NULL,
    customer_id UUID NOT NULL REFERENCES app_users(id),
    order_id UUID NOT NULL REFERENCES orders(id),
    store_id UUID NOT NULL REFERENCES stores(id),
    rating SMALLINT NOT NULL,
    title VARCHAR(80),
    body VARCHAR(1000),
    status VARCHAR(20) NOT NULL,
    rejection_reason VARCHAR(300),
    moderated_by UUID REFERENCES app_users(id),
    moderated_at TIMESTAMPTZ,
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,

    CONSTRAINT fk_product_reviews_product_company
        FOREIGN KEY (product_id, company_id) REFERENCES products(id, company_id),
    CONSTRAINT uq_product_reviews_customer_product
        UNIQUE (customer_id, product_id),
    CONSTRAINT ck_product_reviews_rating
        CHECK (rating BETWEEN 1 AND 5),
    CONSTRAINT ck_product_reviews_status
        CHECK (status IN ('PENDING', 'PUBLISHED', 'REJECTED')),
    CONSTRAINT ck_product_reviews_rejection
        CHECK (status <> 'REJECTED' OR rejection_reason IS NOT NULL),
    CONSTRAINT ck_product_reviews_published
        CHECK (status <> 'PUBLISHED' OR published_at IS NOT NULL)
);

CREATE INDEX idx_product_reviews_product_status
    ON product_reviews(product_id, status, published_at DESC);
CREATE INDEX idx_product_reviews_company_status
    ON product_reviews(company_id, status, created_at DESC);
CREATE INDEX idx_product_reviews_store_status
    ON product_reviews(store_id, status, created_at DESC);

CREATE TABLE product_review_summaries (
    product_id UUID PRIMARY KEY,
    company_id UUID NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'NONE',
    summary JSONB,
    summarized_count INT NOT NULL DEFAULT 0,
    model VARCHAR(80),
    error VARCHAR(300),
    generation_started_at TIMESTAMPTZ,
    generated_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL,

    CONSTRAINT fk_review_summaries_product_company
        FOREIGN KEY (product_id, company_id) REFERENCES products(id, company_id) ON DELETE CASCADE,
    CONSTRAINT ck_review_summaries_status
        CHECK (status IN ('NONE', 'GENERATING', 'READY', 'FAILED')),
    CONSTRAINT ck_review_summaries_count
        CHECK (summarized_count >= 0)
);

CREATE INDEX idx_review_summaries_company
    ON product_review_summaries(company_id);

-- Capacidad por plan: el resumen con IA está disponible desde PLUS.
ALTER TABLE plans
    ADD COLUMN can_review_ai_summary BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE plans SET can_review_ai_summary = TRUE WHERE code IN ('PLUS', 'MAX');
