import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import type { AdminReview, MyReviewResponse, PublicReview, ReviewAiSummary, ReviewStats, ReviewStatus, ReviewSummaryStatus } from "@velora/contracts";
import { DatabaseService } from "../database/database.service.js";

type Row = Record<string, unknown>;
type Executor = { execute: (query: SQL) => Promise<{ rows: unknown[] }> };

const iso = (value: unknown): string => new Date(value as string).toISOString();
const isoOrNull = (value: unknown): string | null => (value ? iso(value) : null);
const text = (value: unknown): string | null => (value === null || value === undefined ? null : String(value));

/** Un generador "colgado" más de este tiempo se considera abandonado y puede reclamarse de nuevo. */
export const SUMMARY_STALE_SECONDS = 120;

export interface Eligibility { companyId: string; productName: string; orderId: string; storeId: string }
export interface ProductInfo { id: string; companyId: string; name: string; status: string }
export interface ModerationTarget { id: string; companyId: string; storeId: string; productId: string; status: ReviewStatus }
export interface SummaryRow {
  productId: string; companyId: string; status: ReviewSummaryStatus; summary: ReviewAiSummary | null;
  summarizedCount: number; generatedAt: string | null; generationStartedAt: string | null; model: string | null;
}

const MY_REVIEW_COLUMNS = sql.raw(`
  r.id, r.company_id, r.product_id, p.name as product_name, r.rating, r.title, r.body, r.status,
  r.rejection_reason, r.created_at, r.updated_at, r.published_at`);

/** Lecturas y escrituras de reseñas: TODA consulta filtra por empresa y/o producto de esa empresa. */
@Injectable()
export class ReviewsRepository {
  constructor(private readonly database: DatabaseService) {}

  private async rows(query: SQL, executor: Executor = this.database.db): Promise<Row[]> {
    return (await executor.execute(query)).rows as Row[];
  }

  async product(productId: string): Promise<ProductInfo | null> {
    const [row] = await this.rows(sql`select id, company_id, name, status from products where id = ${productId}::uuid`);
    return row ? { id: String(row.id), companyId: String(row.company_id), name: String(row.name), status: String(row.status) } : null;
  }

  /**
   * Pedido FULFILLED más reciente del cliente que incluye el producto, en la MISMA empresa del producto.
   * Su sucursal (almacén → sucursal) define quién modera.
   */
  async eligibility(customerId: string, productId: string): Promise<Eligibility | null> {
    const [row] = await this.rows(sql`
      select p.company_id, p.name as product_name, o.id as order_id, s.id as store_id
      from orders o
      join order_items oi on oi.order_id = o.id
      join product_variants v on v.id = oi.variant_id
      join products p on p.id = v.product_id
      join warehouses w on w.id = o.warehouse_id
      join stores s on s.id = w.store_id
      where o.customer_id = ${customerId}::uuid
        and o.status = 'FULFILLED'
        and p.id = ${productId}::uuid
        and s.company_id = p.company_id
      order by o.fulfilled_at desc nulls last, o.created_at desc
      limit 1`);
    return row ? { companyId: String(row.company_id), productName: String(row.product_name), orderId: String(row.order_id), storeId: String(row.store_id) } : null;
  }

  async mine(customerId: string, productId: string): Promise<MyReviewResponse | null> {
    const [row] = await this.rows(sql`
      select ${MY_REVIEW_COLUMNS} from product_reviews r join products p on p.id = r.product_id
      where r.customer_id = ${customerId}::uuid and r.product_id = ${productId}::uuid`);
    return row ? toMyReview(row) : null;
  }

  async byId(reviewId: string): Promise<MyReviewResponse | null> {
    const [row] = await this.rows(sql`
      select ${MY_REVIEW_COLUMNS} from product_reviews r join products p on p.id = r.product_id where r.id = ${reviewId}::uuid`);
    return row ? toMyReview(row) : null;
  }

  async listMine(customerId: string, companyId: string | null): Promise<MyReviewResponse[]> {
    const company = companyId ? sql`and r.company_id = ${companyId}::uuid` : sql``;
    return (await this.rows(sql`
      select ${MY_REVIEW_COLUMNS} from product_reviews r join products p on p.id = r.product_id
      where r.customer_id = ${customerId}::uuid ${company}
      order by r.updated_at desc limit 200`)).map(toMyReview);
  }

