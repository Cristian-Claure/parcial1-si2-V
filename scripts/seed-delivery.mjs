#!/usr/bin/env node
// Datos de demostración del módulo B (envíos y repartidor), por la API REAL, para VÉLORA, Casa Montalvo,
// Ímpetu Sport y Brote:
//   1. Un repartidor por tienda (repartidor.<slug>@trama.seed.local) en la sucursal con más pedidos a domicilio.
//      Contraseña: la de los encargados demo (VELORA_TRAMA_MANAGER_PASSWORD); nunca se imprime.
//   2. Tres entregas por tienda sobre pedidos DELIVERY reservados de esa sucursal (si faltan, un cliente
//      sintético crea uno nuevo con su dirección): una "Asignada", una "En camino" y una "Entregada" con el
//      código real que ve el cliente (si el pedido no tenía pago, el cliente registra un contra entrega).
// SQL: solo LECTURA (elegir clientes sintéticos con dirección). Idempotente: una tienda que ya tiene
// 3 entregas o más no se vuelve a sembrar; el repartidor existente se reutiliza.
//
// Variables (del .env raíz; nunca se imprimen): VELORA_DEMO_API_BASE, DATABASE_URL, VELORA_SEED_OWNER_EMAIL/PASSWORD,
// VELORA_TRAMA_OWNER_PASSWORD y VELORA_TRAMA_MANAGER_PASSWORD.
//
//   node scripts/seed-delivery.mjs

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
const COURIER_PASSWORD = env("VELORA_TRAMA_MANAGER_PASSWORD");

const STORES = [
  { slug: "velora", name: "VÉLORA", owner: () => env("VELORA_SEED_OWNER_EMAIL"), password: () => env("VELORA_SEED_OWNER_PASSWORD") },
  { slug: "casa-montalvo", name: "Montalvo", owner: () => "rodrigo.salvatierra@trama.seed.local", password: () => env("VELORA_TRAMA_OWNER_PASSWORD") },
  { slug: "impetu-sport", name: "Ímpetu", owner: () => "rodrigo.salvatierra@trama.seed.local", password: () => env("VELORA_TRAMA_OWNER_PASSWORD") },
  { slug: "brote", name: "Brote", owner: () => "mariana.eguez@trama.seed.local", password: () => env("VELORA_TRAMA_OWNER_PASSWORD") },
];
const PER_STORE = 3;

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

/** Un cliente sintético con dirección crea un pedido DELIVERY en la sucursal y registra contra entrega. */
async function newDeliveryOrder(database, companyId, storeId, used) {
  const candidates = (await database.query(`
    select distinct u.email from app_users u join customer_addresses a on a.user_id = u.id
    where u.email like '%@clientes.seed.velora.local' and u.status = 'ACTIVE'
    order by u.email limit 40`)).rows.map((row) => row.email).filter((email) => !used.has(email));
  for (const email of candidates) {
    const token = await login(email, CUSTOMER_PASSWORD);
    if (!token) continue;
    const addresses = await ok("GET", "/api/customer/addresses", { token });
    if (!addresses.length) continue;
    const products = await ok("GET", `/api/catalog/products?companyId=${companyId}`);
    const cart = await ok("GET", `/api/customer/cart?companyId=${companyId}`, { token }).catch(() => null);
    if (cart?.items?.length) continue; // no tocar bolsas reales de clientes
    for (const product of products.slice(0, 12)) {
      const variant = product.variants.find((entry) => entry.active);
      if (!variant) continue;
      const added = await http("POST", "/api/customer/cart/items", { token, body: { companyId, variantId: variant.id, quantity: 1 } });
      if (added.status >= 300) continue;
      const warehouses = await ok("GET", `/api/customer/checkout/warehouses?companyId=${companyId}`, { token });
      const warehouse = warehouses.find((entry) => entry.storeId === storeId && entry.deliveryEligible);
      if (!warehouse) {
        const item = added.data.items?.find((entry) => entry.variantId === variant.id);
        if (item) await http("DELETE", `/api/customer/cart/items/${item.id}`, { token });
        continue;
      }
      const order = await ok("POST", "/api/customer/orders", { token, body: { companyId, warehouseId: warehouse.warehouseId, fulfillmentType: "DELIVERY", addressId: addresses[0].id, notes: "Pedido de demostración del seguimiento de envíos." }, headers: { "Idempotency-Key": randomUUID() } });
      await ok("POST", `/api/customer/orders/${order.id}/payments`, { token, body: { method: "COD" } });
      used.add(email);
      return { id: order.id, customerEmail: email };
    }
  }
  return null;
}

