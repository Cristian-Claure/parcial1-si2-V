import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import type { Courier, CourierDelivery, CustomerNotification, DeliveryAssignmentStatus, DeliveryEvent, DeliveryEventType } from "@velora/contracts";
import { DatabaseService } from "../database/database.service.js";

type Row = Record<string, unknown>;
export type Executor = { execute: (query: SQL) => Promise<{ rows: unknown[] }> };

const iso = (value: unknown): string => new Date(value as string).toISOString();
const text = (value: unknown): string | null => (value === null || value === undefined ? null : String(value));
const fullName = (first: unknown, last: unknown) => `${String(first ?? "").trim()} ${String(last ?? "").trim()}`.trim();

export interface OrderHeader {
  id: string; orderNumber: string; customerId: string; status: string; fulfillmentType: string; orderChannel: string;
  storeId: string; companyId: string;
}
export interface AssignmentRow {
  id: string; orderId: string; companyId: string; storeId: string; courierId: string; status: DeliveryAssignmentStatus;
  active: boolean; codeAttempts: number; courierName: string;
}
export interface CourierRow { id: string; role: string; status: string; storeId: string | null; companyId: string | null }

@Injectable()
export class DeliveryRepository {
  constructor(private readonly database: DatabaseService) {}

  get db(): DatabaseService["db"] { return this.database.db; }

  async rows(query: SQL, executor: Executor = this.database.db): Promise<Row[]> {
    return (await executor.execute(query)).rows as Row[];
  }

  async orderHeader(orderId: string, executor: Executor = this.database.db, lock = false): Promise<OrderHeader | null> {
    if (lock) await executor.execute(sql`select id from orders where id = ${orderId}::uuid for update`);
    const [row] = await this.rows(sql`
      select o.id, o.order_number, o.customer_id, o.status, o.fulfillment_type, o.order_channel, s.id as store_id, s.company_id
      from orders o join warehouses w on w.id = o.warehouse_id join stores s on s.id = w.store_id
      where o.id = ${orderId}::uuid`, executor);
    return row ? {
      id: String(row.id), orderNumber: String(row.order_number), customerId: String(row.customer_id), status: String(row.status),
      fulfillmentType: String(row.fulfillment_type), orderChannel: String(row.order_channel ?? "ECOMMERCE"), storeId: String(row.store_id), companyId: String(row.company_id),
    } : null;
  }

  /** Pagos del pedido relevantes para la regla de cobro (decisión 3). */
  async paymentState(orderId: string, executor: Executor = this.database.db): Promise<{ paid: boolean; pendingCodId: string | null }> {
    const rows = await this.rows(sql`select id, method, status from payments where order_id = ${orderId}::uuid order by created_at desc`, executor);
    return {
      paid: rows.some((row) => row.status === "PAID"),
      pendingCodId: (rows.find((row) => row.status === "PENDING" && row.method === "COD")?.id as string | undefined) ?? null,
    };
  }

  async courier(userId: string): Promise<CourierRow | null> {
    const [row] = await this.rows(sql`
      select u.id, u.role, u.status, u.store_id, s.company_id from app_users u left join stores s on s.id = u.store_id where u.id = ${userId}::uuid`);
    return row ? { id: String(row.id), role: String(row.role), status: String(row.status), storeId: text(row.store_id), companyId: text(row.company_id) } : null;
  }

  async listCouriers(companyId: string, storeId: string | null): Promise<Courier[]> {
    const store = storeId ? sql`and u.store_id = ${storeId}::uuid` : sql``;
    return (await this.rows(sql`
      select u.id, u.first_name, u.last_name, u.email, u.status, u.store_id, s.name as store_name,
        (select count(*)::int from delivery_assignments a where a.courier_id = u.id and a.active) as active_deliveries
      from app_users u join stores s on s.id = u.store_id
      where u.role = 'COURIER' and s.company_id = ${companyId}::uuid ${store}
      order by s.name, u.first_name`)).map((row) => ({
      id: String(row.id), firstName: String(row.first_name), lastName: String(row.last_name), email: String(row.email),
      storeId: String(row.store_id), storeName: String(row.store_name), status: String(row.status), activeDeliveries: Number(row.active_deliveries),
    }));
  }

  async storeOfCompany(storeId: string, companyId: string): Promise<boolean> {
    const [row] = await this.rows(sql`select 1 as ok from stores where id = ${storeId}::uuid and company_id = ${companyId}::uuid and active`);
    return Boolean(row);
  }