  /** Crear o editar (idempotente por cliente+producto). Editar devuelve la reseña a moderación. */
  async upsert(input: { customerId: string; eligibility: Eligibility; productId: string; rating: number; title: string | null; body: string | null }): Promise<void> {
    const now = new Date().toISOString();
    await this.database.db.execute(sql`
      insert into product_reviews (id, company_id, product_id, customer_id, order_id, store_id, rating, title, body, status, created_at, updated_at)
      values (${randomUUID()}::uuid, ${input.eligibility.companyId}::uuid, ${input.productId}::uuid, ${input.customerId}::uuid,
              ${input.eligibility.orderId}::uuid, ${input.eligibility.storeId}::uuid, ${input.rating}, ${input.title}, ${input.body},
              'PENDING', ${now}::timestamptz, ${now}::timestamptz)
      on conflict (customer_id, product_id) do update set
        rating = excluded.rating, title = excluded.title, body = excluded.body,
        order_id = excluded.order_id, store_id = excluded.store_id,
        status = 'PENDING', rejection_reason = null, moderated_by = null, moderated_at = null, published_at = null,
        updated_at = excluded.updated_at`);
  }

  async stats(productId: string, companyId: string): Promise<ReviewStats> {
    const rows = await this.rows(sql`
      select rating, count(*)::int as n from product_reviews
      where product_id = ${productId}::uuid and company_id = ${companyId}::uuid and status = 'PUBLISHED'
      group by rating`);
    return toStats(rows);
  }

  async publicPage(productId: string, companyId: string, page: number, pageSize: number): Promise<{ items: PublicReview[]; total: number }> {
    const rows = await this.rows(sql`
      select r.id, r.rating, r.title, r.body, r.published_at, u.first_name, u.last_name, count(*) over()::int as total
      from product_reviews r join app_users u on u.id = r.customer_id
      where r.product_id = ${productId}::uuid and r.company_id = ${companyId}::uuid and r.status = 'PUBLISHED'
      order by r.published_at desc, r.id
      limit ${pageSize} offset ${(page - 1) * pageSize}`);
    let total = Number(rows[0]?.total ?? 0);
    if (rows.length === 0 && page > 1) total = (await this.stats(productId, companyId)).count;
    return {
      total,
      items: rows.map((row) => ({
        id: String(row.id), rating: Number(row.rating), title: text(row.title), body: text(row.body),
        authorName: authorName(row.first_name, row.last_name), publishedAt: iso(row.published_at),
      })),
    };
  }

  async adminPage(input: { companyId: string; storeId: string | null; status: ReviewStatus | undefined; page: number; pageSize: number }): Promise<{ items: AdminReview[]; total: number }> {
    const store = input.storeId ? sql`and r.store_id = ${input.storeId}::uuid` : sql``;
    const status = input.status ? sql`and r.status = ${input.status}` : sql``;
    const rows = await this.rows(sql`
      select ${MY_REVIEW_COLUMNS}, r.store_id, s.name as store_name, o.order_number, u.first_name, u.last_name, r.moderated_at,
             count(*) over()::int as total
      from product_reviews r
      join products p on p.id = r.product_id
      join stores s on s.id = r.store_id
      join orders o on o.id = r.order_id
      join app_users u on u.id = r.customer_id
      where r.company_id = ${input.companyId}::uuid ${store} ${status}
      order by case r.status when 'PENDING' then 0 else 1 end, r.updated_at desc
      limit ${input.pageSize} offset ${(input.page - 1) * input.pageSize}`);
    return {
      total: Number(rows[0]?.total ?? 0),
      items: rows.map((row) => ({
        ...toMyReview(row), storeId: String(row.store_id), storeName: String(row.store_name), orderNumber: String(row.order_number),
        customerName: authorName(row.first_name, row.last_name), moderatedAt: isoOrNull(row.moderated_at),
      })),
    };
  }

  async moderationTarget(reviewId: string): Promise<ModerationTarget | null> {
    const [row] = await this.rows(sql`select id, company_id, store_id, product_id, status from product_reviews where id = ${reviewId}::uuid`);
    return row ? { id: String(row.id), companyId: String(row.company_id), storeId: String(row.store_id), productId: String(row.product_id), status: row.status as ReviewStatus } : null;
  }

  /** Transición condicionada al estado leído (evita carreras entre dos moderadores). */
  async moderate(input: { reviewId: string; from: ReviewStatus; to: "PUBLISHED" | "REJECTED"; moderatorId: string; reason: string | null }): Promise<boolean> {
    const result = await this.rows(sql`
      update product_reviews set
        status = ${input.to}, rejection_reason = ${input.to === "REJECTED" ? input.reason : null},
        moderated_by = ${input.moderatorId}::uuid, moderated_at = now(),
        published_at = ${input.to === "PUBLISHED" ? sql`coalesce(published_at, now())` : sql`null`},
        updated_at = now()
      where id = ${input.reviewId}::uuid and status = ${input.from}
      returning id`);
    return result.length === 1;
  }

