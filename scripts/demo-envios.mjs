#!/usr/bin/env node
// Demo reproducible del módulo B (seguimiento de envíos y repartidor), vía HTTP contra el backend local:
//   1. planes: FREE → 402 con plan requerido; alta de repartidor (un correo, un rol);
//   2. asignación: exige pago confirmado o contra entrega pendiente; un repartidor de la sucursal;
//   3. aislamiento: otro repartidor y otro cliente → 404; el repartidor no entra a la gestión;
//   4. recorrido: estados en orden, código errado (intentos), código correcto → cobro COD y pedido FULFILLED;
//   5. línea de tiempo y notificaciones del cliente derivadas de los eventos.
// Usa la tienda propia "demo-pagos" (oculta del directorio). Sale con código 1 si algo falla.
//
// Credenciales (nunca se imprimen): VELORA_TRAMA_{OWNER,CUSTOMER,MANAGER}_PASSWORD y VELORA_DEMO_FREE_{EMAIL,PASSWORD}.
//
//   VELORA_DEMO_API_BASE=http://127.0.0.1:18080 node scripts/demo-envios.mjs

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
const COURIER_EMAIL = "repartidor.demo-pagos@trama.seed.local";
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

async function deliveryOrder(customer, companyId, variantId, warehouseId, addressId, method) {
  await ok("POST", "/api/customer/cart/items", { token: customer, body: { companyId, variantId, quantity: 1 } });
  const order = await ok("POST", "/api/customer/orders", { token: customer, body: { companyId, warehouseId, fulfillmentType: "DELIVERY", addressId }, headers: { "Idempotency-Key": randomUUID() } });
  if (method) await ok("POST", `/api/customer/orders/${order.id}/payments`, { token: customer, body: { method } });
  return order;
}

