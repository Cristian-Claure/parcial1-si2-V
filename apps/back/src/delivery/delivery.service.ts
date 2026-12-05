import { Injectable } from "@nestjs/common";
import {
  DELIVERY_CODE_MAX_ATTEMPTS, type AssignCourierRequest, type Courier, type CourierDelivery, type CourierStatusRequest, type CreateCourierRequest,
  type CreateCourierResponse, type CustomerNotification, type DeliverRequest, type DeliveryEventType, type DeliveryTracking,
} from "@velora/contracts";
import type { AuthPrincipal } from "../auth/security.js";
import { hashPassword } from "../auth/security.js";
import { assertCompanyAccess, assertStoreAccess, TenantScopeService, type ActorAccessContext } from "../common/authz/tenant-scope.service.js";
import { RuntimeConfigService } from "../common/config/runtime-config.service.js";
import { ApiHttpError } from "../common/http/api-http.error.js";
import { OrderOperationsRepository } from "../orders/order-operations.repository.js";
import { PaymentsRepository } from "../payments/payments.repository.js";
import { PlanLimitsService } from "../plans/plan-limits.service.js";
import { CustomerPushService } from "../push/customer-push.service.js";
import { codeMatches, deliveryCode, deliveryCodeKey, initialPassword } from "./delivery-code.js";
import { DeliveryRepository, type AssignmentRow, type OrderHeader } from "./delivery.repository.js";

const NOTIFICATION_TEXT: Record<DeliveryEventType, (order: string) => { title: string; body: string }> = {
  ASSIGNED: (order) => ({ title: "Repartidor asignado", body: `Tu pedido ${order} ya tiene repartidor.` }),
  PICKED_UP: (order) => ({ title: "Pedido recogido", body: `El repartidor recogió tu pedido ${order} en la tienda.` }),
  ON_THE_WAY: (order) => ({ title: "En camino", body: `Tu pedido ${order} está en camino. Ten a mano tu código de entrega.` }),
  DELIVERED: (order) => ({ title: "Pedido entregado", body: `Tu pedido ${order} fue entregado.` }),
  FAILED: (order) => ({ title: "Entrega no realizada", body: `No se pudo entregar tu pedido ${order}. La tienda lo reprogramará.` }),
};

const IN_PROGRESS = new Set(["ASSIGNED", "PICKED_UP", "ON_THE_WAY"]);

@Injectable()
export class DeliveryService {
  private readonly codeKey: Buffer;

  constructor(
    private readonly delivery: DeliveryRepository,
    private readonly scope: TenantScopeService,
    private readonly limits: PlanLimitsService,
    private readonly orderOperations: OrderOperationsRepository,
    private readonly payments: PaymentsRepository,
    private readonly push: CustomerPushService,
    config: RuntimeConfigService,
  ) {
    this.codeKey = deliveryCodeKey(config.value.VELORA_JWT_SECRET);
  }

  // ----------------------------------------------------------------- repartidores

  async listCouriers(principal: AuthPrincipal, companyId: string): Promise<Courier[]> {
    const actor = await this.scope.requireCompany(principal, companyId);
    return this.delivery.listCouriers(companyId, actor.role === "STORE_MANAGER" ? actor.storeId : null);
  }

  /** Alta por el propietario (cualquier sucursal propia) o el encargado (solo su sucursal). Un correo, un rol. */
  async createCourier(principal: AuthPrincipal, request: CreateCourierRequest): Promise<CreateCourierResponse> {
    const actor = await this.scope.requireCompany(principal, request.companyId);
    if (actor.role === "STORE_MANAGER" && actor.storeId !== request.storeId) throw new ApiHttpError(403, "Solo puedes registrar repartidores de tu sucursal.");
    assertStoreAccess(actor, request.storeId);
    await this.limits.assertModule(request.companyId, "DELIVERY_TRACKING");
    if (!(await this.delivery.storeOfCompany(request.storeId, request.companyId))) throw new ApiHttpError(400, "La sucursal no existe, está inactiva o pertenece a otra empresa.");
    if (await this.delivery.emailExists(request.email)) throw new ApiHttpError(409, "Ya existe una cuenta con ese correo (un correo solo puede tener un rol).");
    const generated = request.password ? null : initialPassword();
    let id: string;
    try {
      id = await this.delivery.insertCourier({ ...request, passwordHash: await hashPassword(request.password ?? generated!) });
    } catch (error) {
      if (String((error as { cause?: { code?: string }; code?: string }).cause?.code ?? (error as { code?: string }).code) === "23505") throw new ApiHttpError(409, "Ya existe una cuenta con ese correo.");
      throw error;
    }
    const courier = (await this.delivery.listCouriers(request.companyId, request.storeId)).find((entry) => entry.id === id);
    if (!courier) throw new ApiHttpError(500, "No se pudo registrar el repartidor.");
    return { courier, initialPassword: generated };
  }

