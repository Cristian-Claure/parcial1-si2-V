#!/usr/bin/env node
// Datos de demostración del módulo C (cupones y puntos), por la API REAL, en VÉLORA, Casa Montalvo,
// Ímpetu Sport y Brote:
//   1. Cupones de ejemplo por tienda: BIENVENIDA10 (10 %, tope 50 BOB, mín. 100), ENVIO20 (20 BOB fijo,
//      mín. 150, 200 usos), <TIENDA>VIP15 (15 %, mín. 300, vence en 60 días) y VERANO25 (ya vencido).
//   2. Puntos: tres clientes sintéticos por tienda compran por la API (PICKUP + efectivo), el propietario
//      confirma el pago y entrega el pedido → los puntos se ganan al pasar a FULFILLED (solo plan MAX).
//      El primero usa BIENVENIDA10 con la cotización y el total esperado (decisión 8).
// SQL: solo LECTURA (elegir clientes y saber si la tienda ya está sembrada). Idempotente: los cupones se
// crean una vez por código y una tienda con 3 o más movimientos EARN no vuelve a comprar.
//
// Variables (del .env raíz; nunca se imprimen): VELORA_DEMO_API_BASE, DATABASE_URL, VELORA_SEED_OWNER_EMAIL/PASSWORD
// y VELORA_TRAMA_OWNER_PASSWORD.
//
//   node scripts/seed-coupons.mjs

import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const pg = createRequire(join(ROOT, "packages/database/package.json"))("pg");
const fileEnv = existsSync(join(ROOT, ".env"))
  ? Object.fromEntries(readFileSync(join(ROOT, ".env"), "utf8").split(/\r?\n/).filter((line) => line && !line.startsWith("#") && line.includes("="))
    .map((line) => [line.slice(0, line.indexOf("=")).trim(), line.slice(line.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]))
  : {};
const env = (name) => process.env[name] ?? fileEnv[name];
const BASE = (env("VELORA_DEMO_API_BASE") ?? env("VELORA_SEED_API_BASE") ?? "http://127.0.0.1:18080").replace(/\/$/, "");
const CUSTOMER_PASSWORD = "SeedCliente2026";
const DAY = 86_400_000;

const STORES = [
  { slug: "velora", tag: "VELORA", owner: () => env("VELORA_SEED_OWNER_EMAIL"), password: () => env("VELORA_SEED_OWNER_PASSWORD") },
  { slug: "casa-montalvo", tag: "MONTALVO", owner: () => "rodrigo.salvatierra@trama.seed.local", password: () => env("VELORA_TRAMA_OWNER_PASSWORD") },
  { slug: "impetu-sport", tag: "IMPETU", owner: () => "rodrigo.salvatierra@trama.seed.local", password: () => env("VELORA_TRAMA_OWNER_PASSWORD") },
  { slug: "brote", tag: "BROTE", owner: () => "mariana.eguez@trama.seed.local", password: () => env("VELORA_TRAMA_OWNER_PASSWORD") },
];
const coupons = (tag) => [
  { code: "BIENVENIDA10", description: "10 % en tu primera compra (tope 50 BOB)", kind: "PERCENT", value: 10, maxDiscount: 50, minSubtotal: 100, maxUsesPerCustomer: 1 },
  { code: "ENVIO20", description: "20 BOB de descuento desde 150 BOB", kind: "FIXED", value: 20, minSubtotal: 150, maxUses: 200, maxUsesPerCustomer: 2 },
  { code: `${tag}VIP15`, description: "15 % para clientes frecuentes", kind: "PERCENT", value: 15, minSubtotal: 300, maxUsesPerCustomer: 3, endsAt: new Date(Date.now() + 60 * DAY).toISOString() },
  { code: "VERANO25", description: "Campaña de verano (vencida)", kind: "PERCENT", value: 25, minSubtotal: 0, maxUsesPerCustomer: 1, startsAt: new Date(Date.now() - 90 * DAY).toISOString(), endsAt: new Date(Date.now() - 30 * DAY).toISOString() },
];

async function http(method, path, { token, body, headers = {} } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data, text };
}
async function ok(method, path, options) {
  const result = await http(method, path, options);
  if (result.status >= 300) throw new Error(`${method} ${path} → ${result.status}: ${String(result.text).slice(0, 180)}`);
  return result.data;
}
const tokens = new Map();
async function login(email, password) {
  if (tokens.has(email)) return tokens.get(email);
  if (!password) throw new Error(`Falta la contraseña de ${email} en el entorno.`);
  let result = await http("POST", "/api/auth/login", { body: { email, password } });
  for (let attempt = 0; result.status === 429 && attempt < 5; attempt += 1) {
    console.log("  … límite de inicios de sesión, esperando 61 s");
    await new Promise((resolve) => setTimeout(resolve, 61_000));
    result = await http("POST", "/api/auth/login", { body: { email, password } });
  }
  if (result.status !== 200) return null;
  tokens.set(email, result.data.accessToken);
  return result.data.accessToken;
}