async function main() {
  if (!COURIER_PASSWORD) throw new Error("Falta VELORA_TRAMA_MANAGER_PASSWORD.");
  const database = new pg.Client({ connectionString: env("DATABASE_URL") });
  await database.connect();
  try {
    for (const store of STORES) {
      const owner = await login(store.owner(), store.password());
      if (!owner) throw new Error(`No se pudo iniciar sesión como propietario de ${store.slug}.`);
      const company = (await ok("GET", "/api/admin/companies", { token: owner })).find((entry) => entry.slug === store.slug);
      if (!company) { console.log(`· ${store.slug}: no existe`); continue; }
      const [{ n: existing }] = (await database.query("select count(*)::int as n from delivery_assignments where company_id = $1", [company.id])).rows;
      const orders = await ok("GET", `/api/admin/orders?companyId=${company.id}`, { token: owner });
      const stores = (await ok("GET", `/api/admin/stores?companyId=${company.id}`, { token: owner })).filter((entry) => entry.active);
      const reserved = orders.filter((order) => order.fulfillmentType === "DELIVERY" && order.status === "RESERVED");
      const byStore = new Map(stores.map((entry) => [entry.name, reserved.filter((order) => order.storeName === entry.name).length]));
      const main = [...stores].sort((a, b) => (byStore.get(b.name) ?? 0) - (byStore.get(a.name) ?? 0))[0];
      // 1) Repartidor de la tienda (idempotente por correo).
      const email = `repartidor.${store.slug}@trama.seed.local`;
      let courier = (await ok("GET", `/api/admin/couriers?companyId=${company.id}`, { token: owner })).find((entry) => entry.email === email);
      if (!courier) {
        courier = (await ok("POST", "/api/admin/couriers", { token: owner, body: { companyId: company.id, storeId: main.id, firstName: "Repartidor", lastName: store.name, email, password: COURIER_PASSWORD } })).courier;
      }
      if (existing >= PER_STORE) { console.log(`✓ ${company.name}: repartidor listo; ya tenía ${existing} entregas (sin cambios)`); continue; }
      const courierToken = await login(email, COURIER_PASSWORD);
      // 2) Pedidos de su sucursal: existentes con pago válido o contra entrega del cliente sintético; si faltan, nuevos.
      const used = new Set();
      const picked = [];
      for (const order of reserved.filter((entry) => entry.storeName === courier.storeName)) {
        if (picked.length >= PER_STORE) break;
        const tracking = await ok("GET", `/api/admin/orders/${order.id}/delivery`, { token: owner });
        if (tracking.status) continue;
        const paid = order.payments.some((payment) => payment.status === "PAID");
        const cod = order.payments.some((payment) => payment.status === "PENDING" && payment.method === "COD");
        const pending = order.payments.some((payment) => payment.status === "PENDING");
        if (!paid && !cod) {
          if (pending || !order.customerEmail?.endsWith("@clientes.seed.velora.local")) continue;
          const customer = await login(order.customerEmail, CUSTOMER_PASSWORD);
          if (!customer || (await http("POST", `/api/customer/orders/${order.id}/payments`, { token: customer, body: { method: "COD" } })).status >= 300) continue;
        }
        picked.push({ id: order.id, customerEmail: order.customerEmail });
        used.add(order.customerEmail);
      }
      while (picked.length < PER_STORE) {
        const created = await newDeliveryOrder(database, company.id, courier.storeId, used);
        if (!created) break;
        picked.push(created);
      }
      // 3) Asignar y avanzar: [0] asignada, [1] en camino, [2] entregada con el código del cliente.
      for (const [index, order] of picked.entries()) {
        const tracking = await ok("PUT", `/api/admin/orders/${order.id}/delivery`, { token: owner, body: { courierId: courier.id } });
        if (index === 0) continue;
        await ok("POST", `/api/courier/deliveries/${tracking.assignmentId}/status`, { token: courierToken, body: { status: "PICKED_UP" } });
        await ok("POST", `/api/courier/deliveries/${tracking.assignmentId}/status`, { token: courierToken, body: { status: "ON_THE_WAY", note: "Salida de la sucursal" } });
        if (index === 2 && order.customerEmail?.endsWith("@clientes.seed.velora.local")) {
          const customer = await login(order.customerEmail, CUSTOMER_PASSWORD);
          const code = customer ? (await ok("GET", `/api/customer/orders/${order.id}/delivery`, { token: customer })).deliveryCode : null;
          if (code) await ok("POST", `/api/courier/deliveries/${tracking.assignmentId}/deliver`, { token: courierToken, body: { code } });
        }
      }
      console.log(`✓ ${company.name}: repartidor en ${courier.storeName}; ${picked.length} entregas de ejemplo`);
    }
  } finally {
    await database.end();
  }
}

main().catch((error) => { console.error(`✗ ${error.message}`); process.exit(1); });
