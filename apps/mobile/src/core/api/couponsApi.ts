import type { CheckoutQuote, CheckoutQuoteRequest, LoyaltySummary } from "@velora/contracts";
import { apiRequest, jsonBody } from "./apiClient";

/** Módulo C · cotización (punto único de cálculo en el servidor) y puntos. */
export const couponsApi = {
  quote: (body: CheckoutQuoteRequest) => apiRequest<CheckoutQuote>("/api/customer/checkout/quote", { method: "POST", body: jsonBody(body) }),
  loyalty: (companyId: string) => apiRequest<LoyaltySummary>(`/api/customer/loyalty?companyId=${encodeURIComponent(companyId)}`),
};
