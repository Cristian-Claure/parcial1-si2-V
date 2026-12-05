#!/usr/bin/env node
// Reseñas de demostración (módulo A) para VÉLORA, Casa Montalvo, Ímpetu Sport y Brote, por la API REAL:
//   1. Lee (SQL de solo lectura) clientes sintéticos con pedidos FULFILLED de cada producto elegido.
//   2. Cada cliente crea su reseña con PUT /api/customer/products/:id/review (elegibilidad real).
//   3. El propietario modera con /api/admin/reviews/:id/{publish|reject}: la mayoría se publica,
//      dos quedan PENDING y una se rechaza con motivo por tienda. Publicar dispara, en el servidor,
//      el resumen con IA cuando un producto llega a 5 publicadas (solo 2 productos por tienda, costo acotado).
//   4. Única escritura SQL: columnas de FECHA de product_reviews (created/updated/moderated/published_at),
//      para que cada reseña quede días después de la entrega de su pedido (nunca estados ni textos).
// Idempotente: una reseña existente no se vuelve a crear ni a moderar si ya tiene su estado final, y las
// fechas se calculan de forma determinista (re-ejecutar deja los mismos valores).
//
// Variables (del .env raíz; nunca se imprimen): VELORA_DEMO_API_BASE o VELORA_SEED_API_BASE, DATABASE_URL,
// VELORA_SEED_OWNER_EMAIL/PASSWORD (VÉLORA) y VELORA_TRAMA_OWNER_PASSWORD (tiendas Trama).
//
//   node scripts/seed-reviews.mjs [--dry-run]

import { createHash } from "node:crypto";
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
const DRY = process.argv.includes("--dry-run");
/** Contraseña de los clientes sintéticos (la misma que usan los seeds de historial). */
const CUSTOMER_PASSWORD = "SeedCliente2026";

const STORES = [
  { slug: "velora", owner: () => env("VELORA_SEED_OWNER_EMAIL"), password: () => env("VELORA_SEED_OWNER_PASSWORD") },
  { slug: "casa-montalvo", owner: () => "rodrigo.salvatierra@trama.seed.local", password: () => env("VELORA_TRAMA_OWNER_PASSWORD") },
  { slug: "impetu-sport", owner: () => "rodrigo.salvatierra@trama.seed.local", password: () => env("VELORA_TRAMA_OWNER_PASSWORD") },
  { slug: "brote", owner: () => "mariana.eguez@trama.seed.local", password: () => env("VELORA_TRAMA_OWNER_PASSWORD") },
];
/** Por tienda: 2 productos con 6 reseñas (llegan a 5 publicadas → resumen IA) y 1 con 4 (sin resumen). */
const PLAN = [6, 6, 4];

const TEXTS = {
  5: [["Excelente compra", "La tela es suave y el calce es perfecto. Llegó bien empaquetado."], ["Me encantó", "Tal como en las fotos, la talla es exacta. Volvería a comprar."], ["Muy recomendable", "Buena calidad de costuras y el color no se destiñe tras varios lavados."], [null, "Cómoda para todo el día y combina con todo."]],
  4: [["Muy buena", "Buena calidad, aunque el color es un poco más oscuro que en la foto."], ["Buen producto", "Calza bien; la entrega tardó un día más de lo previsto."], [null, "Me gusta mucho, pero la manga me queda algo larga."], ["Conforme", "Material resistente; ojalá hubiera más colores."]],
  3: [["Regular", "Está bien por el precio, pero la tela es más delgada de lo que esperaba."], [null, "La talla viene un poco pequeña; recomiendo pedir una más."]],
  2: [["No me convenció", "Se arrugó mucho después del primer lavado."]],
  1: [["Decepcionante", "La costura lateral se soltó a la semana."]],
};
const RATINGS = [5, 4, 5, 3, 4, 5, 2, 4, 5, 1, 4, 5];

const hash = (text) => createHash("sha256").update(text).digest().readUInt32BE(0);
const pick = (list, key) => list[hash(key) % list.length];

async function http(method, path, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
}

