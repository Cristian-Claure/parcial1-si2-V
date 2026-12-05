import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CourierDelivery, CreateCourierResponse, CustomerNotification, DeliveryTracking } from "@velora/contracts";
import { createMigratedDatabase, integrationDatabaseAvailable, type TestDatabase } from "./integration-database.js";
import { http, insertUser, login, seedTenant, startTestApp, TEST_PASSWORD, type SeededTenant, type TestApp } from "./integration-app.js";

const available = await integrationDatabaseAvailable();

describe.skipIf(!available)("módulo B · envíos y repartidor (integración)", () => {
  let db: TestDatabase;
  let server: TestApp;
  let A: SeededTenant;
  let B: SeededTenant;
  let F: SeededTenant;
  let storeA2: string;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const as = <T>(who: string, method: string, path: string, body?: unknown) => http<T>(server.baseUrl, method, path, { token: tokens[who], body });

  async function deliveryOrder(customer: string, tenant: SeededTenant, method: "COD" | null = "COD"): Promise<string> {
    await as(customer, "POST", "/api/customer/cart/items", { companyId: tenant.companyId, variantId: tenant.variantId, quantity: 1 });
    const order = await http<{ id: string }>(server.baseUrl, "POST", "/api/customer/orders", {
      token: tokens[customer], body: { companyId: tenant.companyId, warehouseId: tenant.warehouseId, fulfillmentType: "DELIVERY", addressId: ids[`address-${customer}`] }, headers: { "Idempotency-Key": randomUUID() },
    });
    if (order.status >= 300) throw new Error(`pedido DELIVERY → ${order.status} ${order.text}`);
    if (method) expect((await as(customer, "POST", `/api/customer/orders/${order.body.id}/payments`, { method })).status).toBeLessThan(300);
    return order.body.id;
  }

  beforeAll(async () => {
    db = await createMigratedDatabase("delivery");
    A = await seedTenant(db, "A", { planCode: "PLUS" });
    B = await seedTenant(db, "B", { planCode: "PLUS" });
    F = await seedTenant(db, "F", { planCode: "FREE" });
    storeA2 = randomUUID();
    await db.query("insert into stores (id, code, name, active, company_id, created_at, updated_at) values ($1, 'S_A2', 'Sucursal A2', true, $2, now(), now())", [storeA2, A.companyId]);
    await insertUser(db, { email: "manager-a2@test.local", role: "STORE_MANAGER", storeId: storeA2 });
    ids.courierA2 = await insertUser(db, { email: "courier-a2@test.local", role: "COURIER", storeId: storeA2 });
    ids.courierB = await insertUser(db, { email: "courier-b@test.local", role: "COURIER", storeId: B.storeId });
    await insertUser(db, { email: "cliente-envio@test.local", role: "CUSTOMER" });
    await insertUser(db, { email: "cliente-otro@test.local", role: "CUSTOMER" });
    server = await startTestApp(db);
    for (const [key, email] of Object.entries({
      customer: "cliente-envio@test.local", other: "cliente-otro@test.local", ownerA: A.ownerEmail, managerA: A.managerEmail, managerA2: "manager-a2@test.local",
      courierA2: "courier-a2@test.local", courierB: "courier-b@test.local", ownerF: F.ownerEmail,
    })) tokens[key] = await login(server.baseUrl, email);
    for (const who of ["customer", "other"]) {
      const address = await as<{ id: string }>(who, "POST", "/api/customer/addresses", { label: "Casa", recipientName: "Ana Pérez", recipientPhone: "70000000", department: "La Paz", city: "La Paz", zone: "Sopocachi", addressLine: "Av. 6 de Agosto 123", reference: null, defaultAddress: true });
      ids[`address-${who}`] = address.body.id;
    }
  });

  afterAll(async () => {
    await server?.close();
    await db?.drop();
  });

  it("alta de repartidores: plan FREE → 402; propietario con contraseña; encargado solo su sucursal y con contraseña generada", async () => {
    const free = await as<{ code: string; details: { requiredPlan: string } }>("ownerF", "POST", "/api/admin/couriers", { companyId: F.companyId, storeId: F.storeId, firstName: "Rep", lastName: "Free", email: "rep-free@test.local", password: "Repartidor1" });
    expect(free.status).toBe(402);
    expect(free.body).toMatchObject({ code: "PLAN_LIMIT_FEATURE", details: { requiredPlan: "PLUS" } });
    const created = await as<CreateCourierResponse>("ownerA", "POST", "/api/admin/couriers", { companyId: A.companyId, storeId: A.storeId, firstName: "Rafa", lastName: "Ruta", email: "courier-a@test.local", password: TEST_PASSWORD });
    expect(created.status).toBe(201);
    expect(created.body.initialPassword).toBeNull();
    ids.courierA = created.body.courier.id;
    expect((await as("ownerA", "POST", "/api/admin/couriers", { companyId: A.companyId, storeId: A.storeId, firstName: "X", lastName: "Y", email: A.managerEmail, password: "Repartidor1" })).status).toBe(409);
    expect((await as("managerA", "POST", "/api/manager/couriers", { companyId: A.companyId, storeId: storeA2, firstName: "X", lastName: "Y", email: "x@test.local" })).status).toBe(403);
    const generated = await as<CreateCourierResponse>("managerA", "POST", "/api/manager/couriers", { companyId: A.companyId, storeId: A.storeId, firstName: "Gen", lastName: "Erado", email: "courier-gen@test.local" });
    expect(generated.body.initialPassword).toMatch(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{12}$/);
    expect(await login(server.baseUrl, "courier-gen@test.local", generated.body.initialPassword!)).toBeTruthy();
    tokens.courierA = await login(server.baseUrl, "courier-a@test.local");
    const list = await as<{ id: string }[]>("managerA", "GET", `/api/manager/couriers?companyId=${A.companyId}`);
    expect(list.body.map((courier) => courier.id)).not.toContain(ids.courierA2);
    const listOwner = await as<{ id: string }[]>("ownerA", "GET", `/api/admin/couriers?companyId=${A.companyId}`);
    expect(listOwner.body.map((courier) => courier.id)).toContain(ids.courierA2);
  });

  it("asignación: solo DELIVERY, con pago confirmado o contra entrega pendiente, repartidor de la sucursal", async () => {
    await as("customer", "POST", "/api/customer/cart/items", { companyId: A.companyId, variantId: A.variantId, quantity: 1 });
    const pickup = await http<{ id: string }>(server.baseUrl, "POST", "/api/customer/orders", { token: tokens.customer, body: { companyId: A.companyId, warehouseId: A.warehouseId, fulfillmentType: "PICKUP" }, headers: { "Idempotency-Key": randomUUID() } });
    expect((await as("managerA", "PUT", `/api/manager/orders/${pickup.body.id}/delivery`, { courierId: ids.courierA })).status).toBe(409);
    const unpaid = await deliveryOrder("customer", A, null);
    expect((await as("managerA", "PUT", `/api/manager/orders/${unpaid}/delivery`, { courierId: ids.courierA })).status).toBe(409);
    ids.order = await deliveryOrder("customer", A);
    expect((await as("managerA", "PUT", `/api/manager/orders/${ids.order}/delivery`, { courierId: ids.courierA2 })).status).toBe(409);
    expect((await as("managerA2", "PUT", `/api/manager/orders/${ids.order}/delivery`, { courierId: ids.courierA })).status).toBe(403);
    const assigned = await as<DeliveryTracking>("managerA", "PUT", `/api/manager/orders/${ids.order}/delivery`, { courierId: ids.courierA });
    expect(assigned.status).toBe(200);
    expect(assigned.body).toMatchObject({ status: "ASSIGNED", courierName: "Rafa Ruta", deliveryCode: null });
    expect(assigned.body.events.map((event) => event.type)).toEqual(["ASSIGNED"]);
    ids.assignment = assigned.body.assignmentId!;
    expect((await as("managerA", "PUT", `/api/manager/orders/${ids.order}/delivery`, { courierId: ids.courierA })).status).toBe(409);
  });

  it("aislamiento: el repartidor solo ve lo suyo; otro repartidor/sucursal/empresa → 404; el cliente solo su pedido", async () => {
    const mine = await as<CourierDelivery[]>("courierA", "GET", "/api/courier/deliveries");
    expect(mine.body.map((entry) => entry.assignmentId)).toEqual([ids.assignment]);
    expect(mine.body[0]).toMatchObject({ recipientName: "Ana Pérez", recipientPhone: "70000000", paymentMethod: "COD", paymentStatus: "PENDING" });
    expect((await as<CourierDelivery[]>("courierA2", "GET", "/api/courier/deliveries")).body).toEqual([]);
    for (const who of ["courierA2", "courierB"]) {
      expect((await as(who, "GET", `/api/courier/deliveries/${ids.assignment}`)).status).toBe(404);
      expect((await as(who, "POST", `/api/courier/deliveries/${ids.assignment}/status`, { status: "PICKED_UP" })).status).toBe(404);
      expect((await as(who, "POST", `/api/courier/deliveries/${ids.assignment}/deliver`, { code: "000000" })).status).toBe(404);
    }
    expect((await as("courierA", "GET", "/api/manager/orders")).status).toBe(403);
    expect((await as("courierA", "PUT", `/api/manager/orders/${ids.order}/delivery`, { courierId: ids.courierA })).status).toBe(403);
    expect((await as("customer", "GET", "/api/courier/deliveries")).status).toBe(403);
    const tracking = await as<DeliveryTracking>("customer", "GET", `/api/customer/orders/${ids.order}/delivery`);
    expect(tracking.body.deliveryCode).toMatch(/^\d{6}$/);
    ids.code = tracking.body.deliveryCode!;
    expect((await as("other", "GET", `/api/customer/orders/${ids.order}/delivery`)).status).toBe(404);
    const manager = await as<DeliveryTracking>("ownerA", "GET", `/api/admin/orders/${ids.order}/delivery`);
    expect(manager.body.deliveryCode).toBeNull();
    expect(JSON.stringify(await db.query("select * from delivery_assignments where id = $1", [ids.assignment]))).not.toContain(ids.code);
  });

  it("estados en orden; código errado limita intentos; código correcto cobra el contra entrega y deja el pedido FULFILLED", async () => {
    expect((await as("courierA", "POST", `/api/courier/deliveries/${ids.assignment}/status`, { status: "ON_THE_WAY" })).status).toBe(409);
    expect((await as("courierA", "POST", `/api/courier/deliveries/${ids.assignment}/deliver`, { code: ids.code })).status).toBe(409);
    expect((await as<CourierDelivery>("courierA", "POST", `/api/courier/deliveries/${ids.assignment}/status`, { status: "PICKED_UP" })).body.status).toBe("PICKED_UP");
    expect((await as<CourierDelivery>("courierA", "POST", `/api/courier/deliveries/${ids.assignment}/status`, { status: "ON_THE_WAY", note: "Salgo ahora" })).body.status).toBe("ON_THE_WAY");
    expect((await as("customer", "POST", `/api/customer/orders/${ids.order}/cancel`)).status).toBe(409);
    const wrong = await as<{ code: string; details: { attemptsLeft: number } }>("courierA", "POST", `/api/courier/deliveries/${ids.assignment}/deliver`, { code: ids.code === "123456" ? "654321" : "123456" });
    expect(wrong.status).toBe(422);
    expect(wrong.body).toMatchObject({ code: "DELIVERY_CODE_INVALID", details: { attemptsLeft: 4 } });
    const delivered = await as<CourierDelivery>("courierA", "POST", `/api/courier/deliveries/${ids.assignment}/deliver`, { code: ids.code });
    expect(delivered.status).toBe(200);
    expect(delivered.body).toMatchObject({ status: "DELIVERED", active: false });
    expect(delivered.body.events.map((event) => event.type)).toEqual(["ASSIGNED", "PICKED_UP", "ON_THE_WAY", "DELIVERED"]);
    const [order] = await db.query<{ status: string }>("select status from orders where id = $1", [ids.order]);
    expect(order?.status).toBe("FULFILLED");
    const [payment] = await db.query<{ status: string; method: string }>("select status, method from payments where order_id = $1", [ids.order]);
    expect(payment).toMatchObject({ status: "PAID", method: "COD" });
    const history = await db.query<{ changed_by: string }>("select h.changed_by from payment_status_history h join payments p on p.id = h.payment_id where p.order_id = $1 and h.to_status = 'PAID'", [ids.order]);
    expect(history[0]?.changed_by).toBe(ids.courierA);
    const tracking = await as<DeliveryTracking>("customer", "GET", `/api/customer/orders/${ids.order}/delivery`);
    expect(tracking.body).toMatchObject({ status: "DELIVERED", deliveryCode: null, assignable: false });
    const notifications = await as<CustomerNotification[]>("customer", "GET", "/api/customer/notifications");
    expect(notifications.body.map((entry) => entry.type)).toEqual(["DELIVERED", "ON_THE_WAY", "PICKED_UP", "ASSIGNED"]);
    expect((await as<CustomerNotification[]>("other", "GET", "/api/customer/notifications")).body).toEqual([]);
  });

  it("FAILED con motivo devuelve el pedido a asignable; reasignar cambia el código; 5 códigos errados bloquean", async () => {
    const orderId = await deliveryOrder("customer", A);
    const first = await as<DeliveryTracking>("ownerA", "PUT", `/api/admin/orders/${orderId}/delivery`, { courierId: ids.courierA });
    expect((await as("courierA", "POST", `/api/courier/deliveries/${first.body.assignmentId}/status`, { status: "FAILED" })).status).toBe(400);
    const failed = await as<CourierDelivery>("courierA", "POST", `/api/courier/deliveries/${first.body.assignmentId}/status`, { status: "FAILED", reason: "Nadie en el domicilio" });
    expect(failed.body).toMatchObject({ status: "FAILED", active: false });
    const afterFail = await as<DeliveryTracking>("managerA", "GET", `/api/manager/orders/${orderId}/delivery`);
    expect(afterFail.body).toMatchObject({ status: "FAILED", assignable: true });
    const codeBefore = (await as<DeliveryTracking>("customer", "GET", `/api/customer/orders/${orderId}/delivery`)).body.deliveryCode;
    expect(codeBefore).toBeNull();
    const again = await as<DeliveryTracking>("managerA", "PUT", `/api/manager/orders/${orderId}/delivery`, { courierId: ids.courierA });
    expect(again.body.events.map((event) => event.type)).toEqual(["ASSIGNED", "FAILED", "ASSIGNED"]);
    const code = (await as<DeliveryTracking>("customer", "GET", `/api/customer/orders/${orderId}/delivery`)).body.deliveryCode!;
    await as("courierA", "POST", `/api/courier/deliveries/${again.body.assignmentId}/status`, { status: "PICKED_UP" });
    const bad = code === "000000" ? "111111" : "000000";
    for (let attempt = 0; attempt < 5; attempt += 1) await as("courierA", "POST", `/api/courier/deliveries/${again.body.assignmentId}/deliver`, { code: bad });
    const locked = await as<{ code: string }>("courierA", "POST", `/api/courier/deliveries/${again.body.assignmentId}/deliver`, { code });
    expect(locked.status).toBe(423);
    expect(locked.body.code).toBe("DELIVERY_CODE_LOCKED");
    const customerView = await as<DeliveryTracking>("customer", "GET", `/api/customer/orders/${orderId}/delivery`);
    expect(customerView.body).toMatchObject({ deliveryCode: null, codeLocked: true });
  });

  it("un pedido, un repartidor activo a la vez (índice único parcial)", async () => {
    const orderId = await deliveryOrder("customer", A);
    await as("managerA", "PUT", `/api/manager/orders/${orderId}/delivery`, { courierId: ids.courierA });
    await expect(db.query(
      "insert into delivery_assignments (id, order_id, company_id, store_id, courier_id, assigned_by, status, active, created_at, updated_at) values ($1, $2, $3, $4, $5, $5, 'ASSIGNED', true, now(), now())",
      [randomUUID(), orderId, A.companyId, A.storeId, ids.courierA],
    )).rejects.toThrow(/uq_delivery_assignments_active_order/);
  });
});
