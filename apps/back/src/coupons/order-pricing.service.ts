import { Injectable } from "@nestjs/common";
import { PlanLimitsService } from "../plans/plan-limits.service.js";
import { CouponsRepository, couponState, type CouponRow } from "./coupons.repository.js";
import type { TxExecutor } from "./order-discounts.js";
import { calculatePricing, type CouponCandidate, type PricingResult } from "./pricing-rules.js";

export interface PriceInput {
  companyId: string;
  customerId: string;
  subtotal: number;
  currency: string;
  couponCode?: string | undefined;
  pointsToRedeem?: number | undefined;
}

/**
 * PUNTO ÚNICO DE CÁLCULO del precio del pedido (cotización y creación usan esta misma función).
 * Con `lock` (creación) bloquea con FOR UPDATE en orden fijo: primero el cupón, luego la cuenta de puntos;
 * el stock se bloquea después, en OrdersRepository.createOnline.
 */
@Injectable()
export class OrderPricingService {
  constructor(
    private readonly coupons: CouponsRepository,
    private readonly limits: PlanLimitsService,
  ) {}

  async price(executor: TxExecutor, input: PriceInput, lock: boolean): Promise<PricingResult> {
    const [couponsEnabled, pointsEnabled, automatic] = await Promise.all([
      this.limits.hasModule(input.companyId, "COUPONS"),
      this.limits.hasModule(input.companyId, "LOYALTY_POINTS"),
      this.limits.discountResolver({ companyId: input.companyId, customerId: input.customerId, subtotal: input.subtotal }),
    ]);
    // 1) Cupón (FOR UPDATE primero).
    let coupon: CouponCandidate | null = null;
    let couponError: string | null = null;
    if (input.couponCode) {
      const row = await this.coupons.couponForCheckout(executor, input.companyId, input.couponCode, lock);
      couponError = await this.couponProblem(executor, row, input, couponsEnabled);
      if (!couponError && row) coupon = { id: row.id, code: row.code, kind: row.kind, value: row.value, maxDiscount: row.maxDiscount };
    }
    // 2) Cuenta de puntos (FOR UPDATE después del cupón).
    const pointsRequested = input.pointsToRedeem ?? 0;
    const balance = pointsEnabled ? await this.coupons.balance(executor, input.companyId, input.customerId, lock && pointsRequested > 0) : 0;
    const settings = await this.coupons.loyaltySettings(input.companyId, executor);
    return calculatePricing({
      currency: input.currency,
      subtotal: input.subtotal,
      automatic: { amount: automatic.amount, reason: automatic.reason },
      coupon,
      couponError,
      couponRequested: input.couponCode ?? null,
      couponsEnabled,
      pointsEnabled,
      pointsBalance: balance,
      pointsRequested,
      pointValue: settings.pointValue,
    });
  }

  private async couponProblem(executor: TxExecutor, row: CouponRow | null, input: PriceInput, enabled: boolean): Promise<string | null> {
    if (!row) return "El cupón no existe en esta tienda.";
    if (!enabled) return "Los cupones no están disponibles en el plan de esta tienda.";
    const state = couponState(row);
    if (state === "INACTIVE") return "El cupón está desactivado.";
    if (state === "SCHEDULED") return "El cupón aún no está vigente.";
    if (state === "EXPIRED") return "El cupón venció.";
    if (state === "EXHAUSTED") return "El cupón se agotó.";
    if ((await this.coupons.customerUses(executor, row.id, input.customerId)) >= row.maxUsesPerCustomer) return "Ya usaste este cupón el máximo de veces permitido.";
    if (input.subtotal < row.minSubtotal) return `El cupón requiere una compra mínima de ${row.minSubtotal.toFixed(2)} ${input.currency}.`;
    return null;
  }
}