  // ----------------------------------------------------------------- encargado / propietario

  async managerTracking(principal: AuthPrincipal, orderId: string): Promise<DeliveryTracking> {
    const actor = await this.scope.resolve(principal);
    const order = await this.requireOrder(orderId);
    assertOperationalAccess(actor, order);
    return this.tracking(order, false);
  }

  /**
   * Asignar o reasignar. Solo pedidos DELIVERY reservados de la sucursal; un repartidor activo a la vez
   * (índice único parcial). Decisión 3: el pedido debe tener un pago confirmado o un pago contra entrega pendiente.
   */
  async assign(principal: AuthPrincipal, orderId: string, request: AssignCourierRequest): Promise<DeliveryTracking> {
    const actor = await this.scope.resolve(principal);
    const initial = await this.requireOrder(orderId);
    assertOperationalAccess(actor, initial);
    await this.limits.assertModule(initial.companyId, "DELIVERY_TRACKING");
    const courier = await this.delivery.courier(request.courierId);
    if (!courier || courier.role !== "COURIER" || courier.companyId !== initial.companyId) throw new ApiHttpError(404, "Repartidor no encontrado.");
    if (courier.status !== "ACTIVE") throw new ApiHttpError(409, "El repartidor no está activo.");
    if (courier.storeId !== initial.storeId) throw new ApiHttpError(409, "El repartidor pertenece a otra sucursal.");

    await this.delivery.db.transaction(async (tx) => {
      const order = await this.delivery.orderHeader(orderId, tx, true);
      if (!order) throw new ApiHttpError(404, "Pedido no encontrado.");
      if (order.fulfillmentType !== "DELIVERY") throw new ApiHttpError(409, "Solo los pedidos con entrega a domicilio se asignan a un repartidor.");
      if (order.status !== "RESERVED") throw new ApiHttpError(409, "Solo pueden asignarse pedidos reservados (no entregados ni cancelados).");
      const payment = await this.delivery.paymentState(orderId, tx);
      if (!payment.paid && !payment.pendingCodId) throw new ApiHttpError(409, "El pedido necesita un pago confirmado o un pago contra entrega pendiente antes de asignarse.");
      const current = await this.delivery.activeAssignment(orderId, tx, true);
      if (current?.courierId === courier.id) throw new ApiHttpError(409, "El pedido ya está asignado a ese repartidor.");
      if (current) {
        await this.delivery.setStatus(tx, current.id, "REASSIGNED");
      }
      const assignmentId = await this.delivery.createAssignment(tx, { orderId, companyId: order.companyId, storeId: order.storeId, courierId: courier.id, assignedBy: actor.userId });
      await this.delivery.addEvent(tx, { assignmentId, orderId, type: "ASSIGNED", actorId: actor.userId, note: current ? `Reasignado (antes: ${current.courierName}).` : null });
    });
    this.push.deliveryUpdated(orderId, "ASSIGNED");
    return this.tracking(initial, false);
  }

  // ----------------------------------------------------------------- repartidor

  async courierDeliveries(principal: AuthPrincipal): Promise<CourierDelivery[]> {
    const actor = await this.requireCourier(principal);
    const deliveries = await this.delivery.courierDeliveries(actor.userId);
    return Promise.all(deliveries.map(async (entry) => ({ ...entry, events: await this.delivery.events(entry.orderId) })));
  }

