#!/usr/bin/env node
// Demo reproducible del módulo C (cupones y fidelización), vía HTTP contra el backend local:
//   1. planes: FREE → 402 (cupones desde PLUS); PLUS sin puntos; aislamiento entre propietarios;
//   2. cotización = creación: cupón válido/inválido, total esperado obligatorio (400) y 409 TOTAL_CHANGED;
//   3. el pedido guarda lo aplicado y el QR cobra exactamente el total cotizado; cancelar devuelve el uso;
//   4. sin conexión no hay cupones ni puntos (422);
//   5. MAX (VÉLORA): puntos ganados al entregar, canje sumado al ganador con tope del 30 % y devolución al cancelar.
// Usa la tienda propia "demo-pagos" (PLUS, oculta del directorio) y una compra real en VÉLORA (MAX).
// Sale con código 1 si algo falla.
//
// Credenciales (nunca se imprimen): VELORA_TRAMA_{OWNER,CUSTOMER}_PASSWORD, VELORA_SEED_OWNER_{EMAIL,PASSWORD}
// y VELORA_DEMO_FREE_{EMAIL,PASSWORD}.
//
//   VELORA_DEMO_API_BASE=http://127.0.0.1:18080 node scripts/demo-cupones.mjs

import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const fileEnv = (() => {
  const file = join(ROOT, ".env");
  if (!existsSync(file)) return {};
  return Object.fromEntries(readFileSync(file, "utf8").split(/\r?\n/).filter((line) => line && !line.startsWith("#") && line.includes("="))
    .map((line) => [line.slice(0, line.indexOf("=")).trim(), line.slice(line.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]));
})();
const env = (name) => process.env[name]?.trim() || fileEnv[name] || "";
const API = (env("VELORA_DEMO_API_BASE") || "http://127.0.0.1:8080").replace(/\/$/, "");
const results = [];

function check(label, ok, detail = "") {
  results.push({ label, ok: Boolean(ok) });
  console.log(`  ${ok ? "✔" : "✘"} ${label}${detail ? ` — ${detail}` : ""}`);
}
async function api(method, path, { token, body, headers = {} } = {}) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data, text };
}
async function ok(method, path, options) {
  const result = await api(method, path, options);
  if (result.status >= 300) throw new Error(`${method} ${path} → HTTP ${result.status}: ${String(result.text).slice(0, 200)}`);
  return result.data;
}
async function login(email, password) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const result = await api("POST", "/api/auth/login", { body: { email, password } });
    if (result.status === 200) return result.data.accessToken;
    if (result.status !== 429) return null;
    await new Promise((resolve) => setTimeout(resolve, 61_000));
  }
  return null;
}
const money = (value) => `${Number(value).toFixed(2)} BOB`;

/** Bolsa con UNA unidad del primer producto con stock de retiro; devuelve el almacén elegible. */
async function fillCart(token, companyId, quantity = 1) {
  await api("DELETE", `/api/customer/cart?companyId=${companyId}`, { token });
  for (const product of await ok("GET", `/api/catalog/products?companyId=${companyId}`)) {
    const variant = product.variants.find((entry) => entry.active);
    if (!variant) continue;
    if ((await api("POST", "/api/customer/cart/items", { token, body: { companyId, variantId: variant.id, quantity } })).status >= 300) continue;
    const warehouse = (await ok("GET", `/api/customer/checkout/warehouses?companyId=${companyId}`, { token })).find((entry) => entry.pickupEligible);
    if (warehouse) return warehouse.warehouseId;
    await api("DELETE", `/api/customer/cart?companyId=${companyId}`, { token });
  }
  throw new Error("No hay productos con stock de retiro para la demo.");
}
const createOrder = (token, companyId, warehouseId, extra = {}) => api("POST", "/api/customer/orders", { token, body: { companyId, warehouseId, fulfillmentType: "PICKUP", ...extra }, headers: { "Idempotency-Key": randomUUID() } });

