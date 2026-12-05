import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import type { Coupon, CouponCreateRequest, CouponRedemption, CouponState, CouponUpdateRequest, LoyaltyEntry } from "@velora/contracts";
import { DatabaseService } from "../database/database.service.js";
import type { TxExecutor } from "./order-discounts.js";

type Row = Record<string, unknown>;
const iso = (value: unknown) => new Date(value as string).toISOString();
const isoOrNull = (value: unknown) => (value ? iso(value) : null);
const num = (value: unknown) => (value === null || value === undefined ? null : Number(value));

export interface CouponRow {
  id: string; companyId: string; code: string; kind: "PERCENT" | "FIXED"; value: number; maxDiscount: number | null; minSubtotal: number;
  startsAt: Date; endsAt: Date | null; maxUses: number | null; maxUsesPerCustomer: number; usesCount: number; active: boolean;
}

export function couponState(row: Pick<CouponRow, "active" | "startsAt" | "endsAt" | "maxUses" | "usesCount">, now = new Date()): CouponState {
  if (!row.active) return "INACTIVE";
  if (row.maxUses !== null && row.usesCount >= row.maxUses) return "EXHAUSTED";
  if (row.endsAt && row.endsAt <= now) return "EXPIRED";
  if (row.startsAt > now) return "SCHEDULED";
  return "ACTIVE";
}

function toCouponRow(row: Row): CouponRow {
  return {
    id: String(row.id), companyId: String(row.company_id), code: String(row.code), kind: row.kind as CouponRow["kind"], value: Number(row.value),
    maxDiscount: num(row.max_discount), minSubtotal: Number(row.min_subtotal), startsAt: new Date(row.starts_at as string),
    endsAt: row.ends_at ? new Date(row.ends_at as string) : null, maxUses: num(row.max_uses), maxUsesPerCustomer: Number(row.max_uses_per_customer),
    usesCount: Number(row.uses_count), active: Boolean(row.active),
  };
}

@Injectable()
export class CouponsRepository {
  constructor(private readonly database: DatabaseService) {}

  private async rows(query: SQL, executor: TxExecutor = this.database.db): Promise<Row[]> {
    return (await executor.execute(query)).rows as Row[];
  }

  // ------------------------------------------------------------- cupones

  async list(companyId: string): Promise<Coupon[]> {
    return (await this.rows(sql`
      select c.*, coalesce(sum(r.amount) filter (where r.status = 'APPLIED'), 0) as granted
      from coupons c left join coupon_redemptions r on r.coupon_id = c.id
      where c.company_id = ${companyId}::uuid group by c.id order by c.created_at desc`)).map((row) => this.toCoupon(row));
  }

  async byId(couponId: string): Promise<Coupon | null> {
    const [row] = await this.rows(sql`
      select c.*, coalesce(sum(r.amount) filter (where r.status = 'APPLIED'), 0) as granted
      from coupons c left join coupon_redemptions r on r.coupon_id = c.id where c.id = ${couponId}::uuid group by c.id`);
    return row ? this.toCoupon(row) : null;
  }

  async codeExists(companyId: string, code: string): Promise<boolean> {
    const [row] = await this.rows(sql`select 1 as ok from coupons where company_id = ${companyId}::uuid and upper(code) = upper(${code})`);
    return Boolean(row);
  }

  async create(request: CouponCreateRequest, createdBy: string): Promise<string> {
    const id = randomUUID();
    await this.database.db.execute(sql`
      insert into coupons (id, company_id, code, description, kind, value, max_discount, min_subtotal, starts_at, ends_at, max_uses, max_uses_per_customer, active, created_by, created_at, updated_at)
      values (${id}::uuid, ${request.companyId}::uuid, ${request.code}, ${request.description ?? null}, ${request.kind}, ${request.value}, ${request.maxDiscount ?? null},
              ${request.minSubtotal}, ${request.startsAt ?? new Date().toISOString()}::timestamptz, ${request.endsAt ?? null}::timestamptz, ${request.maxUses ?? null},
              ${request.maxUsesPerCustomer}, true, ${createdBy}::uuid, now(), now())`);
    return id;
  }

  async update(couponId: string, request: CouponUpdateRequest): Promise<void> {
    const sets: SQL[] = [sql`updated_at = now()`];
    if (request.active !== undefined) sets.push(sql`active = ${request.active}`);
    if (request.endsAt !== undefined) sets.push(sql`ends_at = ${request.endsAt}::timestamptz`);
    if (request.maxUses !== undefined) sets.push(sql`max_uses = ${request.maxUses}`);
    await this.database.db.execute(sql`update coupons set ${sql.join(sets, sql`, `)} where id = ${couponId}::uuid`);
  }

