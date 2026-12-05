import { z } from "zod";
import { companyIdSchema } from "./companies.js";
import { dbIdSchema } from "./shared.js";

/** Módulo A · reseñas de productos con resumen por IA. */

export const REVIEW_TITLE_MAX = 80;
export const REVIEW_BODY_MAX = 1000;
export const REVIEW_REJECTION_REASON_MAX = 300;
export const REVIEW_PAGE_SIZE_MAX = 20;
/** Reseñas publicadas nuevas que disparan la regeneración del resumen por IA. */
export const REVIEW_SUMMARY_REFRESH_EVERY = 5;
/** Mínimo de reseñas publicadas para que exista un resumen por IA. */
export const REVIEW_SUMMARY_MIN_REVIEWS = 3;

export const reviewStatusSchema = z.enum(["PENDING", "PUBLISHED", "REJECTED"]);
export type ReviewStatus = z.infer<typeof reviewStatusSchema>;

const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" ? (value.trim() === "" ? null : value.trim()) : value),
    z.string().max(max).nullable().optional(),
  );

export const reviewUpsertRequestSchema = z.object({
  rating: z.number().int().min(1).max(5),
  title: optionalText(REVIEW_TITLE_MAX),
  body: optionalText(REVIEW_BODY_MAX),
});
export type ReviewUpsertRequest = z.infer<typeof reviewUpsertRequestSchema>;

export const reviewRejectRequestSchema = z.object({
  reason: z.string().trim().min(3).max(REVIEW_REJECTION_REASON_MAX),
});
export type ReviewRejectRequest = z.infer<typeof reviewRejectRequestSchema>;

/** Reseña pública: sin correo ni apellido completo del cliente. */
export const publicReviewSchema = z.object({
  id: dbIdSchema,
  rating: z.number().int().min(1).max(5),
  title: z.string().nullable(),
  body: z.string().nullable(),
  authorName: z.string(),
  publishedAt: z.string().datetime(),
});
export type PublicReview = z.infer<typeof publicReviewSchema>;

export const reviewStatsSchema = z.object({
  average: z.number().nullable(),
  count: z.number().int().nonnegative(),
  /** Conteo por estrellas: índice 0 = 1 estrella … índice 4 = 5 estrellas. */
  distribution: z.array(z.number().int().nonnegative()).length(5),
});
export type ReviewStats = z.infer<typeof reviewStatsSchema>;

export const reviewListQuerySchema = z.object({
  companyId: companyIdSchema,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(REVIEW_PAGE_SIZE_MAX).default(10),
});
export type ReviewListQuery = z.infer<typeof reviewListQuerySchema>;

export const publicReviewPageSchema = z.object({
  items: z.array(publicReviewSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
  stats: reviewStatsSchema,
});
export type PublicReviewPage = z.infer<typeof publicReviewPageSchema>;

export const reviewAiSentimentSchema = z.enum(["POSITIVE", "MIXED", "NEGATIVE"]);

/** Salida estructurada del modelo (también lo que se guarda en caché). */
export const reviewAiSummarySchema = z.object({
  summary: z.string().min(1).max(500),
  pros: z.array(z.string().min(1).max(120)).max(4),
  cons: z.array(z.string().min(1).max(120)).max(4),
  sentiment: reviewAiSentimentSchema,
});
export type ReviewAiSummary = z.infer<typeof reviewAiSummarySchema>;

export const reviewSummaryStatusSchema = z.enum(["NONE", "GENERATING", "READY", "FAILED"]);
export type ReviewSummaryStatus = z.infer<typeof reviewSummaryStatusSchema>;

export const reviewSummaryResponseSchema = z.object({
  productId: dbIdSchema,
  stats: reviewStatsSchema,
  /** El plan de la empresa incluye el resumen con IA. */
  aiAvailable: z.boolean(),
  /** Plan mínimo que lo incluye cuando no está disponible. */
  requiredPlan: z.string().nullable(),
  status: reviewSummaryStatusSchema,
  ai: reviewAiSummarySchema.nullable(),
  /** Reseñas publicadas que cubre el resumen. */
  summarizedCount: z.number().int().nonnegative(),
  generatedAt: z.string().datetime().nullable(),
});
export type ReviewSummaryResponse = z.infer<typeof reviewSummaryResponseSchema>;

export const reviewEligibilityReasonSchema = z.enum(["ELIGIBLE", "NOT_PURCHASED", "ALREADY_REVIEWED"]);

export const myReviewResponseSchema = z.object({
  id: dbIdSchema,
  companyId: companyIdSchema,
  productId: dbIdSchema,
  productName: z.string(),
  rating: z.number().int().min(1).max(5),
  title: z.string().nullable(),
  body: z.string().nullable(),
  status: reviewStatusSchema,
  rejectionReason: z.string().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  publishedAt: z.string().datetime().nullable(),
});
export type MyReviewResponse = z.infer<typeof myReviewResponseSchema>;

/** Estado del cliente frente a un producto: si puede reseñar y su reseña actual. */
export const myProductReviewResponseSchema = z.object({
  productId: dbIdSchema,
  eligible: z.boolean(),
  reason: reviewEligibilityReasonSchema,
  review: myReviewResponseSchema.nullable(),
});
export type MyProductReviewResponse = z.infer<typeof myProductReviewResponseSchema>;

export const adminReviewQuerySchema = z.object({
  companyId: companyIdSchema,
  status: reviewStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export type AdminReviewQuery = z.infer<typeof adminReviewQuerySchema>;

export const adminReviewSchema = myReviewResponseSchema.extend({
  storeId: dbIdSchema,
  storeName: z.string(),
  orderNumber: z.string(),
  customerName: z.string(),
  moderatedAt: z.string().datetime().nullable(),
});
export type AdminReview = z.infer<typeof adminReviewSchema>;

export const adminReviewPageSchema = z.object({
  items: z.array(adminReviewSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});
export type AdminReviewPage = z.infer<typeof adminReviewPageSchema>;

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  PENDING: "En moderación",
  PUBLISHED: "Publicada",
  REJECTED: "Rechazada",
};

/** Texto accesible de una calificación: "4,5 de 5 estrellas". */
export function ratingLabel(value: number | null | undefined): string {
  if (value === null || value === undefined) return "Sin calificaciones";
  return `${value.toLocaleString("es-BO", { maximumFractionDigits: 1 })} de 5 estrellas`;
}
