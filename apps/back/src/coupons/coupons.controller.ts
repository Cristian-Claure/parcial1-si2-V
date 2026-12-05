import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import {
  checkoutQuoteRequestSchema, couponCreateRequestSchema, couponListQuerySchema, couponUpdateRequestSchema, loyaltySettingsSchema,
  type CheckoutQuote, type CheckoutQuoteRequest, type Coupon, type CouponCreateRequest, type CouponRedemption, type CouponUpdateRequest,
  type LoyaltySettings, type LoyaltySummary,
} from "@velora/contracts";
import { BearerAuthGuard } from "../auth/bearer-auth.guard.js";
import type { AuthPrincipal } from "../auth/security.js";
import { RequireRoles } from "../common/authz/roles.decorator.js";
import { RolesGuard } from "../common/authz/roles.guard.js";
import { ApiHttpError } from "../common/http/api-http.error.js";
import type { AuthenticatedRequest } from "../common/http/authenticated-request.js";
import { ZodValidationPipe } from "../common/http/zod-validation.pipe.js";
import { CouponsService } from "./coupons.service.js";

function principal(request: AuthenticatedRequest): AuthPrincipal {
  if (!request.authPrincipal) throw new ApiHttpError(401, "No autenticado.");
  return request.authPrincipal;
}

/** Propietario: cupones (desde PLUS) y configuración de puntos (MAX). */
@Controller("api/admin")
@UseGuards(BearerAuthGuard, RolesGuard)
@RequireRoles("ADMIN")
export class AdminCouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Get("coupons")
  list(@Req() request: AuthenticatedRequest, @Query(new ZodValidationPipe(couponListQuerySchema)) query: { companyId: string }): Promise<Coupon[]> {
    return this.coupons.list(principal(request), query.companyId);
  }

  @Post("coupons")
  create(@Req() request: AuthenticatedRequest, @Body(new ZodValidationPipe(couponCreateRequestSchema)) body: CouponCreateRequest): Promise<Coupon> {
    return this.coupons.create(principal(request), body);
  }

  @Patch("coupons/:couponId")
  update(@Req() request: AuthenticatedRequest, @Param("couponId", new ParseUUIDPipe()) couponId: string, @Body(new ZodValidationPipe(couponUpdateRequestSchema)) body: CouponUpdateRequest): Promise<Coupon> {
    return this.coupons.update(principal(request), couponId, body);
  }

  @Get("coupons/:couponId/redemptions")
  redemptions(@Req() request: AuthenticatedRequest, @Param("couponId", new ParseUUIDPipe()) couponId: string): Promise<CouponRedemption[]> {
    return this.coupons.redemptions(principal(request), couponId);
  }

  @Get("loyalty/settings")
  settings(@Req() request: AuthenticatedRequest, @Query(new ZodValidationPipe(couponListQuerySchema)) query: { companyId: string }): Promise<LoyaltySettings> {
    return this.coupons.loyaltySettings(principal(request), query.companyId);
  }

  @Put("loyalty/settings")
  saveSettings(@Req() request: AuthenticatedRequest, @Body(new ZodValidationPipe(loyaltySettingsSchema)) body: LoyaltySettings): Promise<LoyaltySettings> {
    return this.coupons.saveLoyaltySettings(principal(request), body);
  }
}

/** Cliente: cotización (punto único de cálculo) y "Mis puntos". */
@Controller("api/customer")
@UseGuards(BearerAuthGuard, RolesGuard)
@RequireRoles("CUSTOMER")
export class CustomerCouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Post("checkout/quote")
  @HttpCode(HttpStatus.OK)
  quote(@Req() request: AuthenticatedRequest, @Body(new ZodValidationPipe(checkoutQuoteRequestSchema)) body: CheckoutQuoteRequest): Promise<CheckoutQuote> {
    return this.coupons.quote(principal(request), body);
  }

  @Get("loyalty")
  loyalty(@Req() request: AuthenticatedRequest, @Query(new ZodValidationPipe(couponListQuerySchema)) query: { companyId: string }): Promise<LoyaltySummary> {
    return this.coupons.loyaltySummary(principal(request), query.companyId);
  }
}
