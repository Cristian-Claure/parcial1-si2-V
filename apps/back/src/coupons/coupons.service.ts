import { Injectable } from "@nestjs/common";
import type {
  CheckoutQuote, CheckoutQuoteRequest, Coupon, CouponCreateRequest, CouponRedemption, CouponUpdateRequest, LoyaltySettings, LoyaltySummary,
} from "@velora/contracts";
import type { AuthPrincipal } from "../auth/security.js";
import { assertCompanyAccess, TenantScopeService } from "../common/authz/tenant-scope.service.js";
import { ApiHttpError } from "../common/http/api-http.error.js";
import { DatabaseService } from "../database/database.service.js";
import { PlanLimitsService } from "../plans/plan-limits.service.js";
import { CouponsRepository } from "./coupons.repository.js";
import { earnOrderPoints, type TxExecutor } from "./order-discounts.js";
import { OrderPricingService } from "./order-pricing.service.js";

@Injectable()
export class CouponsService {
  constructor(
    private readonly coupons: CouponsRepository,
    private readonly pricing: OrderPricingService,
    private readonly limits: PlanLimitsService,
    private readonly scope: TenantScopeService,
    private readonly database: DatabaseService,
  ) {}

  // ------------------------------------------------------------- propietario

  async list(principal: AuthPrincipal, companyId: string): Promise<Coupon[]> {
    await this.owner(principal, companyId);
    return this.coupons.list(companyId);
  }

  async create(principal: AuthPrincipal, request: CouponCreateRequest): Promise<Coupon> {
    const actor = await this.owner(principal, request.companyId);
    await this.limits.assertModule(request.companyId, "COUPONS");
    if (await this.coupons.codeExists(request.companyId, request.code)) throw new ApiHttpError(409, "Ya existe un cupón con ese código en esta tienda.");
    const id = await this.coupons.create(request, actor.userId);
    return (await this.coupons.byId(id))!;
  }

  async update(principal: AuthPrincipal, couponId: string, request: CouponUpdateRequest): Promise<Coupon> {
    const coupon = await this.couponOwned(principal, couponId);
    if (request.active === true) await this.limits.assertModule(coupon.companyId, "COUPONS");
    if (request.maxUses !== undefined && request.maxUses !== null && request.maxUses < coupon.usesCount) {
      throw new ApiHttpError(409, `El cupón ya se usó ${coupon.usesCount} veces; el máximo no puede ser menor.`);
    }
    await this.coupons.update(couponId, request);
    return (await this.coupons.byId(couponId))!;
  }

  async redemptions(principal: AuthPrincipal, couponId: string): Promise<CouponRedemption[]> {
    await this.couponOwned(principal, couponId);
    return this.coupons.redemptions(couponId);
  }

  async loyaltySettings(principal: AuthPrincipal, companyId: string): Promise<LoyaltySettings> {
    await this.owner(principal, companyId);
    return { companyId, ...(await this.coupons.loyaltySettings(companyId)) };
  }

  async saveLoyaltySettings(principal: AuthPrincipal, request: LoyaltySettings): Promise<LoyaltySettings> {
    await this.owner(principal, request.companyId);
    await this.limits.assertModule(request.companyId, "LOYALTY_POINTS");
    await this.coupons.saveLoyaltySettings(request.companyId, request.earnPerAmount, request.pointValue);
    return { companyId: request.companyId, ...(await this.coupons.loyaltySettings(request.companyId)) };
  }

  // ------------------------------------------------------------- cliente

  /** Cotización de la bolsa activa con la MISMA función que usa la creación del pedido (sin bloqueos). */
  async quote(principal: AuthPrincipal, request: CheckoutQuoteRequest): Promise<CheckoutQuote> {
    const customerId = await this.customer(principal);
    const cart = await this.coupons.activeCart(customerId, request.companyId);
    if (!cart.items || !cart.currency) throw ApiHttpError.coded(409, "EMPTY_CART", "Tu bolsa está vacía.", {});
    const result = await this.pricing.price(this.database.db, {
      companyId: request.companyId, customerId, subtotal: cart.subtotal, currency: cart.currency,
      couponCode: request.couponCode, pointsToRedeem: request.pointsToRedeem,
    }, false);
    const { couponId: _couponId, couponInvalid: _couponInvalid, ...quote } = result;
    void _couponId; void _couponInvalid;
    return quote;
  }

  async loyaltySummary(principal: AuthPrincipal, companyId: string): Promise<LoyaltySummary> {
    const customerId = await this.customer(principal);
    const enabled = await this.limits.hasModule(companyId, "LOYALTY_POINTS");
    const settings = await this.coupons.loyaltySettings(companyId);
    const balance = await this.coupons.balance(this.database.db, companyId, customerId, false);
    return {
      companyId, enabled, requiredPlan: enabled ? null : await this.limits.requiredPlanForModule("LOYALTY_POINTS"),
      balance, balanceValue: Math.round(balance * settings.pointValue * 100) / 100, pointValue: settings.pointValue, earnPerAmount: settings.earnPerAmount,
      entries: await this.coupons.ledger(companyId, customerId),
    };
  }

  /** Hook de OrderOperationsRepository.fulfill: puntos ganados en la misma transacción (solo MAX). */
  earnForFulfilledOrder(tx: TxExecutor, orderId: string): Promise<number> {
    return earnOrderPoints(tx, orderId, (companyId) => this.limits.hasModule(companyId, "LOYALTY_POINTS"));
  }

  // ------------------------------------------------------------- apoyo

  private async owner(principal: AuthPrincipal, companyId: string) {
    const actor = await this.scope.resolve(principal);
    if (actor.role !== "ADMIN" && actor.role !== "PLATFORM_ADMIN") throw new ApiHttpError(403, "Solo el propietario administra cupones y puntos.");
    assertCompanyAccess(actor, companyId);
    return actor;
  }

  private async couponOwned(principal: AuthPrincipal, couponId: string): Promise<Coupon> {
    const coupon = await this.coupons.byId(couponId);
    if (!coupon) throw new ApiHttpError(404, "Cupón no encontrado.");
    await this.owner(principal, coupon.companyId);
    return coupon;
  }

  private async customer(principal: AuthPrincipal): Promise<string> {
    const actor = await this.scope.resolve(principal);
    if (actor.role !== "CUSTOMER") throw new ApiHttpError(403, "La operación está disponible únicamente para clientes.");
    return actor.userId;
  }
}
