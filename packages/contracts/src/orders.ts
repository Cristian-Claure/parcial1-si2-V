import { z } from "zod";
import { companyIdSchema } from "./companies.js";
import { dbIdSchema } from "./shared.js";

export const customerFulfillmentTypeSchema = z.enum(["DELIVERY", "PICKUP"]);
export type CustomerFulfillmentType = z.infer<typeof customerFulfillmentTypeSchema>;
export const orderStatusSchema = z.enum(["RESERVED", "FULFILLED", "CANCELLED"]);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

export const checkoutWarehouseResponseSchema = z.object({
  warehouseId: dbIdSchema, warehouseCode: z.string(), warehouseName: z.string(), storeId: dbIdSchema, storeName: z.string(), storeAddress: z.string().nullable(), pickupEligible: z.boolean(), deliveryEligible: z.boolean(),
});
export type CheckoutWarehouseResponse = z.infer<typeof checkoutWarehouseResponseSchema>;

export const createOrderRequestSchema = z.object({
  companyId: companyIdSchema, warehouseId: dbIdSchema, fulfillmentType: customerFulfillmentTypeSchema, addressId: dbIdSchema.nullable().optional(), notes: z.string().max(500, "Las observaciones son demasiado largas.").nullable().optional(),
  /** Módulo C (opcionales: clientes anteriores siguen funcionando). Con cupón o puntos, expectedTotal es obligatorio. */
  couponCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,32}$/, "Código de cupón inválido.").optional(),
  pointsToRedeem: z.number().int().min(0).max(1_000_000).optional(),
  expectedTotal: z.number().nonnegative().optional(),
});
export type CreateOrderRequest = z.infer<typeof createOrderRequestSchema>;

export const offlineOrderItemRequestSchema = z.object({ variantId: dbIdSchema, quantity: z.number().int().min(1, "La cantidad debe ser mayor a cero.").max(999, "La cantidad solicitada es demasiado alta.") });
export type OfflineOrderItemRequest = z.infer<typeof offlineOrderItemRequestSchema>;

export const syncOfflineOrderRequestSchema = z.object({
  clientOperationId: z.string().uuid(), clientCreatedAt: z.string().datetime({ offset: true }), sourceCartId: dbIdSchema.nullable().optional(), warehouseId: dbIdSchema, fulfillmentType: customerFulfillmentTypeSchema, addressId: dbIdSchema.nullable().optional(), notes: z.string().max(500, "Las observaciones son demasiado largas.").nullable().optional(), items: z.array(offlineOrderItemRequestSchema).min(1, "El pedido debe contener entre 1 y 100 productos.").max(100, "El pedido debe contener entre 1 y 100 productos."),
  /** Solo para rechazarlos con un código claro: sin conexión no hay cupones ni puntos. */
  couponCode: z.string().optional(), pointsToRedeem: z.number().optional(),
});
export type SyncOfflineOrderRequest = z.infer<typeof syncOfflineOrderRequestSchema>;

export const orderItemResponseSchema = z.object({
  id: dbIdSchema, variantId: dbIdSchema, productName: z.string(), sku: z.string(), size: z.string(), color: z.string(), unitPrice: z.number().nonnegative(), currency: z.string(), quantity: z.number().int().positive(), subtotal: z.number().nonnegative(),
});
export type OrderItemResponse = z.infer<typeof orderItemResponseSchema>;

export const orderResponseSchema = z.object({
  id: dbIdSchema, orderNumber: z.string(), warehouseId: dbIdSchema, storeId: dbIdSchema, storeName: z.string(), fulfillmentType: customerFulfillmentTypeSchema, status: orderStatusSchema, currency: z.string(), subtotal: z.number().nonnegative(), total: z.number().nonnegative(), discountAmount: z.number().nonnegative().optional(), discountReason: z.string().nullable().optional(), couponCode: z.string().nullable().optional(), couponDiscount: z.number().nonnegative().optional(), pointsRedeemed: z.number().int().nonnegative().optional(), pointsDiscount: z.number().nonnegative().optional(), recipientName: z.string().nullable(), recipientPhone: z.string().nullable(), department: z.string().nullable(), city: z.string().nullable(), zone: z.string().nullable(), addressLine: z.string().nullable(), addressReference: z.string().nullable(), notes: z.string().nullable(), createdAt: z.string().datetime(), cancelledAt: z.string().datetime().nullable(), fulfilledAt: z.string().datetime().nullable(), items: z.array(orderItemResponseSchema),
});
export type OrderResponse = z.infer<typeof orderResponseSchema>;
export const fulfillmentTypeSchema = z.enum(["DELIVERY", "PICKUP", "IN_STORE"]);
export type FulfillmentType = z.infer<typeof fulfillmentTypeSchema>;
export const operationalOrderResponseSchema = orderResponseSchema.extend({ fulfillmentType: fulfillmentTypeSchema });
export type OperationalOrderResponse = z.infer<typeof operationalOrderResponseSchema>;