async function main() {
  const database = new pg.Client({ connectionString: env("DATABASE_URL") });
  await database.connect();
  try {
    for (const store of STORES) {
      const owner = await login(store.owner(), store.password());
      if (!owner) throw new Error(`No se pudo iniciar sesión como propietario de ${store.slug}.`);
      const company = (await ok("GET", "/api/admin/companies", { token: owner })).find((entry) => entry.slug === store.slug);
      if (!company) { console.log(`· ${store.slug}: no existe`); continue; }
      // 1) Cupones (una vez por código).
      const existing = new Set((await ok("GET", `/api/admin/coupons?companyId=${company.id}`, { token: owner })).map((coupon) => coupon.code));
      let created = 0;
      for (const coupon of coupons(store.tag)) {
        if (existing.has(coupon.code)) continue;
        await ok("POST", "/api/admin/coupons", { token: owner, body: { companyId: company.id, ...coupon } });
        created += 1;
      }
      // 2) Puntos por compras reales entregadas.
      const [{ n: earned }] = (await database.query("select count(*)::int as n from loyalty_ledger where company_id = $1 and kind = 'EARN'", [company.id])).rows;
      if (earned >= 3) { console.log(`✓ ${company.name}: ${created} cupones nuevos; puntos ya sembrados (${earned} movimientos)`); continue; }
      const customers = (await database.query(`
        select distinct u.email from orders o join warehouses w on w.id = o.warehouse_id join stores s on s.id = w.store_id join app_users u on u.id = o.customer_id
        where s.company_id = $1 and o.status = 'FULFILLED' and u.email like '%@clientes.seed.velora.local' order by u.email limit 12`, [company.id])).rows.map((row) => row.email);
      const products = (await ok("GET", `/api/catalog/products?companyId=${company.id}`)).filter((product) => product.variants.some((variant) => variant.active));
      let fulfilled = 0;
      for (const email of customers) {
        if (fulfilled >= 3) break;
        const token = await login(email, CUSTOMER_PASSWORD);
        if (!token) continue;
        const cart = await ok("GET", `/api/customer/cart?companyId=${company.id}`, { token });
        if (cart.items.length) continue; // no tocar bolsas reales
        let order = null;
        for (const product of products.slice(fulfilled * 3, fulfilled * 3 + 9)) {
          const variant = product.variants.find((entry) => entry.active);
          const added = await http("POST", "/api/customer/cart/items", { token, body: { companyId: company.id, variantId: variant.id, quantity: 1 } });
          if (added.status >= 300) continue;
          const warehouses = await ok("GET", `/api/customer/checkout/warehouses?companyId=${company.id}`, { token });
          const warehouse = warehouses.find((entry) => entry.pickupEligible);
          if (!warehouse) { const item = added.data.items.find((entry) => entry.variantId === variant.id); if (item) await http("DELETE", `/api/customer/cart/items/${item.id}`, { token }); continue; }
          const quote = await ok("POST", "/api/customer/checkout/quote", { token, body: { companyId: company.id, ...(fulfilled === 0 ? { couponCode: "BIENVENIDA10" } : {}) } });
          const useCoupon = quote.appliedRule === "COUPON";
          order = await ok("POST", "/api/customer/orders", { token, body: { companyId: company.id, warehouseId: warehouse.warehouseId, fulfillmentType: "PICKUP", notes: "Compra de demostración de fidelización.", ...(useCoupon ? { couponCode: "BIENVENIDA10", expectedTotal: quote.total } : {}) }, headers: { "Idempotency-Key": randomUUID() } });
          break;
        }
        if (!order) continue;
        const payment = await ok("POST", `/api/customer/orders/${order.id}/payments`, { token, body: { method: "CASH" } });
        await ok("POST", `/api/admin/payments/${payment.id}/confirm`, { token: owner, body: {} });
        await ok("POST", `/api/admin/orders/${order.id}/fulfill`, { token: owner, body: {} });
        fulfilled += 1;
      }
      console.log(`✓ ${company.name}: ${created} cupones nuevos; ${fulfilled} compras entregadas con puntos`);
    }
  } finally {
    await database.end();
  }
}

main().catch((error) => { console.error(`✗ ${error.message}`); process.exit(1); });
