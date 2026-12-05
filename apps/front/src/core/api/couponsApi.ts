import type {
  CheckoutQuote, CheckoutQuoteRequest, Coupon, CouponCreateRequest, CouponRedemption, CouponUpdateRequest, LoyaltySettings, LoyaltySummary,
} from "@velora/contracts";
import { apiRequest, jsonBody } from "./apiClient";

const q = (value: string) => encodeURIComponent(value);

/** Módulo C · cupones y puntos. */
export const couponsApi = {
  quote: (body: CheckoutQuoteRequest) => apiRequest<CheckoutQuote>("/api/customer/checkout/quote", { method: "POST", body: jsonBody(body) }),
  loyalty: (companyId: string) => apiRequest<LoyaltySummary>(`/api/customer/loyalty?companyId=${q(companyId)}`),
  list: (companyId: string) => apiRequest<Coupon[]>(`/api/admin/coupons?companyId=${q(companyId)}`),
  create: (body: CouponCreateRequest) => apiRequest<Coupon>("/api/admin/coupons", { method: "POST", body: jsonBody(body) }),
  update: (couponId: string, body: CouponUpdateRequest) => apiRequest<Coupon>(`/api/admin/coupons/${couponId}`, { method: "PATCH", body: jsonBody(body) }),
  redemptions: (couponId: string) => apiRequest<CouponRedemption[]>(`/api/admin/coupons/${couponId}/redemptions`),
  settings: (companyId: string) => apiRequest<LoyaltySettings>(`/api/admin/loyalty/settings?companyId=${q(companyId)}`),
  saveSettings: (body: LoyaltySettings) => apiRequest<LoyaltySettings>("/api/admin/loyalty/settings", { method: "PUT", body: jsonBody(body) }),
};