  async emailExists(email: string): Promise<boolean> {
    const [row] = await this.rows(sql`select 1 as ok from app_users where lower(email) = lower(${email})`);
    return Boolean(row);
  }

  async insertCourier(input: { firstName: string; lastName: string; email: string; storeId: string; passwordHash: string }): Promise<string> {
    const id = randomUUID();
    await this.database.db.execute(sql`
      insert into app_users (id, first_name, last_name, email, password_hash, role, customer_type, status, store_id, created_at, updated_at)
      values (${id}::uuid, ${input.firstName}, ${input.lastName}, ${input.email.toLowerCase()}, ${input.passwordHash}, 'COURIER', null, 'ACTIVE', ${input.storeId}::uuid, now(), now())`);
    return id;
  }

  async activeAssignment(orderId: string, executor: Executor = this.database.db, lock = false): Promise<AssignmentRow | null> {
    const [row] = await this.rows(sql`
      select a.*, u.first_name, u.last_name from delivery_assignments a join app_users u on u.id = a.courier_id
      where a.order_id = ${orderId}::uuid and a.active ${lock ? sql`for update of a` : sql``}`, executor);
    return row ? toAssignment(row) : null;
  }

  async assignment(assignmentId: string, executor: Executor = this.database.db, lock = false): Promise<AssignmentRow | null> {
    const [row] = await this.rows(sql`
      select a.*, u.first_name, u.last_name from delivery_assignments a join app_users u on u.id = a.courier_id
      where a.id = ${assignmentId}::uuid ${lock ? sql`for update of a` : sql``}`, executor);
    return row ? toAssignment(row) : null;
  }

  async latestAssignment(orderId: string): Promise<AssignmentRow | null> {
    const [row] = await this.rows(sql`
      select a.*, u.first_name, u.last_name from delivery_assignments a join app_users u on u.id = a.courier_id
      where a.order_id = ${orderId}::uuid order by a.active desc, a.created_at desc limit 1`);
    return row ? toAssignment(row) : null;
  }

  async createAssignment(executor: Executor, input: { orderId: string; companyId: string; storeId: string; courierId: string; assignedBy: string }): Promise<string> {
    const id = randomUUID();
    await executor.execute(sql`
      insert into delivery_assignments (id, order_id, company_id, store_id, courier_id, assigned_by, status, active, created_at, updated_at)
      values (${id}::uuid, ${input.orderId}::uuid, ${input.companyId}::uuid, ${input.storeId}::uuid, ${input.courierId}::uuid, ${input.assignedBy}::uuid, 'ASSIGNED', true, now(), now())`);
    return id;
  }

  async setStatus(executor: Executor, assignmentId: string, status: DeliveryAssignmentStatus, failureReason: string | null = null): Promise<boolean> {
    const closing = status === "DELIVERED" || status === "FAILED" || status === "REASSIGNED";
    const result = await this.rows(sql`
      update delivery_assignments set status = ${status}, active = ${!closing}, failure_reason = coalesce(${failureReason}, failure_reason),
        closed_at = ${closing ? sql`now()` : sql`null`}, updated_at = now()
      where id = ${assignmentId}::uuid and active
      returning id`, executor);
    return result.length === 1;
  }

  async incrementAttempts(assignmentId: string): Promise<number> {
    const [row] = await this.rows(sql`
      update delivery_assignments set code_attempts = least(code_attempts + 1, 10), updated_at = now()
      where id = ${assignmentId}::uuid returning code_attempts`);
    return Number(row?.code_attempts ?? 0);
  }

  async addEvent(executor: Executor, input: { assignmentId: string; orderId: string; type: DeliveryEventType; actorId: string; note: string | null }): Promise<void> {
    await executor.execute(sql`
      insert into delivery_events (id, assignment_id, order_id, event_type, actor_id, note, occurred_at)
      values (${randomUUID()}::uuid, ${input.assignmentId}::uuid, ${input.orderId}::uuid, ${input.type}, ${input.actorId}::uuid, ${input.note}, clock_timestamp())`);
  }

