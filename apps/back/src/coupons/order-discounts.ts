import { randomUUID } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import { ApiHttpError } from "../common/http/api-http.error.js";

/**
 * Escrituras del módulo C que corren DENTRO de la transacción del pedido (funciones sin DI para que
 * OrdersRepository y OrderOperationsRepository las usen sin dependencias circulares).
 * Todas son idempotentes por pedido (uq_coupon_redemptions_order, uq_loyalty_ledger_order_kind).
 */
export type TxExecutor = { execute: (query: SQL) => Promise<{ rows: unknown[] }> };

const rows = async (tx: TxExecutor, query: SQL) => (await tx.execute(query)).rows as Record<string, unknown>[];

/** Al crear el pedido: registra el canje del cupón (consume un uso) y descuenta los puntos canjeados. */
export async function recordOrderDiscounts(tx: TxExecutor, input: {
  orderId: string; companyId: string; customerId: string; couponId: string | null; couponDiscount: number; pointsRedeemed: number;
}): Promise<void> {
  if (input.couponId && input.couponDiscount > 0) {
    const used = await rows(tx, sql`
      update coupons set uses_count = uses_count + 1, updated_at = now()
      where id = ${input.couponId}::uuid and (max_uses is null or uses_count < max_uses) returning id`);
    if (!used[0]) throw ApiHttpError.coded(409, "COUPON_INVALID", "El cupón se agotó mientras confirmabas el pedido.", {});
    await tx.execute(sql`
      insert into coupon_redemptions (id, coupon_id, company_id, order_id, customer_id, amount, status, created_at)
      values (${randomUUID()}::uuid, ${input.couponId}::uuid, ${input.companyId}::uuid, ${input.orderId}::uuid, ${input.customerId}::uuid,
              ${input.couponDiscount.toFixed(2)}::numeric, 'APPLIED', now())`);
  }
  if (input.pointsRedeemed > 0) {
    const debited = await rows(tx, sql`
      update loyalty_accounts set balance = balance - ${input.pointsRedeemed}, updated_at = now()
      where company_id = ${input.companyId}::uuid and customer_id = ${input.customerId}::uuid and balance >= ${input.pointsRedeemed}
      returning balance`);
    if (!debited[0]) throw ApiHttpError.coded(409, "POINTS_INVALID", "Tu saldo de puntos cambió; vuelve a cotizar el pedido.", {});
    await tx.execute(sql`
      insert into loyalty_ledger (id, company_id, customer_id, order_id, kind, points, note, created_at)
      values (${randomUUID()}::uuid, ${input.companyId}::uuid, ${input.customerId}::uuid, ${input.orderId}::uuid, 'REDEEM', ${-input.pointsRedeemed}, 'Canje en el pedido', now())`);
  }
}

/** Al cancelar (antes de FULFILLED): devuelve el uso del cupón y los puntos canjeados. Idempotente. */
export async function releaseOrderDiscounts(tx: TxExecutor, orderId: string): Promise<void> {
  const released = await rows(tx, sql`
    update coupon_redemptions set status = 'RELEASED', released_at = now()
    where order_id = ${orderId}::uuid and status = 'APPLIED' returning coupon_id`);
  if (released[0]) {
    await tx.execute(sql`update coupons set uses_count = greatest(uses_count - 1, 0), updated_at = now() where id = ${String(released[0].coupon_id)}::uuid`);
  }
  const [order] = await rows(tx, sql`
    select o.points_redeemed, o.customer_id, s.company_id
    from orders o join warehouses w on w.id = o.warehouse_id join stores s on s.id = w.store_id where o.id = ${orderId}::uuid`);
  const points = Number(order?.points_redeemed ?? 0);
  if (!order || points <= 0) return;
  const inserted = await rows(tx, sql`
    insert into loyalty_ledger (id, company_id, customer_id, order_id, kind, points, note, created_at)
    values (${randomUUID()}::uuid, ${String(order.company_id)}::uuid, ${String(order.customer_id)}::uuid, ${orderId}::uuid, 'RETURN', ${points}, 'Devolución por pedido cancelado', now())
    on conflict (order_id, kind) where order_id is not null do nothing
    returning id`);
  if (inserted[0]) {
    await tx.execute(sql`
      update loyalty_accounts set balance = balance + ${points}, updated_at = now()
      where company_id = ${String(order.company_id)}::uuid and customer_id = ${String(order.customer_id)}::uuid`);
  }
}

/**
 * Al pasar a FULFILLED: puntos ganados sobre el TOTAL pagado (piso de total / tasa). No se revierten.
 * Idempotente por (pedido, EARN). `enabled` lo decide el llamador según el plan (solo MAX).
 */
export async function earnOrderPoints(tx: TxExecutor, orderId: string, enabled: (companyId: string) => Promise<boolean>): Promise<number> {
  const [order] = await rows(tx, sql`
    select o.customer_id, o.total, o.order_channel, s.company_id, c.loyalty_earn_per_amount
    from orders o join warehouses w on w.id = o.warehouse_id join stores s on s.id = w.store_id join companies c on c.id = s.company_id
    join app_users u on u.id = o.customer_id
    where o.id = ${orderId}::uuid and o.status = 'FULFILLED' and u.role = 'CUSTOMER'`);
  if (!order || order.order_channel !== "ECOMMERCE") return 0;
  const companyId = String(order.company_id);
  if (!(await enabled(companyId))) return 0;
  const points = Math.floor(Number(order.total) / Number(order.loyalty_earn_per_amount) + 1e-9);
  if (points <= 0) return 0;
  const customerId = String(order.customer_id);
  await tx.execute(sql`
    insert into loyalty_accounts (company_id, customer_id, balance, updated_at) values (${companyId}::uuid, ${customerId}::uuid, 0, now())
    on conflict (company_id, customer_id) do nothing`);
  const inserted = await rows(tx, sql`
    insert into loyalty_ledger (id, company_id, customer_id, order_id, kind, points, note, created_at)
    values (${randomUUID()}::uuid, ${companyId}::uuid, ${customerId}::uuid, ${orderId}::uuid, 'EARN', ${points}, 'Pedido entregado', now())
    on conflict (order_id, kind) where order_id is not null do nothing
    returning id`);
  if (!inserted[0]) return 0;
  await tx.execute(sql`update loyalty_accounts set balance = balance + ${points}, updated_at = now() where company_id = ${companyId}::uuid and customer_id = ${customerId}::uuid`);
  return points;
}
