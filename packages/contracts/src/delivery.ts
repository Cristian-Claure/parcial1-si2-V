import { z } from "zod";
import { companyIdSchema } from "./companies.js";
import { dbIdSchema } from "./shared.js";

/** Módulo B · seguimiento de envíos con repartidor (rol COURIER). */

export const DELIVERY_CODE_LENGTH = 6;
/** Intentos fallidos del código antes de bloquear la asignación (el encargado debe reasignar). */
export const DELIVERY_CODE_MAX_ATTEMPTS = 5;

export const deliveryEventTypeSchema = z.enum(["ASSIGNED", "PICKED_UP", "ON_THE_WAY", "DELIVERED", "FAILED"]);
export type DeliveryEventType = z.infer<typeof deliveryEventTypeSchema>;

export const deliveryAssignmentStatusSchema = z.enum(["ASSIGNED", "PICKED_UP", "ON_THE_WAY", "DELIVERED", "FAILED", "REASSIGNED"]);
export type DeliveryAssignmentStatus = z.infer<typeof deliveryAssignmentStatusSchema>;

export const DELIVERY_STATUS_LABELS: Record<DeliveryAssignmentStatus, string> = {
  ASSIGNED: "Repartidor asignado",
  PICKED_UP: "Recogido en tienda",
  ON_THE_WAY: "En camino",
  DELIVERED: "Entregado",
  FAILED: "Entrega fallida",
  REASSIGNED: "Reasignado",
};

/** Transiciones que el repartidor puede pedir por sí mismo (DELIVERED va por /deliver con código). */
export const COURIER_NEXT_STATUS: Partial<Record<DeliveryAssignmentStatus, readonly ("PICKED_UP" | "ON_THE_WAY")[]>> = {
  ASSIGNED: ["PICKED_UP"],
  PICKED_UP: ["ON_THE_WAY"],
};

export const deliveryEventSchema = z.object({
  id: dbIdSchema,
  type: deliveryEventTypeSchema,
  occurredAt: z.string().datetime(),
  actorName: z.string(),
  actorRole: z.string(),
  courierName: z.string(),
  note: z.string().nullable(),
});
export type DeliveryEvent = z.infer<typeof deliveryEventSchema>;

/** Misma política que el alta de encargados (createManagerRequestSchema). */
const passwordSchema = z.string().min(8).max(72).regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/, "La contraseña debe incluir mayúscula, minúscula y número.");

export const createCourierRequestSchema = z.object({
  companyId: companyIdSchema,
  storeId: dbIdSchema,
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email().max(180),
  /** Si se omite, el servidor genera una contraseña inicial segura y la devuelve UNA vez. */
  password: passwordSchema.optional(),
});
export type CreateCourierRequest = z.infer<typeof createCourierRequestSchema>;

export const courierSchema = z.object({
  id: dbIdSchema,
  firstName: z.string(),
  lastName: z.string(),
  email: z.string(),
  storeId: dbIdSchema,
  storeName: z.string(),
  status: z.string(),
  activeDeliveries: z.number().int().nonnegative(),
});
export type Courier = z.infer<typeof courierSchema>;

export const createCourierResponseSchema = z.object({
  courier: courierSchema,
  /** Solo cuando la generó el servidor: se muestra una vez y no se guarda en claro. */
  initialPassword: z.string().nullable(),
});
export type CreateCourierResponse = z.infer<typeof createCourierResponseSchema>;

export const courierListQuerySchema = z.object({ companyId: companyIdSchema });
export type CourierListQuery = z.infer<typeof courierListQuerySchema>;

export const assignCourierRequestSchema = z.object({ courierId: dbIdSchema });
export type AssignCourierRequest = z.infer<typeof assignCourierRequestSchema>;

export const courierStatusRequestSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("PICKED_UP"), note: z.string().trim().max(300).optional() }),
  z.object({ status: z.literal("ON_THE_WAY"), note: z.string().trim().max(300).optional() }),
  z.object({ status: z.literal("FAILED"), reason: z.string().trim().min(3).max(300) }),
]);
export type CourierStatusRequest = z.infer<typeof courierStatusRequestSchema>;

export const deliverRequestSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, "El código de entrega tiene 6 dígitos."),
});
export type DeliverRequest = z.infer<typeof deliverRequestSchema>;

/** Seguimiento de un pedido: asignación activa (o la última) y línea de tiempo completa. */
export const deliveryTrackingSchema = z.object({
  orderId: dbIdSchema,
  orderNumber: z.string(),
  fulfillmentType: z.string(),
  orderStatus: z.string(),
  assignmentId: dbIdSchema.nullable(),
  status: deliveryAssignmentStatusSchema.nullable(),
  courierName: z.string().nullable(),
  /** Solo para el cliente dueño del pedido, mientras la entrega está en curso. */
  deliveryCode: z.string().nullable(),
  codeLocked: z.boolean(),
  /** El encargado puede asignar o reasignar (DELIVERY, RESERVED y sin entrega en camino). */
  assignable: z.boolean(),
  events: z.array(deliveryEventSchema),
});
export type DeliveryTracking = z.infer<typeof deliveryTrackingSchema>;

export const courierDeliverySchema = z.object({
  assignmentId: dbIdSchema,
  orderId: dbIdSchema,
  orderNumber: z.string(),
  status: deliveryAssignmentStatusSchema,
  active: z.boolean(),
  storeName: z.string(),
  recipientName: z.string().nullable(),
  recipientPhone: z.string().nullable(),
  city: z.string().nullable(),
  zone: z.string().nullable(),
  addressLine: z.string().nullable(),
  addressReference: z.string().nullable(),
  notes: z.string().nullable(),
  total: z.number(),
  currency: z.string(),
  /** Estado del último pago y método (para cobrar contra entrega). */
  paymentMethod: z.string().nullable(),
  paymentStatus: z.string().nullable(),
  itemCount: z.number().int(),
  codeAttempts: z.number().int(),
  updatedAt: z.string().datetime(),
  events: z.array(deliveryEventSchema),
});
export type CourierDelivery = z.infer<typeof courierDeliverySchema>;

/** Notificación dentro de la app derivada de los eventos de entrega (sin tabla propia). */
export const customerNotificationSchema = z.object({
  id: dbIdSchema,
  orderId: dbIdSchema,
  orderNumber: z.string(),
  type: deliveryEventTypeSchema,
  title: z.string(),
  body: z.string(),
  occurredAt: z.string().datetime(),
});
export type CustomerNotification = z.infer<typeof customerNotificationSchema>;
