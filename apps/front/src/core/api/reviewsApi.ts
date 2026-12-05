import type {
  AdminReviewPage, MyProductReviewResponse, MyReviewResponse, PublicReviewPage, ReviewStatus, ReviewSummaryResponse, ReviewUpsertRequest,
} from "@velora/contracts";
import { apiRequest, jsonBody } from "./apiClient";

const q = (value: string) => encodeURIComponent(value);
type OperationsRole = "ADMIN" | "STORE_MANAGER";
const prefix = (role: OperationsRole) => (role === "ADMIN" ? "admin" : "manager");

/** Módulo A · reseñas. */
export const reviewsApi = {
  page: (companyId: string, productId: string, page = 1, pageSize = 5) =>
    apiRequest<PublicReviewPage>(`/api/catalog/products/${productId}/reviews?companyId=${q(companyId)}&page=${page}&pageSize=${pageSize}`),
  summary: (companyId: string, productId: string) =>
    apiRequest<ReviewSummaryResponse>(`/api/catalog/products/${productId}/reviews/summary?companyId=${q(companyId)}`),
  mine: (productId: string) => apiRequest<MyProductReviewResponse>(`/api/customer/products/${productId}/review`),
  upsert: (productId: string, body: ReviewUpsertRequest) =>
    apiRequest<MyReviewResponse>(`/api/customer/products/${productId}/review`, { method: "PUT", body: jsonBody(body) }),
  moderation: (role: OperationsRole, companyId: string, status: ReviewStatus | "", page: number) =>
    apiRequest<AdminReviewPage>(`/api/${prefix(role)}/reviews?companyId=${q(companyId)}&page=${page}&pageSize=20${status ? `&status=${status}` : ""}`),
  publish: (role: OperationsRole, reviewId: string) =>
    apiRequest<MyReviewResponse>(`/api/${prefix(role)}/reviews/${reviewId}/publish`, { method: "POST", body: jsonBody({}) }),
  reject: (role: OperationsRole, reviewId: string, reason: string) =>
    apiRequest<MyReviewResponse>(`/api/${prefix(role)}/reviews/${reviewId}/reject`, { method: "POST", body: jsonBody({ reason }) }),
  regenerate: (role: OperationsRole, productId: string) =>
    apiRequest<ReviewSummaryResponse>(`/api/${prefix(role)}/products/${productId}/reviews/summary`, { method: "POST", body: jsonBody({}) }),
};