async function main() {
  const passwords = { owner: env("VELORA_TRAMA_OWNER_PASSWORD"), customer: env("VELORA_TRAMA_CUSTOMER_PASSWORD") };
  if (!passwords.owner || !passwords.customer || !env("VELORA_SEED_OWNER_EMAIL")) throw new Error("Faltan VELORA_TRAMA_OWNER/CUSTOMER_PASSWORD o VELORA_SEED_OWNER_*.");
  console.log(`Demo de cupones y puntos (módulo C) contra ${API}\n`);
  const owner = await login("pagos.demo@trama.seed.local", passwords.owner);
  const otherOwner = await login("rodrigo.salvatierra@trama.seed.local", passwords.owner);
  const customer = await login("cliente.demo@trama.seed.local", passwords.customer);
  const veloraOwner = await login(env("VELORA_SEED_OWNER_EMAIL"), env("VELORA_SEED_OWNER_PASSWORD"));
  if (!owner || !otherOwner || !customer || !veloraOwner) throw new Error("Faltan cuentas demo: ejecuta antes scripts/demo-pagos.mjs.");
  const company = (await ok("GET", "/api/admin/companies", { token: owner })).find((entry) => entry.slug === "demo-pagos");
  const velora = (await ok("GET", "/api/admin/companies", { token: veloraOwner })).find((entry) => entry.slug === "velora");

  console.log("1) Planes y aislamiento");
  const freeOwner = env("VELORA_DEMO_FREE_EMAIL") && await login(env("VELORA_DEMO_FREE_EMAIL"), env("VELORA_DEMO_FREE_PASSWORD"));
  const freeCompany = freeOwner ? (await ok("GET", "/api/admin/companies", { token: freeOwner }))[0] : null;
  const free = freeCompany ? await api("POST", "/api/admin/coupons", { token: freeOwner, body: { companyId: freeCompany.id, code: "GRATIS10", kind: "PERCENT", value: 10 } }) : { status: 0, data: null };
  check("FREE: crear cupón → 402 PLAN_LIMIT_FEATURE (desde PLUS)", free.status === 402 && free.data?.details?.requiredPlan === "PLUS", free.data?.message ?? "faltan VELORA_DEMO_FREE_*");
  const list = await ok("GET", `/api/admin/coupons?companyId=${company.id}`, { token: owner });
  let coupon = list.find((entry) => entry.code === "DEMO10");
  if (!coupon) coupon = await ok("POST", "/api/admin/coupons", { token: owner, body: { companyId: company.id, code: "demo10", description: "Cupón del demo", kind: "PERCENT", value: 10, maxUsesPerCustomer: 100 } });
  check("PLUS: el propietario crea cupones (código en mayúsculas, único por tienda)", coupon.code === "DEMO10" && coupon.state === "ACTIVE");
  check("otro propietario no ve los cupones ajenos (404)", (await api("GET", `/api/admin/coupons?companyId=${company.id}`, { token: otherOwner })).status === 404);

  console.log("2) Cotización = creación (punto único de cálculo)");
  const warehouseId = await fillCart(customer, company.id, 1);
  const plain = await ok("POST", "/api/customer/checkout/quote", { token: customer, body: { companyId: company.id } });
  const quote = await ok("POST", "/api/customer/checkout/quote", { token: customer, body: { companyId: company.id, couponCode: "demo10", pointsToRedeem: 50 } });
  check("cupón 10 % aplicado en la cotización", quote.appliedRule === "COUPON" && Math.abs(quote.couponDiscount - Math.round(plain.subtotal * 10) / 100) < 0.005, `${money(quote.subtotal)} − ${money(quote.couponDiscount)} = ${money(quote.total)}`);
  check("PLUS no incluye puntos: se avisa y no se canjean", quote.pointsEnabled === false && quote.pointsRedeemed === 0 && Boolean(quote.pointsMessage));
  const invalid = await ok("POST", "/api/customer/checkout/quote", { token: customer, body: { companyId: company.id, couponCode: "NOEXISTE" } });
  check("cupón inexistente: motivo claro y sin descuento", invalid.couponMessage === "El cupón no existe en esta tienda." && invalid.total === plain.total);
  const missing = await createOrder(customer, company.id, warehouseId, { couponCode: "DEMO10" });
  check("con cupón, sin total esperado → 400 EXPECTED_TOTAL_REQUIRED", missing.status === 400 && missing.data?.code === "EXPECTED_TOTAL_REQUIRED");
  const changed = await createOrder(customer, company.id, warehouseId, { couponCode: "DEMO10", expectedTotal: quote.total + 1 });
  check("total esperado distinto → 409 TOTAL_CHANGED con la cotización nueva", changed.status === 409 && changed.data?.code === "TOTAL_CHANGED" && changed.data?.details?.quote?.total === quote.total);
  const created = await createOrder(customer, company.id, warehouseId, { couponCode: "DEMO10", expectedTotal: quote.total });
  check("pedido creado con lo aplicado guardado", created.status === 201 && created.data.total === quote.total && created.data.couponCode === "DEMO10" && created.data.couponDiscount === quote.couponDiscount);
  const usesBefore = (await ok("GET", `/api/admin/coupons?companyId=${company.id}`, { token: owner })).find((entry) => entry.id === coupon.id).usesCount;
  const qr = await ok("POST", `/api/customer/orders/${created.data.id}/payments/qr`, { token: customer });
  check("el QR cobra exactamente el total cotizado", qr.qr.amount === quote.total, money(qr.qr.amount));
  await ok("POST", `/api/customer/payments/${qr.payment.id}/cancel`, { token: customer, body: { reason: "Demo de cupones" } });
  await ok("POST", `/api/customer/orders/${created.data.id}/cancel`, { token: customer });
  const usesAfter = (await ok("GET", `/api/admin/coupons?companyId=${company.id}`, { token: owner })).find((entry) => entry.id === coupon.id).usesCount;
  check("cancelar antes de entregar devuelve el uso del cupón", usesAfter === usesBefore - 1, `${usesBefore} → ${usesAfter}`);

  console.log("3) Sin conexión");
  const offline = await api("POST", "/api/customer/orders/offline-sync", { token: customer, body: { clientOperationId: randomUUID(), clientCreatedAt: new Date().toISOString(), warehouseId, fulfillmentType: "PICKUP", items: [{ variantId: (await ok("GET", `/api/customer/cart?companyId=${company.id}`, { token: customer })).items[0]?.variantId ?? randomUUID(), quantity: 1 }], couponCode: "DEMO10" } });
  check("la sincronización rechaza cupones y puntos (422)", offline.status === 422 && offline.data?.code === "OFFLINE_DISCOUNT_NOT_ALLOWED");
  await api("DELETE", `/api/customer/cart?companyId=${company.id}`, { token: customer });

  console.log("4) Puntos en MAX (VÉLORA)");
  const before = await ok("GET", `/api/customer/loyalty?companyId=${velora.id}`, { token: customer });
  const veloraWarehouse = await fillCart(customer, velora.id, 1);
  const order = (await createOrder(customer, velora.id, veloraWarehouse)).data;
  const payment = await ok("POST", `/api/customer/orders/${order.id}/payments`, { token: customer, body: { method: "CASH" } });
  await ok("POST", `/api/admin/payments/${payment.id}/confirm`, { token: veloraOwner, body: {} });
  await ok("POST", `/api/admin/orders/${order.id}/fulfill`, { token: veloraOwner, body: {} });
  const after = await ok("GET", `/api/customer/loyalty?companyId=${velora.id}`, { token: customer });
  const expected = Math.floor(order.total / after.earnPerAmount);
  check("al pasar a FULFILLED se ganan puntos sobre el total pagado", after.balance - before.balance === expected, `+${expected} (total ${money(order.total)}, 1 punto cada ${after.earnPerAmount} BOB)`);
  if (after.balance > 0) {
    await fillCart(customer, velora.id, 1);
    const redeem = await ok("POST", "/api/customer/checkout/quote", { token: customer, body: { companyId: velora.id, pointsToRedeem: after.balance } });
    check("el canje se suma al ganador con tope del 30 % del subtotal", redeem.pointsDiscount <= Math.round(redeem.subtotal * 30) / 100 + 0.001 && redeem.total === Math.round((redeem.subtotal - redeem.automaticDiscount - redeem.couponDiscount - redeem.pointsDiscount) * 100) / 100, `${redeem.pointsRedeemed} puntos = ${money(redeem.pointsDiscount)}`);
    const withPoints = await createOrder(customer, velora.id, veloraWarehouse, { pointsToRedeem: redeem.pointsRedeemed, expectedTotal: redeem.total });
    const mid = await ok("GET", `/api/customer/loyalty?companyId=${velora.id}`, { token: customer });
    await ok("POST", `/api/customer/orders/${withPoints.data.id}/cancel`, { token: customer });
    const end = await ok("GET", `/api/customer/loyalty?companyId=${velora.id}`, { token: customer });
    check("cancelar devuelve los puntos canjeados", mid.balance === after.balance - redeem.pointsRedeemed && end.balance === after.balance, `${after.balance} → ${mid.balance} → ${end.balance}`);
  }

  const failed = results.filter((item) => !item.ok);
  console.log(`\n${results.length - failed.length}/${results.length} comprobaciones OK`);
  if (failed.length) process.exit(1);
}

main().catch((error) => { console.error(`✘ ${error.message}`); process.exit(1); });
