import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CheckoutQuote, Coupon, LoyaltySummary, OrderResponse } from "@velora/contracts";
import { createMigratedDatabase, integrationDatabaseAvailable, type TestDatabase } from "./integration-database.js";
import { http, insertUser, login, seedTenant, startTestApp, type SeededTenant, type TestApp } from "./integration-app.js";

const available = await integrationDatabaseAvailable();
const WEBHOOK_SECRET = "whsec_prueba_modulo_c";

describe.skipIf(!available)("módulo C · cupones y puntos (integración)", () => {
  let db: TestDatabase;
  let server: TestApp;
  let A: SeededTenant;
  let P: SeededTenant;
  let F: SeededTenant;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const as = <T>(who: string, method: string, path: string, body?: unknown, headers?: Record<string, string>) =>
    http<T>(server.baseUrl, method, path, { token: tokens[who], body, headers });
  const fill = async (who: string, tenant: SeededTenant, quantity = 2) => {
    await as(who, "DELETE", `/api/customer/cart?companyId=${tenant.companyId}`);
    expect((await as(who, "POST", "/api/customer/cart/items", { companyId: tenant.companyId, variantId: tenant.variantId, quantity })).status).toBeLessThan(300);
  };
  const quote = (who: string, tenant: SeededTenant, extra: Record<string, unknown> = {}) =>
    as<CheckoutQuote>(who, "POST", "/api/customer/checkout/quote", { companyId: tenant.companyId, ...extra });
  const order = (who: string, tenant: SeededTenant, extra: Record<string, unknown> = {}) =>
    as<OrderResponse & { code?: string; details?: { quote: CheckoutQuote } }>(who, "POST", "/api/customer/orders", { companyId: tenant.companyId, warehouseId: tenant.warehouseId, fulfillmentType: "PICKUP", ...extra }, { "Idempotency-Key": randomUUID() });
  async function payAndFulfill(orderId: string, manager: string): Promise<void> {
    const payment = await as<{ id: string }>("customer", "POST", `/api/customer/orders/${orderId}/payments`, { method: "CASH" });
    expect((await as(manager, "POST", `/api/manager/payments/${payment.body.id}/confirm`, {})).status).toBe(200);
    expect((await as(manager, "POST", `/api/manager/orders/${orderId}/fulfill`, {})).status).toBe(200);
  }

  beforeAll(async () => {
    db = await createMigratedDatabase("coupons");
    A = await seedTenant(db, "A", { planCode: "MAX" });
    P = await seedTenant(db, "P", { planCode: "PLUS" });
    F = await seedTenant(db, "F", { planCode: "FREE" });
    await insertUser(db, { email: "cliente-cupon@test.local", role: "CUSTOMER" });
    await insertUser(db, { email: "cliente-cupon-2@test.local", role: "CUSTOMER" });
    server = await startTestApp(db, { STRIPE_SECRET_KEY: "sk_test_modulo_c", STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET });
    for (const [key, email] of Object.entries({ customer: "cliente-cupon@test.local", customer2: "cliente-cupon-2@test.local", ownerA: A.ownerEmail, managerA: A.managerEmail, ownerP: P.ownerEmail, ownerF: F.ownerEmail })) {
      tokens[key] = await login(server.baseUrl, email);
    }
  });

  afterAll(async () => {
    await server?.close();
    await db?.drop();
  });

  it("alta de cupones: FREE → 402 (desde PLUS); código único por empresa sin distinguir mayúsculas; solo el propietario", async () => {
    const free = await as<{ code: string; details: { requiredPlan: string } }>("ownerF", "POST", "/api/admin/coupons", { companyId: F.companyId, code: "GRATIS", kind: "PERCENT", value: 5 });
    expect(free.status).toBe(402);
    expect(free.body).toMatchObject({ code: "PLAN_LIMIT_FEATURE", details: { requiredPlan: "PLUS" } });
    const pct = await as<Coupon>("ownerA", "POST", "/api/admin/coupons", { companyId: A.companyId, code: "pct10", kind: "PERCENT", value: 10, minSubtotal: 50 });
    expect(pct.status).toBe(201);
    expect(pct.body).toMatchObject({ code: "PCT10", state: "ACTIVE", usesCount: 0 });
    ids.pct = pct.body.id;
    expect((await as("ownerA", "POST", "/api/admin/coupons", { companyId: A.companyId, code: "Pct10", kind: "FIXED", value: 5 })).status).toBe(409);
    expect((await as("ownerA", "POST", "/api/admin/coupons", { companyId: A.companyId, code: "MAL", kind: "PERCENT", value: 150 })).status).toBe(400);
    const fix = await as<Coupon>("ownerA", "POST", "/api/admin/coupons", { companyId: A.companyId, code: "FIX30", kind: "FIXED", value: 30, maxUses: 1 });
    ids.fix = fix.body.id;
    expect((await as("managerA", "GET", `/api/admin/coupons?companyId=${A.companyId}`)).status).toBe(403);
    expect((await as("ownerP", "PATCH", `/api/admin/coupons/${ids.pct}`, { active: false })).status).toBe(404);
  });

  it("cotización = mismo cálculo que la creación; cupón inválido explica el motivo", async () => {
    await fill("customer", A);
    const plain = await quote("customer", A);
    expect(plain.body).toMatchObject({ subtotal: 200, discountAmount: 0, total: 200, appliedRule: "NONE", couponsEnabled: true, pointsEnabled: true, pointsAvailable: 0 });
    const withCoupon = await quote("customer", A, { couponCode: "pct10" });
    expect(withCoupon.body).toMatchObject({ couponCode: "PCT10", couponDiscount: 20, appliedRule: "COUPON", total: 180 });
    const unknown = await quote("customer", A, { couponCode: "NOEXISTE" });
    expect(unknown.body).toMatchObject({ total: 200, couponMessage: "El cupón no existe en esta tienda." });
    const otherCompany = await quote("customer", P, { couponCode: "PCT10" }).catch(() => null);
    expect(otherCompany?.status).toBe(409); // bolsa vacía en P
  });

  it("decisión 8: con cupón el total esperado es obligatorio; si cambió → 409 TOTAL_CHANGED con la nueva cotización", async () => {
    expect((await order("customer", A, { couponCode: "PCT10" })).body.code).toBe("EXPECTED_TOTAL_REQUIRED");
    const changed = await order("customer", A, { couponCode: "PCT10", expectedTotal: 190 });
    expect(changed.status).toBe(409);
    expect(changed.body.code).toBe("TOTAL_CHANGED");
    expect(changed.body.details?.quote.total).toBe(180);
    const created = await order("customer", A, { couponCode: "PCT10", expectedTotal: 180 });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ subtotal: 200, total: 180, discountAmount: 20, couponCode: "PCT10", couponDiscount: 20, pointsRedeemed: 0 });
    ids.couponOrder = created.body.id;
    const [coupon] = await db.query<{ uses_count: number }>("select uses_count from coupons where id = $1", [ids.pct]);
    expect(coupon?.uses_count).toBe(1);
    const [payment] = await db.query<{ amount: string }>("select amount from payments where order_id = $1", [ids.couponOrder]);
    expect(payment).toBeUndefined();
  });

  it("uso por cliente agotado → 409 COUPON_INVALID; cancelar devuelve el uso", async () => {
    await fill("customer", A);
    expect((await quote("customer", A, { couponCode: "PCT10" })).body.couponMessage).toContain("Ya usaste");
    const again = await order("customer", A, { couponCode: "PCT10", expectedTotal: 180 });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("COUPON_INVALID");
    expect((await as("customer", "POST", `/api/customer/orders/${ids.couponOrder}/cancel`)).status).toBe(200);
    const [state] = await db.query<{ uses_count: number; status: string }>("select c.uses_count, r.status from coupons c join coupon_redemptions r on r.coupon_id = c.id where c.id = $1", [ids.pct]);
    expect(state).toMatchObject({ uses_count: 0, status: "RELEASED" });
    expect((await quote("customer", A, { couponCode: "PCT10" })).body.couponCode).toBe("PCT10");
  });

  it("concurrencia: el último uso de un cupón lo gana un solo pedido (FOR UPDATE)", async () => {
    await fill("customer", A, 1);
    await fill("customer2", A, 1);
    const [first, second] = await Promise.all([
      order("customer", A, { couponCode: "FIX30", expectedTotal: 70 }),
      order("customer2", A, { couponCode: "FIX30", expectedTotal: 70 }),
    ]);
    expect([first.status, second.status].sort()).toEqual([201, 409]);
    const [coupon] = await db.query<{ uses_count: number }>("select uses_count from coupons where id = $1", [ids.fix]);
    expect(coupon?.uses_count).toBe(1);
    const winner = first.status === 201 ? { who: "customer", id: first.body.id } : { who: "customer2", id: second.body.id };
    await as(winner.who, "POST", `/api/customer/orders/${winner.id}/cancel`);
  });

  it("puntos: se ganan al pasar a FULFILLED sobre el total pagado (MAX), una sola vez", async () => {
    await fill("customer", A, 3);
    const created = await order("customer", A);
    await payAndFulfill(created.body.id, "managerA");
    const loyalty = await as<LoyaltySummary>("customer", "GET", `/api/customer/loyalty?companyId=${A.companyId}`);
    expect(loyalty.body).toMatchObject({ enabled: true, balance: 30, earnPerAmount: 10, pointValue: 0.1, balanceValue: 3 });
    expect(loyalty.body.entries.map((entry) => entry.kind)).toEqual(["EARN"]);
    const [earned] = await db.query<{ n: number }>("select count(*)::int as n from loyalty_ledger where order_id = $1 and kind = 'EARN'", [created.body.id]);
    expect(earned?.n).toBe(1);
  });

  it("canje: se suma al descuento ganador con tope del 30 % del subtotal; cancelar devuelve los puntos", async () => {
    await db.query("update loyalty_accounts set balance = 1000 where customer_id = (select id from app_users where email = 'cliente-cupon@test.local')");
    await fill("customer", A);
    const capped = await quote("customer", A, { couponCode: "PCT10", pointsToRedeem: 1000 });
    // Subtotal 200: cupón 20 + puntos con tope 30 % (60 BOB = 600 puntos) → total 120.
    expect(capped.body).toMatchObject({ couponDiscount: 20, pointsMaxRedeemable: 600, pointsRedeemed: 600, pointsDiscount: 60, discountAmount: 80, total: 120 });
    expect(capped.body.pointsMessage).toContain("hasta 600");
    expect((await order("customer", A, { pointsToRedeem: 100 })).body.code).toBe("EXPECTED_TOTAL_REQUIRED");
    const created = await order("customer", A, { couponCode: "PCT10", pointsToRedeem: 600, expectedTotal: 120 });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ pointsRedeemed: 600, pointsDiscount: 60, couponDiscount: 20, total: 120 });
    expect((await as<LoyaltySummary>("customer", "GET", `/api/customer/loyalty?companyId=${A.companyId}`)).body.balance).toBe(400);
    await as("customer", "POST", `/api/customer/orders/${created.body.id}/cancel`);
    const after = await as<LoyaltySummary>("customer", "GET", `/api/customer/loyalty?companyId=${A.companyId}`);
    expect(after.body.balance).toBe(1000);
    expect(after.body.entries[0]).toMatchObject({ kind: "RETURN", points: 600 });
  });

  it("planes: PLUS tiene cupones pero no puntos; sin conexión no se usan cupones ni puntos", async () => {
    await fill("customer", P);
    const plus = await quote("customer", P, { pointsToRedeem: 10 });
    expect(plus.body).toMatchObject({ pointsEnabled: false, pointsRedeemed: 0, pointsMessage: "Los puntos no están disponibles en el plan de esta tienda." });
    const summary = await as<LoyaltySummary>("customer", "GET", `/api/customer/loyalty?companyId=${P.companyId}`);
    expect(summary.body).toMatchObject({ enabled: false, requiredPlan: "MAX" });
    expect((await quote("customer", P, { couponCode: "PCT10" })).body.couponMessage).toBe("El cupón no existe en esta tienda.");
    const offline = await as<{ code: string }>("customer", "POST", "/api/customer/orders/offline-sync", {
      clientOperationId: randomUUID(), clientCreatedAt: new Date().toISOString(), warehouseId: P.warehouseId, fulfillmentType: "PICKUP", items: [{ variantId: P.variantId, quantity: 1 }], couponCode: "PCT10",
    });
    expect(offline.status).toBe(422);
    expect(offline.body.code).toBe("OFFLINE_DISCOUNT_NOT_ALLOWED");
    expect((await as("customer2", "GET", `/api/customer/loyalty?companyId=${A.companyId}`)).status).toBe(200);
  });

  it("webhook de Stripe: monto o moneda distintos al pedido → PENDING_REVIEW; iguales → PAID", async () => {
    await fill("customer", A, 1);
    const created = await order("customer", A);
    const sign = (payload: string) => { const t = Math.floor(Date.now() / 1000); return `t=${t},v1=${createHmac("sha256", WEBHOOK_SECRET).update(`${t}.${payload}`).digest("hex")}`; };
    const stripePayment = async (session: string) => {
      const customerId = (await db.query<{ id: string }>("select id from app_users where email = 'cliente-cupon@test.local'"))[0]!.id;
      const id = randomUUID();
      await db.query("update payments set status = 'CANCELLED' where order_id = $1 and status = 'PENDING'", [created.body.id]);
      await db.query(
        "insert into payments (id, order_id, method, status, amount, currency, provider, external_reference, created_by, created_at, updated_at) values ($1, $2, 'WEB', 'PENDING', $3, 'BOB', 'STRIPE', $4, $5, now(), now())",
        [id, created.body.id, created.body.total, session, customerId],
      );
      return id;
    };
    const send = async (session: string, amountTotal: number, currency: string) => {
      const payload = JSON.stringify({ id: `evt_${randomUUID()}`, type: "checkout.session.completed", data: { object: { id: session, payment_status: "paid", amount_total: amountTotal, currency } } });
      const response = await fetch(`${server.baseUrl}/api/payments/stripe/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "stripe-signature": sign(payload) }, body: payload });
      return response.status;
    };
    const cents = Math.round(created.body.total * 100);
    const wrong = await stripePayment("cs_test_wrong");
    expect(await send("cs_test_wrong", cents - 100, "bob")).toBeLessThan(300);
    expect((await db.query<{ status: string }>("select status from payments where id = $1", [wrong]))[0]?.status).toBe("PENDING_REVIEW");
    const currency = await stripePayment("cs_test_currency");
    expect(await send("cs_test_currency", cents, "usd")).toBeLessThan(300);
    expect((await db.query<{ status: string }>("select status from payments where id = $1", [currency]))[0]?.status).toBe("PENDING_REVIEW");
    const right = await stripePayment("cs_test_right");
    expect(await send("cs_test_right", cents, "bob")).toBeLessThan(300);
    expect((await db.query<{ status: string }>("select status from payments where id = $1", [right]))[0]?.status).toBe("PAID");
  });
});
