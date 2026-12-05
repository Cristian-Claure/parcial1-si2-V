import { z } from "zod";
import { companyIdSchema } from "./companies.js";
import { dbIdSchema } from "./shared.js";

/** Módulo C · cupones y fidelización. El cálculo vive SOLO en el servidor (OrderPricingService). */

/** Tope del canje de puntos: 30 % del subtotal (decisión 7). */
export const POINTS_REDEEM_MAX_RATIO = 0.3;
/** Total mínimo de un pedido tras descuentos (los pagos exigen monto > 0). */
export const MIN_ORDER_TOTAL = 1;
export const DEFAULT_LOYALTY_EARN_PER_AMOUNT = 10;
export const DEFAULT_LOYALTY_POINT_VALUE = 0.1;

/** Redondeo único: 2 decimales, mitad hacia arriba (BOB). */
export function roundMoney(value: number): number {
  // toPrecision(12) absorbe el error binario (4.995 * 100 = 499.49999…) antes de redondear mitad hacia arriba.
  return Math.round(Number((value * 100).toPrecision(12))) / 100;
}

export const couponKindSchema = z.enum(["PERCENT", "FIXED"]);
export type CouponKind = z.infer<typeof couponKindSchema>;

export const couponCodeSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,32}$/, "El código usa de 3 a 32 letras, números, guion o guion bajo.");

const money = z.number().positive().max(1_000_000);

export const couponCreateRequestSchema = z.object({
  companyId: companyIdSchema,
  code: couponCodeSchema,
  description: z.string().trim().max(160).optional(),
  kind: couponKindSchema,
  value: money,
  maxDiscount: money.nullable().optional(),
  minSubtotal: z.number().min(0).max(1_000_000).default(0),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  maxUses: z.number().int().positive().nullable().optional(),
  maxUsesPerCustomer: z.number().int().positive().max(100).default(1),
}).refine((value) => value.kind !== "PERCENT" || value.value <= 100, { message: "Un porcentaje no puede superar 100.", path: ["value"] })
  .refine((value) => !value.endsAt || !value.startsAt || new Date(value.endsAt) > new Date(value.startsAt), { message: "La fecha de fin debe ser posterior al inicio.", path: ["endsAt"] });
export type CouponCreateRequest = z.infer<typeof couponCreateRequestSchema>;

export const couponUpdateRequestSchema = z.object({
  active: z.boolean().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  maxUses: z.number().int().positive().nullable().optional(),
}).refine((value) => Object.keys(value).length > 0, { message: "No hay cambios." });
export type CouponUpdateRequest = z.infer<typeof couponUpdateRequestSchema>;

export const couponStateSchema = z.enum(["ACTIVE", "SCHEDULED", "EXPIRED", "EXHAUSTED", "INACTIVE"]);
export type CouponState = z.infer<typeof couponStateSchema>;
export const COUPON_STATE_LABELS: Record<CouponState, string> = {
  ACTIVE: "Vigente", SCHEDULED: "Programado", EXPIRED: "Vencido", EXHAUSTED: "Agotado", INACTIVE: "Desactivado",
};

export const couponSchema = z.object({
  id: dbIdSchema,
  companyId: companyIdSchema,
  code: z.string(),
  description: z.string().nullable(),
  kind: couponKindSchema,
  value: z.number(),
  maxDiscount: z.number().nullable(),
  minSubtotal: z.number(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime().nullable(),
  maxUses: z.number().int().nullable(),
  maxUsesPerCustomer: z.number().int(),
  usesCount: z.number().int(),
  active: z.boolean(),
  state: couponStateSchema,
  discountGranted: z.number(),
  createdAt: z.string().datetime(),
});
export type Coupon = z.infer<typeof couponSchema>;

export const couponRedemptionSchema = z.object({
  id: dbIdSchema,
  orderId: dbIdSchema,
  orderNumber: z.string(),
  customerName: z.string(),
  amount: z.number(),
  status: z.enum(["APPLIED", "RELEASED"]),
  createdAt: z.string().datetime(),
});
export type CouponRedemption = z.infer<typeof couponRedemptionSchema>;

export const couponListQuerySchema = z.object({ companyId: companyIdSchema });

export const checkoutQuoteRequestSchema = z.object({
  companyId: companyIdSchema,
  couponCode: couponCodeSchema.optional(),
  pointsToRedeem: z.number().int().min(0).max(1_000_000).optional(),
});
export type CheckoutQuoteRequest = z.infer<typeof checkoutQuoteRequestSchema>;

export const pricingRuleSchema = z.enum(["NONE", "AUTOMATIC", "COUPON"]);
export type PricingRule = z.infer<typeof pricingRuleSchema>;

/** Cotización (y desglose del pedido): lo que se muestra es exactamente lo que se cobra. */
export const checkoutQuoteSchema = z.object({
  currency: z.string(),
  subtotal: z.number(),
  automaticDiscount: z.number(),
  automaticReason: z.string().nullable(),
  couponCode: z.string().nullable(),
  couponDiscount: z.number(),
  /** Por qué el cupón no se aplicó (inválido, vencido, menor que el descuento automático…). */
  couponMessage: z.string().nullable(),
  appliedRule: pricingRuleSchema,
  pointsAvailable: z.number().int().nullable(),
  pointsRedeemed: z.number().int(),
  pointsDiscount: z.number(),
  pointsMaxRedeemable: z.number().int(),
  pointsMessage: z.string().nullable(),
  pointValue: z.number(),
  discountAmount: z.number(),
  total: z.number(),
  couponsEnabled: z.boolean(),
  pointsEnabled: z.boolean(),
});
export type CheckoutQuote = z.infer<typeof checkoutQuoteSchema>;

export const loyaltyEntrySchema = z.object({
  id: dbIdSchema,
  kind: z.enum(["EARN", "REDEEM", "RETURN"]),
  points: z.number().int(),
  orderNumber: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.string().datetime(),
});
export type LoyaltyEntry = z.infer<typeof loyaltyEntrySchema>;
export const LOYALTY_ENTRY_LABELS: Record<LoyaltyEntry["kind"], string> = { EARN: "Ganados", REDEEM: "Canjeados", RETURN: "Devueltos" };

export const loyaltySummarySchema = z.object({
  companyId: companyIdSchema,
  enabled: z.boolean(),
  requiredPlan: z.string().nullable(),
  balance: z.number().int(),
  balanceValue: z.number(),
  pointValue: z.number(),
  earnPerAmount: z.number(),
  entries: z.array(loyaltyEntrySchema),
});
export type LoyaltySummary = z.infer<typeof loyaltySummarySchema>;

export const loyaltySettingsSchema = z.object({
  companyId: companyIdSchema,
  earnPerAmount: z.number().min(1).max(100_000),
  pointValue: z.number().positive().max(10),
});
export type LoyaltySettings = z.infer<typeof loyaltySettingsSchema>;
