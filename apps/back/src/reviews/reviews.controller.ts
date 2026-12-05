import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import {
  adminReviewQuerySchema, catalogCompanyQuerySchema, reviewListQuerySchema, reviewRejectRequestSchema, reviewUpsertRequestSchema,
  type AdminReviewPage, type AdminReviewQuery, type CatalogCompanyQuery, type MyProductReviewResponse, type MyReviewResponse,
  type PublicReviewPage, type ReviewListQuery, type ReviewRejectRequest, type ReviewSummaryResponse, type ReviewUpsertRequest,
} from "@velora/contracts";
import { z } from "zod";
import { BearerAuthGuard } from "../auth/bearer-auth.guard.js";
import type { AuthPrincipal } from "../auth/security.js";
import { RequireRoles } from "../common/authz/roles.decorator.js";
import { RolesGuard } from "../common/authz/roles.guard.js";
import { ApiHttpError } from "../common/http/api-http.error.js";
import type { AuthenticatedRequest } from "../common/http/authenticated-request.js";
import { ZodValidationPipe } from "../common/http/zod-validation.pipe.js";
import { ReviewsService } from "./reviews.service.js";

function principal(request: AuthenticatedRequest): AuthPrincipal {
  if (!request.authPrincipal) throw new ApiHttpError(401, "No autenticado.");
  return request.authPrincipal;
}

const myReviewsQuerySchema = z.object({ companyId: z.string().uuid().optional() });

/** Lectura pública: solo reseñas PUBLICADAS del producto de la empresa indicada. */
@Controller("api/catalog/products/:productId/reviews")
export class PublicReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  list(@Param("productId", new ParseUUIDPipe()) productId: string, @Query(new ZodValidationPipe(reviewListQuerySchema)) query: ReviewListQuery): Promise<PublicReviewPage> {
    return this.reviews.publicPage(productId, query);
  }

  @Get("summary")
  summary(@Param("productId", new ParseUUIDPipe()) productId: string, @Query(new ZodValidationPipe(catalogCompanyQuerySchema)) query: CatalogCompanyQuery): Promise<ReviewSummaryResponse> {
    return this.reviews.publicSummary(productId, query.companyId);
  }
}

@Controller("api/customer")
@UseGuards(BearerAuthGuard, RolesGuard)
@RequireRoles("CUSTOMER")
export class CustomerReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get("reviews")
  mine(@Req() request: AuthenticatedRequest, @Query(new ZodValidationPipe(myReviewsQuerySchema)) query: { companyId?: string }): Promise<MyReviewResponse[]> {
    return this.reviews.listMine(principal(request), query.companyId ?? null);
  }

  @Get("products/:productId/review")
  mineForProduct(@Req() request: AuthenticatedRequest, @Param("productId", new ParseUUIDPipe()) productId: string): Promise<MyProductReviewResponse> {
    return this.reviews.myProductReview(principal(request), productId);
  }

  @Put("products/:productId/review")
  upsert(
    @Req() request: AuthenticatedRequest,
    @Param("productId", new ParseUUIDPipe()) productId: string,
    @Body(new ZodValidationPipe(reviewUpsertRequestSchema)) body: ReviewUpsertRequest,
  ): Promise<MyReviewResponse> {
    return this.reviews.upsert(principal(request), productId, body);
  }
}

/** Moderación: propietario (todas las sucursales de su empresa) y encargado (solo su sucursal). */
@Controller("api")
@UseGuards(BearerAuthGuard, RolesGuard)
@RequireRoles("ADMIN", "STORE_MANAGER")
export class ReviewModerationController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get(["admin/reviews", "manager/reviews"])
  list(@Req() request: AuthenticatedRequest, @Query(new ZodValidationPipe(adminReviewQuerySchema)) query: AdminReviewQuery): Promise<AdminReviewPage> {
    return this.reviews.adminPage(principal(request), query);
  }

  @Post(["admin/reviews/:reviewId/publish", "manager/reviews/:reviewId/publish"])
  @HttpCode(HttpStatus.OK)
  publish(@Req() request: AuthenticatedRequest, @Param("reviewId", new ParseUUIDPipe()) reviewId: string): Promise<MyReviewResponse> {
    return this.reviews.publish(principal(request), reviewId);
  }

  @Post(["admin/reviews/:reviewId/reject", "manager/reviews/:reviewId/reject"])
  @HttpCode(HttpStatus.OK)
  reject(
    @Req() request: AuthenticatedRequest,
    @Param("reviewId", new ParseUUIDPipe()) reviewId: string,
    @Body(new ZodValidationPipe(reviewRejectRequestSchema)) body: ReviewRejectRequest,
  ): Promise<MyReviewResponse> {
    return this.reviews.reject(principal(request), reviewId, body);
  }

  @Post(["admin/products/:productId/reviews/summary", "manager/products/:productId/reviews/summary"])
  @HttpCode(HttpStatus.OK)
  regenerate(@Req() request: AuthenticatedRequest, @Param("productId", new ParseUUIDPipe()) productId: string): Promise<ReviewSummaryResponse> {
    return this.reviews.regenerateSummary(principal(request), productId);
  }
}