  async courierDelivery(principal: AuthPrincipal, assignmentId: string): Promise<CourierDelivery> {
    const actor = await this.requireCourier(principal);
    const [entry] = await this.delivery.courierDeliveries(actor.userId, assignmentId);
    if (!entry) throw new ApiHttpError(404, "Entrega no encontrada.");
    return { ...entry, events: await this.delivery.events(entry.orderId) };
  }

  /** PICKED_UP y ON_THE_WAY en orden; FAILED (con motivo) desde cualquier estado activo y deja el pedido asignable. */
  async courierStatus(principal: AuthPrincipal, assignmentId: string, request: CourierStatusRequest): Promise<CourierDelivery> {
    const actor = await this.requireCourier(principal);
    let orderId = "";
    await this.delivery.db.transaction(async (tx) => {
      const assignment = await this.ownActive(actor, assignmentId, tx);
      orderId = assignment.orderId;
      if (request.status === "FAILED") {
        await this.delivery.setStatus(tx, assignment.id, "FAILED", request.reason);
        await this.delivery.addEvent(tx, { assignmentId, orderId, type: "FAILED", actorId: actor.userId, note: request.reason });
        return;
      }
      const allowed = (assignment.status === "ASSIGNED" && request.status === "PICKED_UP") || (assignment.status === "PICKED_UP" && request.status === "ON_THE_WAY");
      if (!allowed) throw new ApiHttpError(409, `No se puede pasar de ${assignment.status} a ${request.status}.`);
      await this.delivery.setStatus(tx, assignment.id, request.status);
      await this.delivery.addEvent(tx, { assignmentId, orderId, type: request.status, actorId: actor.userId, note: request.note?.trim() || null });
    });
    this.push.deliveryUpdated(orderId, request.status);
    return this.courierDelivery(principal, assignmentId);
  }

  /**
   * Confirmar la entrega con el código del cliente (máx. 5 intentos). Si el pedido es contra entrega,
   * el repartidor registra el cobro por el servicio de pagos existente; luego el pedido pasa a FULFILLED
   * por OrderOperationsRepository.fulfill y la asignación se cierra en la MISMA transacción.
   */
  async deliver(principal: AuthPrincipal, assignmentId: string, request: DeliverRequest): Promise<CourierDelivery> {
    const actor = await this.requireCourier(principal);
    const assignment = await this.ownActive(actor, assignmentId);
    if (assignment.status !== "ON_THE_WAY" && assignment.status !== "PICKED_UP") throw new ApiHttpError(409, "Primero marca el pedido como recogido.");
    if (assignment.codeAttempts >= DELIVERY_CODE_MAX_ATTEMPTS) {
      throw ApiHttpError.coded(423, "DELIVERY_CODE_LOCKED", "Se agotaron los intentos del código. Pide a la tienda que reasigne la entrega.", {});
    }
    if (!codeMatches(this.codeKey, assignment.id, request.code)) {
      const attempts = await this.delivery.incrementAttempts(assignment.id);
      const left = Math.max(0, DELIVERY_CODE_MAX_ATTEMPTS - attempts);
      throw ApiHttpError.coded(422, "DELIVERY_CODE_INVALID", left ? `Código incorrecto. Te quedan ${left} intento(s).` : "Código incorrecto. Se agotaron los intentos.", { attemptsLeft: left });
    }
    const payment = await this.delivery.paymentState(assignment.orderId);
    if (!payment.paid) {
      if (!payment.pendingCodId) throw new ApiHttpError(409, "El pedido no tiene un pago confirmado ni contra entrega pendiente.");
      await this.payments.confirm(actor, payment.pendingCodId, "Cobro contra entrega registrado por el repartidor al entregar.");
      this.push.paymentConfirmed(assignment.orderId);
    }
    await this.orderOperations.fulfill(actor, assignment.orderId, async (tx) => {
      const closed = await this.delivery.setStatus(tx, assignment.id, "DELIVERED");
      if (!closed) throw new ApiHttpError(409, "La entrega cambió mientras la confirmabas.");
      await this.delivery.addEvent(tx, { assignmentId: assignment.id, orderId: assignment.orderId, type: "DELIVERED", actorId: actor.userId, note: null });
    });
    this.push.deliveryUpdated(assignment.orderId, "DELIVERED");
    return this.courierDelivery(principal, assignmentId);
  }

