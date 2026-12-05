import { Injectable } from "@nestjs/common";
import type {
  AdminReviewPage, AdminReviewQuery, MyProductReviewResponse, MyReviewResponse, PublicReviewPage, ReviewListQuery, ReviewRejectRequest,
  ReviewSummaryResponse, ReviewUpsertRequest,
} from "@velora/contracts";
import type { AuthPrincipal } from "../auth/security.js";
import { assertCompanyAccess, TenantScopeService, type ActorAccessContext } from "../common/authz/tenant-scope.service.js";
import { ApiHttpError } from "../common/http/api-http.error.js";
import { ReviewSummaryService } from "./review-summary.service.js";
import { ReviewsRepository, type ProductInfo } from "./reviews.repository.js";

@Injectable()
export class ReviewsService {
  constructor(
    private readonly reviews: ReviewsRepository,
    private readonly summaries: ReviewSummaryService,
    private readonly scope: TenantScopeService,
  ) {}

  // ----------------------------------------------------------------- público

  async publicPage(productId: string, query: ReviewListQuery): Promise<PublicReviewPage> {
    const product = await this.publicProduct(productId, query.companyId);
    const [page, stats] = await Promise.all([
      this.reviews.publicPage(product.id, product.companyId, query.page, query.pageSize),
      this.reviews.stats(product.id, product.companyId),
    ]);
    return { items: page.items, page: query.page, pageSize: query.pageSize, total: page.total, stats };
  }

  async publicSummary(productId: string, companyId: string): Promise<ReviewSummaryResponse> {
    return this.summaries.view(await this.publicProduct(productId, companyId));
  }

  /** El producto debe existir, estar activo y pertenecer a la empresa consultada (si no, 404). */
  private async publicProduct(productId: string, companyId: string): Promise<ProductInfo> {
    const product = await this.reviews.product(productId);
    if (!product || product.companyId !== companyId || product.status !== "ACTIVE") throw new ApiHttpError(404, "Producto no encontrado.");
    return product;
  }

  // ----------------------------------------------------------------- cliente

  async myProductReview(principal: AuthPrincipal, productId: string): Promise<MyProductReviewResponse> {
    const actor = await this.customer(principal);
    const product = await this.reviews.product(productId);
    if (!product) throw new ApiHttpError(404, "Producto no encontrado.");
    const [review, eligibility] = await Promise.all([this.reviews.mine(actor.userId, productId), this.reviews.eligibility(actor.userId, productId)]);
    if (review) return { productId, eligible: Boolean(eligibility), reason: "ALREADY_REVIEWED", review };
    return { productId, eligible: Boolean(eligibility), reason: eligibility ? "ELIGIBLE" : "NOT_PURCHASED", review: null };
  }

  async listMine(principal: AuthPrincipal, companyId: string | null): Promise<MyReviewResponse[]> {
    const actor = await this.customer(principal);
    return this.reviews.listMine(actor.userId, companyId);
  }

  /** Crear o editar la propia reseña. Exige un pedido FULFILLED de la empresa que incluya el producto. */
  async upsert(principal: AuthPrincipal, productId: string, request: ReviewUpsertRequest): Promise<MyReviewResponse> {
    const actor = await this.customer(principal);
    const product = await this.reviews.product(productId);
    if (!product) throw new ApiHttpError(404, "Producto no encontrado.");
    const eligibility = await this.reviews.eligibility(actor.userId, productId);
    if (!eligibility) {
      throw ApiHttpError.coded(403, "REVIEW_NOT_ELIGIBLE", "Solo puedes reseñar productos de pedidos entregados.", { productId });
    }
    await this.reviews.upsert({ customerId: actor.userId, eligibility, productId, rating: request.rating, title: request.title ?? null, body: request.body ?? null });
    const saved = await this.reviews.mine(actor.userId, productId);
    if (!saved) throw new ApiHttpError(500, "No se pudo guardar la reseña.");
    return saved;
  }

  // ----------------------------------------------------------------- administración

  async adminPage(principal: AuthPrincipal, query: AdminReviewQuery): Promise<AdminReviewPage> {
    const actor = await this.scope.requireCompany(principal, query.companyId);
    const page = await this.reviews.adminPage({
      companyId: query.companyId,
      storeId: actor.role === "STORE_MANAGER" ? actor.storeId : null,
      status: query.status, page: query.page, pageSize: query.pageSize,
    });
    return { items: page.items, page: query.page, pageSize: query.pageSize, total: page.total };
  }

  async publish(principal: AuthPrincipal, reviewId: string): Promise<MyReviewResponse> {
    return this.moderate(principal, reviewId, "PUBLISHED", null);
  }

  async reject(principal: AuthPrincipal, reviewId: string, request: ReviewRejectRequest): Promise<MyReviewResponse> {
    return this.moderate(principal, reviewId, "REJECTED", request.reason);
  }

  async regenerateSummary(principal: AuthPrincipal, productId: string): Promise<ReviewSummaryResponse> {
    const actor = await this.scope.resolve(principal);
    const product = await this.reviews.product(productId);
    if (!product) throw new ApiHttpError(404, "Producto no encontrado.");
    assertCompanyAccess(actor, product.companyId);
    return this.summaries.regenerate(product);
  }

  /**
   * Moderan el ENCARGADO de la sucursal que entregó el pedido y el PROPIETARIO de la empresa (todas).
   * La transición es condicionada al estado leído: si otro moderador ganó la carrera, 409.
   */
  private async moderate(principal: AuthPrincipal, reviewId: string, to: "PUBLISHED" | "REJECTED", reason: string | null): Promise<MyReviewResponse> {
    const actor = await this.scope.resolve(principal);
    const target = await this.reviews.moderationTarget(reviewId);
    if (!target) throw new ApiHttpError(404, "Reseña no encontrada.");
    assertCompanyAccess(actor, target.companyId);
    assertModerator(actor, target.storeId);
    if (target.status === to) throw new ApiHttpError(409, to === "PUBLISHED" ? "La reseña ya está publicada." : "La reseña ya fue rechazada.");
    const changed = await this.reviews.moderate({ reviewId, from: target.status, to, moderatorId: actor.userId, reason });
    if (!changed) throw new ApiHttpError(409, "La reseña cambió mientras la moderabas. Recarga la lista.");
    if (to === "PUBLISHED") {
      const product = await this.reviews.product(target.productId);
      if (product) this.summaries.refreshInBackground(product);
    }
    const saved = await this.reviews.byId(target.id);
    if (!saved) throw new ApiHttpError(404, "Reseña no encontrada.");
    return saved;
  }

  private async customer(principal: AuthPrincipal): Promise<ActorAccessContext> {
    const actor = await this.scope.resolve(principal);
    if (actor.role !== "CUSTOMER") throw new ApiHttpError(403, "La operación está disponible únicamente para clientes.");
    return actor;
  }
}

/** El encargado solo modera reseñas de su sucursal; el propietario (ya validado por empresa) todas. */
export function assertModerator(actor: ActorAccessContext, reviewStoreId: string): void {
  if (actor.role === "STORE_MANAGER" && actor.storeId !== reviewStoreId) {
    throw new ApiHttpError(403, "Solo puedes moderar reseñas de pedidos entregados por tu sucursal.");
  }
}
