import { MIN_ORDER_TOTAL, POINTS_REDEEM_MAX_RATIO, roundMoney, type CheckoutQuote, type CouponKind, type PricingRule } from "@velora/contracts";

/**
 * Reglas de precio del módulo C (función pura; la usa OrderPricingService para cotizar Y para crear):
 *  1. Descuento automático MAX (escalones del plan) vs. cupón: NO se combinan, se aplica el MAYOR.
 *  2. Los puntos canjeados se SUMAN al ganador, con tope del 30 % del subtotal.
 *  3. El total nunca baja de MIN_ORDER_TOTAL (los pagos exigen monto > 0).
 *  4. Redondeo único: 2 decimales, mitad hacia arriba (roundMoney).
 */
export interface CouponCandidate {
  id: string;
  code: string;
  kind: CouponKind;
  value: number;
  maxDiscount: number | null;
}

export interface PricingInput {
  currency: string;
  subtotal: number;
  automatic: { amount: number; reason: string | null };
  coupon: CouponCandidate | null;
  /** Motivo por el que el cupón pedido no es válido (null si es válido o no se pidió). */
  couponError: string | null;
  couponRequested: string | null;
  pointsEnabled: boolean;
  couponsEnabled: boolean;
  pointsBalance: number;
  pointsRequested: number;
  pointValue: number;
}

export interface PricingResult extends CheckoutQuote {
  couponId: string | null;
  /** Se pidió un cupón y NO es válido (en la creación del pedido es un error, no un aviso). */
  couponInvalid: boolean;
}

export function couponAmount(coupon: CouponCandidate, subtotal: number): number {
  const raw = coupon.kind === "PERCENT" ? roundMoney((subtotal * coupon.value) / 100) : roundMoney(coupon.value);
  return Math.min(raw, coupon.maxDiscount ?? Number.POSITIVE_INFINITY, subtotal);
}

export function calculatePricing(input: PricingInput): PricingResult {
  const subtotal = roundMoney(input.subtotal);
  const room = Math.max(0, roundMoney(subtotal - MIN_ORDER_TOTAL));
  const automatic = Math.min(roundMoney(Math.max(0, input.automatic.amount)), room);
  const couponValue = input.coupon ? Math.min(couponAmount(input.coupon, subtotal), room) : 0;

  let rule: PricingRule = automatic > 0 ? "AUTOMATIC" : "NONE";
  let base = automatic;
  let couponMessage = input.couponError;
  if (input.coupon && couponValue > 0) {
    if (couponValue > automatic) {
      rule = "COUPON";
      base = couponValue;
    } else {
      couponMessage = `Tu descuento automático (${automatic.toFixed(2)} ${input.currency}) es mayor que el del cupón; se aplica el mayor.`;
    }
  }

  // Puntos: tope 30 % del subtotal y sin bajar del total mínimo.
  let pointsMessage: string | null = null;
  const pointValue = input.pointValue > 0 ? input.pointValue : 0;
  const capMoney = Math.min(roundMoney(subtotal * POINTS_REDEEM_MAX_RATIO), Math.max(0, roundMoney(room - base)));
  const maxByMoney = pointValue > 0 ? Math.floor(capMoney / pointValue + 1e-9) : 0;
  const pointsMaxRedeemable = input.pointsEnabled ? Math.max(0, Math.min(input.pointsBalance, maxByMoney)) : 0;
  let pointsRedeemed = 0;
  if (input.pointsRequested > 0) {
    if (!input.pointsEnabled) pointsMessage = "Los puntos no están disponibles en el plan de esta tienda.";
    else if (input.pointsRequested > input.pointsBalance) pointsMessage = `Solo tienes ${input.pointsBalance} puntos.`;
    else if (input.pointsRequested > pointsMaxRedeemable) pointsMessage = `Puedes canjear hasta ${pointsMaxRedeemable} puntos en este pedido (30 % del subtotal).`;
    pointsRedeemed = Math.min(input.pointsRequested, pointsMaxRedeemable);
  }
  const pointsDiscount = roundMoney(pointsRedeemed * pointValue);
  const discountAmount = roundMoney(base + pointsDiscount);
  return {
    currency: input.currency,
    subtotal,
    automaticDiscount: rule === "AUTOMATIC" ? automatic : 0,
    automaticReason: rule === "AUTOMATIC" ? input.automatic.reason : null,
    couponCode: rule === "COUPON" && input.coupon ? input.coupon.code : null,
    couponId: rule === "COUPON" && input.coupon ? input.coupon.id : null,
    couponInvalid: Boolean(input.couponRequested && input.couponError),
    couponDiscount: rule === "COUPON" ? couponValue : 0,
    couponMessage: input.couponRequested ? couponMessage : null,
    appliedRule: rule,
    pointsAvailable: input.pointsEnabled ? input.pointsBalance : null,
    pointsRedeemed,
    pointsDiscount,
    pointsMaxRedeemable,
    pointsMessage,
    pointValue,
    discountAmount,
    total: roundMoney(subtotal - discountAmount),
    couponsEnabled: input.couponsEnabled,
    pointsEnabled: input.pointsEnabled,
  };
}

/** Motivo legible guardado en orders.discount_reason (≤ 120). */
export function discountReason(result: PricingResult): string | null {
  const parts: string[] = [];
  if (result.appliedRule === "COUPON" && result.couponCode) parts.push(`Cupón ${result.couponCode}`);
  if (result.appliedRule === "AUTOMATIC" && result.automaticReason) parts.push(result.automaticReason);
  if (result.pointsRedeemed > 0) parts.push(`${result.pointsRedeemed} puntos canjeados`);
  return parts.length ? parts.join(" + ").slice(0, 120) : null;
}