  async publishedCount(productId: string, companyId: string): Promise<number> {
    const [row] = await this.rows(sql`select count(*)::int as n from product_reviews where product_id = ${productId}::uuid and company_id = ${companyId}::uuid and status = 'PUBLISHED'`);
    return Number(row?.n ?? 0);
  }

  async publishedForPrompt(productId: string, companyId: string, limit: number): Promise<{ rating: number; title: string | null; body: string | null }[]> {
    return (await this.rows(sql`
      select rating, title, body from product_reviews
      where product_id = ${productId}::uuid and company_id = ${companyId}::uuid and status = 'PUBLISHED'
      order by published_at desc limit ${limit}`)).map((row) => ({ rating: Number(row.rating), title: text(row.title), body: text(row.body) }));
  }

  async summary(productId: string, companyId: string): Promise<SummaryRow | null> {
    const [row] = await this.rows(sql`select * from product_review_summaries where product_id = ${productId}::uuid and company_id = ${companyId}::uuid`);
    return row ? toSummary(row) : null;
  }

  /**
   * Reclama la generación del resumen con FOR UPDATE: solo un proceso pasa a GENERATING.
   * Devuelve null si otro proceso ya está generando (y no está abandonado).
   */
  async claimSummary(productId: string, companyId: string): Promise<SummaryRow | null> {
    return this.database.db.transaction(async (tx) => {
      await tx.execute(sql`
        insert into product_review_summaries (product_id, company_id, status, updated_at)
        values (${productId}::uuid, ${companyId}::uuid, 'NONE', now())
        on conflict (product_id) do nothing`);
      const [row] = await this.rows(sql`
        select * from product_review_summaries where product_id = ${productId}::uuid and company_id = ${companyId}::uuid for update`, tx);
      if (!row) return null;
      const startedAt = row.generation_started_at ? new Date(row.generation_started_at as string).getTime() : 0;
      if (row.status === "GENERATING" && Date.now() - startedAt < SUMMARY_STALE_SECONDS * 1000) return null;
      await tx.execute(sql`
        update product_review_summaries set status = 'GENERATING', generation_started_at = now(), error = null, updated_at = now()
        where product_id = ${productId}::uuid`);
      return toSummary(row);
    });
  }

  async finishSummary(productId: string, summary: ReviewAiSummary, summarizedCount: number, model: string): Promise<void> {
    await this.database.db.execute(sql`
      update product_review_summaries set status = 'READY', summary = ${JSON.stringify(summary)}::jsonb, summarized_count = ${summarizedCount},
        model = ${model}, error = null, generated_at = now(), generation_started_at = null, updated_at = now()
      where product_id = ${productId}::uuid`);
  }

  /** Falla: se conserva el resumen anterior (si lo había) y se registra el motivo técnico. */
  async failSummary(productId: string, error: string): Promise<void> {
    await this.database.db.execute(sql`
      update product_review_summaries set status = case when summary is null then 'FAILED' else 'READY' end,
        error = ${error.slice(0, 300)}, generation_started_at = null, updated_at = now()
      where product_id = ${productId}::uuid`);
  }
}

export function toStats(rows: Row[]): ReviewStats {
  const distribution = [0, 0, 0, 0, 0];
  let total = 0;
  let sum = 0;
  for (const row of rows) {
    const rating = Number(row.rating);
    const n = Number(row.n);
    if (rating >= 1 && rating <= 5) distribution[rating - 1]! += n;
    total += n;
    sum += rating * n;
  }
  return { average: total ? Math.round((sum / total) * 10) / 10 : null, count: total, distribution };
}

/** "Ana M." — nunca el apellido completo ni el correo. */
export function authorName(first: unknown, last: unknown): string {
  const firstName = String(first ?? "").trim() || "Cliente";
  const initial = String(last ?? "").trim().charAt(0);
  return initial ? `${firstName} ${initial.toUpperCase()}.` : firstName;
}

function toMyReview(row: Row): MyReviewResponse {
  return {
    id: String(row.id), companyId: String(row.company_id), productId: String(row.product_id), productName: String(row.product_name),
    rating: Number(row.rating), title: text(row.title), body: text(row.body), status: row.status as ReviewStatus,
    rejectionReason: text(row.rejection_reason), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), publishedAt: isoOrNull(row.published_at),
  };
}

function toSummary(row: Row): SummaryRow {
  return {
    productId: String(row.product_id), companyId: String(row.company_id), status: row.status as ReviewSummaryStatus,
    summary: (row.summary as ReviewAiSummary | null) ?? null, summarizedCount: Number(row.summarized_count ?? 0),
    generatedAt: isoOrNull(row.generated_at), generationStartedAt: isoOrNull(row.generation_started_at), model: text(row.model),
  };
}
