import type { MyProductReviewResponse, MyReviewResponse, PublicReviewPage, ReviewSummaryResponse, ReviewUpsertRequest } from "@velora/contracts";
import { apiRequest, jsonBody } from "./apiClient";

const q = (value: string) => encodeURIComponent(value);

/** Módulo A · reseñas (cliente móvil). */
export const reviewsApi = {
  page: (companyId: string, productId: string, page = 1, pageSize = 5) =>
    apiRequest<PublicReviewPage>(`/api/catalog/products/${productId}/reviews?companyId=${q(companyId)}&page=${page}&pageSize=${pageSize}`),
  summary: (companyId: string, productId: string) =>
    apiRequest<ReviewSummaryResponse>(`/api/catalog/products/${productId}/reviews/summary?companyId=${q(companyId)}`),
  mine: (productId: string) => apiRequest<MyProductReviewResponse>(`/api/customer/products/${productId}/review`),
  upsert: (productId: string, body: ReviewUpsertRequest) =>
    apiRequest<MyReviewResponse>(`/api/customer/products/${productId}/review`, { method: "PUT", body: jsonBody(body) }),
};