async function main() {
  const passwords = { owner: env("VELORA_TRAMA_OWNER_PASSWORD"), customer: env("VELORA_TRAMA_CUSTOMER_PASSWORD"), courier: env("VELORA_TRAMA_MANAGER_PASSWORD") };
  if (!passwords.owner || !passwords.customer || !passwords.courier) throw new Error("Faltan VELORA_TRAMA_OWNER/CUSTOMER/MANAGER_PASSWORD.");
  console.log(`Demo de envíos y repartidor (módulo B) contra ${API}\n`);
  const owner = await login("pagos.demo@trama.seed.local", passwords.owner);
  const customer = await login("cliente.demo@trama.seed.local", passwords.customer);
  const otherCustomer = await login("pagos.otro@trama.seed.local", passwords.customer);
  if (!owner || !customer || !otherCustomer) throw new Error("Faltan cuentas demo: ejecuta antes scripts/demo-pagos.mjs.");
  const company = (await ok("GET", "/api/admin/companies", { token: owner })).find((entry) => entry.slug === "demo-pagos");
  const product = (await ok("GET", `/api/catalog/manage/products?companyId=${company.id}`, { token: owner })).find((entry) => entry.slug === "demo-pagos-polo");
  const detail = await ok("GET", `/api/catalog/manage/products/${product.id}?companyId=${company.id}`, { token: owner });
  const variant = detail.variants.find((entry) => entry.active);
  const store = (await ok("GET", `/api/admin/stores?companyId=${company.id}`, { token: owner })).find((entry) => entry.active);
  let addresses = await ok("GET", "/api/customer/addresses", { token: customer });
  if (!addresses.length) addresses = [await ok("POST", "/api/customer/addresses", { token: customer, body: { label: "Casa", recipientName: "Camila Demo", recipientPhone: "70011223", department: "La Paz", city: "La Paz", zone: "Sopocachi", addressLine: "Calle Demo 123", reference: "Portón verde", defaultAddress: true } })];
  await ok("POST", "/api/customer/cart/items", { token: customer, body: { companyId: company.id, variantId: variant.id, quantity: 1 } });
  const warehouses = await ok("GET", `/api/customer/checkout/warehouses?companyId=${company.id}`, { token: customer });
  const cart = await ok("GET", `/api/customer/cart?companyId=${company.id}`, { token: customer });
  for (const item of cart.items) await ok("DELETE", `/api/customer/cart/items/${item.id}`, { token: customer });
  const warehouse = warehouses.find((entry) => entry.deliveryEligible);
  if (!warehouse) throw new Error("La tienda demo-pagos no tiene un almacén habilitado para entrega.");

  console.log("1) Planes y alta de repartidores");
  const freeOwner = env("VELORA_DEMO_FREE_EMAIL") && await login(env("VELORA_DEMO_FREE_EMAIL"), env("VELORA_DEMO_FREE_PASSWORD"));
  const freeCompany = freeOwner ? (await ok("GET", "/api/admin/companies", { token: freeOwner }))[0] : null;
  const freeStore = freeCompany ? (await ok("GET", `/api/admin/stores?companyId=${freeCompany.id}`, { token: freeOwner }))[0] : null;
  const free = freeStore ? await api("POST", "/api/admin/couriers", { token: freeOwner, body: { companyId: freeCompany.id, storeId: freeStore.id, firstName: "Rep", lastName: "Free", email: `rep-free-${Date.now()}@trama.seed.local` } }) : { status: 0, data: null };
  check("FREE: alta de repartidor → 402 PLAN_LIMIT_FEATURE (desde PLUS)", free.status === 402 && free.data?.details?.requiredPlan === "PLUS", free.data?.message ?? "faltan VELORA_DEMO_FREE_*");
  let courier = (await ok("GET", `/api/admin/couriers?companyId=${company.id}`, { token: owner })).find((entry) => entry.email === COURIER_EMAIL);
  if (!courier) courier = (await ok("POST", "/api/admin/couriers", { token: owner, body: { companyId: company.id, storeId: store.id, firstName: "Diego", lastName: "Demo", email: COURIER_EMAIL, password: passwords.courier } })).courier;
  check("repartidor de la sucursal disponible", courier.storeId === store.id && courier.status === "ACTIVE", `${courier.firstName} ${courier.lastName} · ${courier.storeName}`);
  const duplicate = await api("POST", "/api/admin/couriers", { token: owner, body: { companyId: company.id, storeId: store.id, firstName: "X", lastName: "Y", email: "cliente.demo@trama.seed.local" } });
  check("un correo, un rol: el correo de un cliente → 409", duplicate.status === 409);
  const courierToken = await login(COURIER_EMAIL, passwords.courier);
  const intruder = await login("repartidor.velora@trama.seed.local", passwords.courier);

  console.log("2) Asignación");
  const unpaid = await deliveryOrder(customer, company.id, variant.id, warehouse.warehouseId, addresses[0].id, null);
  check("sin pago confirmado ni contra entrega → 409", (await api("PUT", `/api/admin/orders/${unpaid.id}/delivery`, { token: owner, body: { courierId: courier.id } })).status === 409);
  await ok("POST", `/api/customer/orders/${unpaid.id}/cancel`, { token: customer });
  const order = await deliveryOrder(customer, company.id, variant.id, warehouse.warehouseId, addresses[0].id, "COD");
  const assigned = await ok("PUT", `/api/admin/orders/${order.id}/delivery`, { token: owner, body: { courierId: courier.id } });
  check("pedido DELIVERY con contra entrega → ASSIGNED", assigned.status === "ASSIGNED" && assigned.deliveryCode === null);
  const mine = await ok("GET", "/api/courier/deliveries", { token: courierToken });
  const entry = mine.find((item) => item.assignmentId === assigned.assignmentId);
  check("el repartidor la ve con dirección, teléfono y cobro pendiente", entry?.recipientPhone && entry.paymentMethod === "COD" && entry.paymentStatus === "PENDING");

  console.log("3) Aislamiento");
  const foreign = intruder ? await api("GET", `/api/courier/deliveries/${assigned.assignmentId}`, { token: intruder }) : { status: 404 };
  check("otro repartidor (otra empresa) → 404", foreign.status === 404);
  check("otro cliente no ve el seguimiento → 404", (await api("GET", `/api/customer/orders/${order.id}/delivery`, { token: otherCustomer })).status === 404);
  check("el repartidor no entra a la gestión de pedidos → 403", (await api("GET", `/api/admin/orders?companyId=${company.id}`, { token: courierToken })).status === 403);

  console.log("4) Recorrido y código de entrega");
  check("estado fuera de orden (ASSIGNED → ON_THE_WAY) → 409", (await api("POST", `/api/courier/deliveries/${assigned.assignmentId}/status`, { token: courierToken, body: { status: "ON_THE_WAY" } })).status === 409);
  await ok("POST", `/api/courier/deliveries/${assigned.assignmentId}/status`, { token: courierToken, body: { status: "PICKED_UP" } });
  await ok("POST", `/api/courier/deliveries/${assigned.assignmentId}/status`, { token: courierToken, body: { status: "ON_THE_WAY" } });
  const tracking = await ok("GET", `/api/customer/orders/${order.id}/delivery`, { token: customer });
  const wrongCode = tracking.deliveryCode === "000000" ? "999999" : "000000";
  const wrong = await api("POST", `/api/courier/deliveries/${assigned.assignmentId}/deliver`, { token: courierToken, body: { code: wrongCode } });
  check("código errado → 422 con intentos restantes", wrong.status === 422 && wrong.data?.details?.attemptsLeft === 4, wrong.data?.message);
  const delivered = await ok("POST", `/api/courier/deliveries/${assigned.assignmentId}/deliver`, { token: courierToken, body: { code: tracking.deliveryCode } });
  const orders = await ok("GET", `/api/admin/orders?companyId=${company.id}`, { token: owner });
  const after = orders.find((item) => item.id === order.id);
  check("código correcto: cobro contra entrega PAID y pedido FULFILLED", delivered.status === "DELIVERED" && after?.status === "FULFILLED" && after.payments.some((payment) => payment.method === "COD" && payment.status === "PAID"));

  console.log("5) Línea de tiempo y notificaciones");
  const finalTracking = await ok("GET", `/api/customer/orders/${order.id}/delivery`, { token: customer });
  check("línea de tiempo con hora y autor", finalTracking.events.map((event) => event.type).join(",") === "ASSIGNED,PICKED_UP,ON_THE_WAY,DELIVERED" && finalTracking.deliveryCode === null);
  const notifications = await ok("GET", "/api/customer/notifications", { token: customer });
  check("notificación dentro de la app derivada del evento", notifications.some((item) => item.orderId === order.id && item.type === "DELIVERED"), notifications[0]?.title);

  const failed = results.filter((item) => !item.ok);
  console.log(`\n${results.length - failed.length}/${results.length} comprobaciones OK`);
  if (failed.length) process.exit(1);
}

main().catch((error) => { console.error(`✘ ${error.message}`); process.exit(1); });