  // ----------------------------------------------------------------- cliente

  async customerTracking(principal: AuthPrincipal, orderId: string): Promise<DeliveryTracking> {
    const actor = await this.scope.resolve(principal);
    if (actor.role !== "CUSTOMER") throw new ApiHttpError(403, "La operación está disponible únicamente para clientes.");
    const order = await this.delivery.orderHeader(orderId);
    if (!order || order.customerId !== actor.userId) throw new ApiHttpError(404, "Pedido no encontrado.");
    return this.tracking(order, true);
  }

  async customerNotifications(principal: AuthPrincipal): Promise<CustomerNotification[]> {
    const actor = await this.scope.resolve(principal);
    if (actor.role !== "CUSTOMER") throw new ApiHttpError(403, "La operación está disponible únicamente para clientes.");
    return (await this.delivery.customerNotifications(actor.userId)).map((entry) => ({ ...entry, ...NOTIFICATION_TEXT[entry.type](entry.orderNumber) }));
  }

  // ----------------------------------------------------------------- apoyo

  private async tracking(order: OrderHeader, forCustomer: boolean): Promise<DeliveryTracking> {
    const [assignment, events] = await Promise.all([this.delivery.latestAssignment(order.id), this.delivery.events(order.id)]);
    const inProgress = Boolean(assignment?.active && IN_PROGRESS.has(assignment.status));
    const locked = Boolean(assignment && assignment.codeAttempts >= DELIVERY_CODE_MAX_ATTEMPTS);
    return {
      orderId: order.id, orderNumber: order.orderNumber, fulfillmentType: order.fulfillmentType, orderStatus: order.status,
      assignmentId: assignment?.id ?? null, status: assignment?.status ?? null, courierName: assignment?.courierName ?? null,
      deliveryCode: forCustomer && inProgress && !locked && assignment ? deliveryCode(this.codeKey, assignment.id) : null,
      codeLocked: locked && inProgress,
      assignable: order.fulfillmentType === "DELIVERY" && order.status === "RESERVED",
      events,
    };
  }

  private async requireOrder(orderId: string): Promise<OrderHeader> {
    const order = await this.delivery.orderHeader(orderId);
    if (!order) throw new ApiHttpError(404, "Pedido no encontrado.");
    return order;
  }

  private async requireCourier(principal: AuthPrincipal): Promise<ActorAccessContext> {
    const actor = await this.scope.resolve(principal);
    if (actor.role !== "COURIER") throw new ApiHttpError(403, "La operación está disponible únicamente para repartidores.");
    return actor;
  }

  /** La asignación debe ser del repartidor, de su sucursal y estar activa; si no, 404 (no se revela). */
  private async ownActive(actor: ActorAccessContext, assignmentId: string, executor?: Parameters<DeliveryRepository["assignment"]>[1]): Promise<AssignmentRow> {
    const assignment = await this.delivery.assignment(assignmentId, executor, Boolean(executor));
    if (!assignment || assignment.courierId !== actor.userId || assignment.storeId !== actor.storeId) throw new ApiHttpError(404, "Entrega no encontrada.");
    if (!assignment.active) throw new ApiHttpError(409, "Esta entrega ya está cerrada.");
    return assignment;
  }
}

/** Propietario: sus sucursales; encargado: solo la suya (403); otros roles: 404. */
export function assertOperationalAccess(actor: ActorAccessContext, order: { companyId: string; storeId: string }): void {
  if (actor.role !== "ADMIN" && actor.role !== "STORE_MANAGER") throw new ApiHttpError(403, "No tiene permisos para gestionar entregas.");
  assertCompanyAccess(actor, order.companyId, "No puede gestionar entregas de otra empresa.");
  assertStoreAccess(actor, order.storeId, "No puede gestionar entregas de otra sucursal.");
}