  async events(orderId: string): Promise<DeliveryEvent[]> {
    return (await this.rows(sql`
      select e.id, e.event_type, e.occurred_at, e.note, actor.first_name as actor_first, actor.last_name as actor_last, actor.role as actor_role,
             courier.first_name as courier_first, courier.last_name as courier_last
      from delivery_events e
      join app_users actor on actor.id = e.actor_id
      join delivery_assignments a on a.id = e.assignment_id
      join app_users courier on courier.id = a.courier_id
      where e.order_id = ${orderId}::uuid
      order by e.occurred_at, e.id`)).map((row) => ({
      id: String(row.id), type: row.event_type as DeliveryEventType, occurredAt: iso(row.occurred_at), note: text(row.note),
      actorName: fullName(row.actor_first, row.actor_last), actorRole: String(row.actor_role), courierName: fullName(row.courier_first, row.courier_last),
    }));
  }

  /** Entregas del repartidor: activas y cerradas en los últimos 7 días. */
  async courierDeliveries(courierId: string, assignmentId: string | null = null): Promise<Omit<CourierDelivery, "events">[]> {
    const one = assignmentId ? sql`and a.id = ${assignmentId}::uuid` : sql`and (a.active or a.updated_at > now() - interval '7 days')`;
    return (await this.rows(sql`
      select a.id as assignment_id, a.order_id, a.status, a.active, a.code_attempts, a.updated_at, o.order_number, s.name as store_name,
             o.recipient_name, o.recipient_phone, o.city, o.zone, o.address_line, o.address_reference, o.notes, o.total, o.currency,
             (select count(*)::int from order_items oi where oi.order_id = o.id) as item_count,
             p.method as payment_method, p.status as payment_status
      from delivery_assignments a
      join orders o on o.id = a.order_id
      join stores s on s.id = a.store_id
      left join lateral (select method, status from payments where order_id = o.id order by (status = 'PAID') desc, created_at desc limit 1) p on true
      where a.courier_id = ${courierId}::uuid ${one}
      order by a.active desc, a.updated_at desc
      limit 100`)).map((row) => ({
      assignmentId: String(row.assignment_id), orderId: String(row.order_id), orderNumber: String(row.order_number), status: row.status as DeliveryAssignmentStatus,
      active: Boolean(row.active), storeName: String(row.store_name), recipientName: text(row.recipient_name), recipientPhone: text(row.recipient_phone),
      city: text(row.city), zone: text(row.zone), addressLine: text(row.address_line), addressReference: text(row.address_reference), notes: text(row.notes),
      total: Number(row.total), currency: String(row.currency), paymentMethod: text(row.payment_method), paymentStatus: text(row.payment_status),
      itemCount: Number(row.item_count), codeAttempts: Number(row.code_attempts), updatedAt: iso(row.updated_at),
    }));
  }

  /** Notificaciones del cliente derivadas de delivery_events de SUS pedidos (últimos 30 días). */
  async customerNotifications(customerId: string): Promise<Omit<CustomerNotification, "title" | "body">[]> {
    return (await this.rows(sql`
      select e.id, e.order_id, o.order_number, e.event_type, e.occurred_at
      from delivery_events e join orders o on o.id = e.order_id
      where o.customer_id = ${customerId}::uuid and e.occurred_at > now() - interval '30 days'
      order by e.occurred_at desc limit 30`)).map((row) => ({
      id: String(row.id), orderId: String(row.order_id), orderNumber: String(row.order_number), type: row.event_type as DeliveryEventType, occurredAt: iso(row.occurred_at),
    }));
  }

  /** Cancelación del cliente (módulo B): no si el pedido ya salió; si solo estaba asignado, se cierra la asignación. */
  async closeForCancellation(executor: Executor, orderId: string, actorId: string): Promise<"OK" | "IN_TRANSIT"> {
    const active = await this.activeAssignment(orderId, executor, true);
    if (!active) return "OK";
    if (active.status !== "ASSIGNED") return "IN_TRANSIT";
    await this.setStatus(executor, active.id, "FAILED", "Pedido cancelado por el cliente.");
    await this.addEvent(executor, { assignmentId: active.id, orderId, type: "FAILED", actorId, note: "Pedido cancelado por el cliente." });
    return "OK";
  }
}

function toAssignment(row: Row): AssignmentRow {
  return {
    id: String(row.id), orderId: String(row.order_id), companyId: String(row.company_id), storeId: String(row.store_id), courierId: String(row.courier_id),
    status: row.status as DeliveryAssignmentStatus, active: Boolean(row.active), codeAttempts: Number(row.code_attempts), courierName: fullName(row.first_name, row.last_name),
  };
}
