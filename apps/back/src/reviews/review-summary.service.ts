import { randomBytes } from "node:crypto";
import { Injectable, Logger } from "@nestjs/common";
import {
  REVIEW_SUMMARY_MIN_REVIEWS, REVIEW_SUMMARY_REFRESH_EVERY, reviewAiSummarySchema, type ReviewAiSummary, type ReviewSummaryResponse,
} from "@velora/contracts";
import { StructuredCompletionService } from "../ai/structured-completion.js";
import { ApiHttpError } from "../common/http/api-http.error.js";
import { PlanLimitsService } from "../plans/plan-limits.service.js";
import {
  buildSummaryInput, buildSummaryInstructions, SUMMARY_JSON_SCHEMA, SUMMARY_MAX_OUTPUT_TOKENS, SUMMARY_MAX_REVIEWS, validateSummaryOutput,
} from "./review-prompt.js";
import { ReviewsRepository, type ProductInfo } from "./reviews.repository.js";

/** Sin reseñas nuevas, una regeneración a pedido se acepta como máximo cada 10 minutos por producto. */
export const SUMMARY_MANUAL_COOLDOWN_MS = 10 * 60 * 1000;

export const FRIENDLY_SUMMARY_ERROR = "No pudimos generar el resumen en este momento. Las reseñas siguen visibles; inténtalo más tarde.";

export type GenerationOutcome = "GENERATED" | "BUSY" | "FAILED" | "NOT_CONFIGURED";

@Injectable()
export class ReviewSummaryService {
  private readonly logger = new Logger(ReviewSummaryService.name);

  constructor(
    private readonly reviews: ReviewsRepository,
    private readonly ai: StructuredCompletionService,
    private readonly limits: PlanLimitsService,
  ) {}

  async view(product: ProductInfo): Promise<ReviewSummaryResponse> {
    const [stats, row, aiAvailable] = await Promise.all([
      this.reviews.stats(product.id, product.companyId),
      this.reviews.summary(product.id, product.companyId),
      this.limits.hasModule(product.companyId, "REVIEW_AI_SUMMARY"),
    ]);
    const requiredPlan = aiAvailable ? null : await this.limits.requiredPlanForModule("REVIEW_AI_SUMMARY");
    return {
      productId: product.id,
      stats,
      aiAvailable,
      requiredPlan,
      status: aiAvailable ? row?.status ?? "NONE" : "NONE",
      ai: aiAvailable ? row?.summary ?? null : null,
      summarizedCount: aiAvailable ? row?.summarizedCount ?? 0 : 0,
      generatedAt: aiAvailable ? row?.generatedAt ?? null : null,
    };
  }

  /**
   * Tras publicar una reseña: regenera en segundo plano si hay 5 publicadas nuevas desde el último
   * resumen, el plan lo incluye y la IA está configurada. Nunca bloquea ni falla la moderación.
   */
  refreshInBackground(product: ProductInfo): void {
    queueMicrotask(() => {
      void this.refreshIfDue(product).catch((error: unknown) => this.logger.warn(`Resumen de reseñas omitido: ${error instanceof Error ? error.message : "error"}`));
    });
  }

  async refreshIfDue(product: ProductInfo): Promise<GenerationOutcome | "NOT_DUE"> {
    if (!this.ai.configured()) return "NOT_CONFIGURED";
    if (!(await this.limits.hasModule(product.companyId, "REVIEW_AI_SUMMARY"))) return "NOT_DUE";
    const [published, row] = await Promise.all([this.reviews.publishedCount(product.id, product.companyId), this.reviews.summary(product.id, product.companyId)]);
    if (published < REVIEW_SUMMARY_MIN_REVIEWS || published - (row?.summarizedCount ?? 0) < REVIEW_SUMMARY_REFRESH_EVERY) return "NOT_DUE";
    return this.generate(product);
  }

  /** Regeneración a pedido del encargado o del propietario (402 sin plan; 409/429/502 con mensaje claro). */
  async regenerate(product: ProductInfo): Promise<ReviewSummaryResponse> {
    await this.limits.assertModule(product.companyId, "REVIEW_AI_SUMMARY");
    if (!this.ai.configured()) throw new ApiHttpError(503, "El resumen con IA no está configurado en este servidor.");
    const [published, row] = await Promise.all([this.reviews.publishedCount(product.id, product.companyId), this.reviews.summary(product.id, product.companyId)]);
    if (published < REVIEW_SUMMARY_MIN_REVIEWS) throw new ApiHttpError(409, `Se necesitan al menos ${REVIEW_SUMMARY_MIN_REVIEWS} reseñas publicadas para generar el resumen.`);
    const noNews = row?.status === "READY" && row.summarizedCount === published;
    if (noNews && row.generatedAt && Date.now() - new Date(row.generatedAt).getTime() < SUMMARY_MANUAL_COOLDOWN_MS) {
      throw new ApiHttpError(429, "El resumen ya está al día. Podrás regenerarlo en unos minutos o cuando haya reseñas nuevas.");
    }
    const outcome = await this.generate(product);
    if (outcome === "BUSY") throw new ApiHttpError(409, "El resumen ya se está generando. Vuelve a consultar en unos segundos.");
    if (outcome === "FAILED") throw new ApiHttpError(502, FRIENDLY_SUMMARY_ERROR);
    return this.view(product);
  }

  /** Núcleo: reclama (FOR UPDATE), arma el prompt con datos escapados, llama con 1 reintento y guarda. */
  async generate(product: ProductInfo): Promise<GenerationOutcome> {
    const claimed = await this.reviews.claimSummary(product.id, product.companyId);
    if (!claimed) return "BUSY";
    try {
      const published = await this.reviews.publishedCount(product.id, product.companyId);
      const reviews = await this.reviews.publishedForPrompt(product.id, product.companyId, SUMMARY_MAX_REVIEWS);
      const result = await this.ai.complete<ReviewAiSummary>({
        name: "velora_review_summary",
        instructions: buildSummaryInstructions(product.name),
        input: buildSummaryInput(reviews, randomBytes(6).toString("hex")),
        jsonSchema: SUMMARY_JSON_SCHEMA,
        schema: reviewAiSummarySchema,
        maxOutputTokens: SUMMARY_MAX_OUTPUT_TOKENS,
        postValidate: validateSummaryOutput,
      });
      this.logger.log(`Resumen IA ${result.ok ? "OK" : "FALLÓ"} producto=${product.id} intentos=${result.attempts} tokens_in=${result.usage.inputTokens} tokens_out=${result.usage.outputTokens}`);
      if (!result.ok) {
        await this.reviews.failSummary(product.id, `${result.reason}: ${result.detail}`);
        return result.reason === "NOT_CONFIGURED" ? "NOT_CONFIGURED" : "FAILED";
      }
      await this.reviews.finishSummary(product.id, result.value, published, result.model);
      return "GENERATED";
    } catch (error) {
      await this.reviews.failSummary(product.id, error instanceof Error ? error.message : "Error inesperado.");
      return "FAILED";
    }
  }
}