const tokens = new Map();
async function login(email, password) {
  if (tokens.has(email)) return tokens.get(email);
  if (!password) throw new Error(`Falta la contraseña de ${email} en el entorno.`);
  let result = await http("POST", "/api/auth/login", { body: { email, password } });
  // El login tiene límite por ventana (VELORA_AUTH_RATE_LIMIT_*): se espera y se reintenta.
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
  const totals = { created: 0, existing: 0, published: 0, rejected: 0, pending: 0, skipped: 0 };
  try {
    for (const store of STORES) {
      const [company] = (await database.query("select id, name from companies where slug = $1", [store.slug])).rows;
      if (!company) { console.log(`· ${store.slug}: no existe, se omite`); continue; }
      const ownerToken = await login(store.owner(), store.password());
      if (!ownerToken) throw new Error(`No se pudo iniciar sesión como propietario de ${store.slug}.`);
      // Productos más entregados de la tienda (ventas ECOMMERCE FULFILLED a clientes sintéticos).
      const products = (await database.query(`
        select p.id, p.name, count(distinct o.customer_id)::int as buyers
        from orders o join order_items oi on oi.order_id = o.id join product_variants v on v.id = oi.variant_id
        join products p on p.id = v.product_id join app_users u on u.id = o.customer_id
        where p.company_id = $1 and o.status = 'FULFILLED' and o.order_channel = 'ECOMMERCE' and p.status = 'ACTIVE'
          and u.email like '%@clientes.seed.velora.local'
        group by p.id, p.name having count(distinct o.customer_id) >= 6 order by buyers desc, p.name limit ${PLAN.length}`, [company.id])).rows;
      let index = 0;
      for (const [position, product] of products.entries()) {
        const buyers = (await database.query(`
          select u.email, max(o.fulfilled_at) as fulfilled_at
          from orders o join order_items oi on oi.order_id = o.id join product_variants v on v.id = oi.variant_id join app_users u on u.id = o.customer_id
          where v.product_id = $1 and o.status = 'FULFILLED' and u.email like '%@clientes.seed.velora.local'
          group by u.email order by md5(u.email || $1::text) limit $2`, [product.id, PLAN[position]])).rows;
        for (const [n, buyer] of buyers.entries()) {
          index += 1;
          const rating = RATINGS[(hash(buyer.email + product.id) + n) % RATINGS.length];
          const [title, body] = pick(TEXTS[rating], buyer.email + product.id);
          // Estado objetivo: la 1.ª reseña del 3.er producto se rechaza; las 2 últimas del 3.er producto quedan PENDING.
          const target = position === 2 && n === 0 ? "REJECTED" : position === 2 && n >= PLAN[2] - 2 ? "PENDING" : "PUBLISHED";
          if (DRY) { console.log(`  [dry] ${store.slug} · ${product.name} · ${rating}★ → ${target}`); continue; }
          const token = await login(buyer.email, CUSTOMER_PASSWORD);
          if (!token) { totals.skipped += 1; continue; }
          const mine = await http("GET", `/api/customer/products/${product.id}/review`, { token });
          let review = mine.data?.review ?? null;
          if (!review) {
            const created = await http("PUT", `/api/customer/products/${product.id}/review`, { token, body: { rating, title, body: target === "REJECTED" ? `${body} Escríbanme al 7${String(hash(buyer.email)).slice(0, 7)}.` : body } });
            if (created.status !== 200) { totals.skipped += 1; console.log(`  ! ${store.slug}: reseña rechazada por la API (${created.status})`); continue; }
            review = created.data;
            totals.created += 1;
          } else totals.existing += 1;
          if (review.status === "PENDING" && target === "PUBLISHED") {
            const result = await http("POST", `/api/admin/reviews/${review.id}/publish`, { token: ownerToken, body: {} });
            if (result.status === 200) totals.published += 1;
          } else if (review.status === "PENDING" && target === "REJECTED") {
            const result = await http("POST", `/api/admin/reviews/${review.id}/reject`, { token: ownerToken, body: { reason: "Incluye datos de contacto personales; edítala sin tu teléfono para publicarla." } });
            if (result.status === 200) totals.rejected += 1;
          } else if (target === "PENDING") totals.pending += 1;
          // Fechas coherentes y deterministas: 1-9 días después de la entrega; moderada 1 día después.
          const created = new Date(new Date(buyer.fulfilled_at).getTime() + (1 + (hash(review.id) % 9)) * 86_400_000 + (hash(`h${review.id}`) % 36_000) * 1000);
          const capped = new Date(Math.min(created.getTime(), Date.now() - 2 * 3_600_000));
          const moderated = new Date(Math.min(capped.getTime() + 86_400_000, Date.now() - 3_600_000));
          await database.query(`
            update product_reviews set created_at = $2::timestamptz, updated_at = case when status = 'PENDING' then $2::timestamptz else $3::timestamptz end,
              moderated_at = case when moderated_at is null then null else $3::timestamptz end,
              published_at = case when published_at is null then null else $3::timestamptz end
            where id = $1`, [review.id, capped.toISOString(), moderated.toISOString()]);
        }
      }
      console.log(`✓ ${company.name}: ${products.length} productos con reseñas`);
    }
  } finally {
    await database.end();
  }
  console.log(`Reseñas creadas ${totals.created} · ya existentes ${totals.existing} · publicadas ahora ${totals.published} · rechazadas ${totals.rejected} · pendientes ${totals.pending} · omitidas ${totals.skipped}`);
  console.log("El resumen con IA se genera en el servidor al llegar a 5 reseñas publicadas (ver log del backend).");
}

main().catch((error) => { console.error(`✗ ${error.message}`); process.exit(1); });