  async redemptions(couponId: string): Promise<CouponRedemption[]> {
    return (await this.rows(sql`
      select r.id, r.order_id, o.order_number, u.first_name, u.last_name, r.amount, r.status, r.created_at
      from coupon_redemptions r join orders o on o.id = r.order_id join app_users u on u.id = r.customer_id
      where r.coupon_id = ${couponId}::uuid order by r.created_at desc limit 200`)).map((row) => ({
      id: String(row.id), orderId: String(row.order_id), orderNumber: String(row.order_number),
      customerName: `${String(row.first_name ?? "")} ${String(row.last_name ?? "").charAt(0)}.`.trim(), amount: Number(row.amount),
      status: row.status as CouponRedemption["status"], createdAt: iso(row.created_at),
    }));
  }

  /** Cupón por código dentro de la empresa; con `lock` toma FOR UPDATE (primer recurso del orden fijo). */
  async couponForCheckout(executor: TxExecutor, companyId: string, code: string, lock: boolean): Promise<CouponRow | null> {
    const [row] = await this.rows(sql`
      select * from coupons where company_id = ${companyId}::uuid and upper(code) = upper(${code}) ${lock ? sql`for update` : sql``}`, executor);
    return row ? toCouponRow(row) : null;
  }

  async customerUses(executor: TxExecutor, couponId: string, customerId: string): Promise<number> {
    const [row] = await this.rows(sql`select count(*)::int as n from coupon_redemptions where coupon_id = ${couponId}::uuid and customer_id = ${customerId}::uuid and status = 'APPLIED'`, executor);
    return Number(row?.n ?? 0);
  }

  // ------------------------------------------------------------- puntos

  async loyaltySettings(companyId: string, executor: TxExecutor = this.database.db): Promise<{ earnPerAmount: number; pointValue: number }> {
    const [row] = await this.rows(sql`select loyalty_earn_per_amount, loyalty_point_value from companies where id = ${companyId}::uuid`, executor);
    return { earnPerAmount: Number(row?.loyalty_earn_per_amount ?? 10), pointValue: Number(row?.loyalty_point_value ?? 0.1) };
  }

  async saveLoyaltySettings(companyId: string, earnPerAmount: number, pointValue: number): Promise<void> {
    await this.database.db.execute(sql`update companies set loyalty_earn_per_amount = ${earnPerAmount}, loyalty_point_value = ${pointValue}, updated_at = now() where id = ${companyId}::uuid`);
  }

  /** Saldo; con `lock` toma FOR UPDATE (segundo recurso del orden fijo, después del cupón). */
  async balance(executor: TxExecutor, companyId: string, customerId: string, lock: boolean): Promise<number> {
    const [row] = await this.rows(sql`
      select balance from loyalty_accounts where company_id = ${companyId}::uuid and customer_id = ${customerId}::uuid ${lock ? sql`for update` : sql``}`, executor);
    return Number(row?.balance ?? 0);
  }

  async ledger(companyId: string, customerId: string): Promise<LoyaltyEntry[]> {
    return (await this.rows(sql`
      select l.id, l.kind, l.points, l.note, l.created_at, o.order_number
      from loyalty_ledger l left join orders o on o.id = l.order_id
      where l.company_id = ${companyId}::uuid and l.customer_id = ${customerId}::uuid order by l.created_at desc limit 100`)).map((row) => ({
      id: String(row.id), kind: row.kind as LoyaltyEntry["kind"], points: Number(row.points), orderNumber: row.order_number ? String(row.order_number) : null,
      note: row.note ? String(row.note) : null, createdAt: iso(row.created_at),
    }));
  }

  /** Subtotal y moneda de la bolsa activa del cliente en la empresa (para cotizar). */
  async activeCart(customerId: string, companyId: string): Promise<{ subtotal: number; currency: string | null; items: number }> {
    const [row] = await this.rows(sql`
      select coalesce(sum(v.price * i.quantity), 0) as subtotal, min(v.currency) as currency, count(*)::int as items
      from shopping_carts c join shopping_cart_items i on i.cart_id = c.id join product_variants v on v.id = i.variant_id
      where c.user_id = ${customerId}::uuid and c.company_id = ${companyId}::uuid and c.status = 'ACTIVE'`);
    return { subtotal: Number(row?.subtotal ?? 0), currency: row?.currency ? String(row.currency) : null, items: Number(row?.items ?? 0) };
  }

  private toCoupon(row: Row): Coupon {
    const base = toCouponRow(row);
    return {
      id: base.id, companyId: base.companyId, code: base.code, description: row.description ? String(row.description) : null, kind: base.kind, value: base.value,
      maxDiscount: base.maxDiscount, minSubtotal: base.minSubtotal, startsAt: base.startsAt.toISOString(), endsAt: base.endsAt?.toISOString() ?? null,
      maxUses: base.maxUses, maxUsesPerCustomer: base.maxUsesPerCustomer, usesCount: base.usesCount, active: base.active, state: couponState(base),
      discountGranted: Number(row.granted ?? 0), createdAt: iso(row.created_at),
    };
  }
}

export { isoOrNull };
