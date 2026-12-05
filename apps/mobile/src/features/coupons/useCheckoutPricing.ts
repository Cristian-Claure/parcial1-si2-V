import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { couponsApi } from "@/core/api/couponsApi";

/** Cotización del checkout móvil: el total mostrado es el que se cobra (sin cálculo local). */
export function useCheckoutPricing(companyId: string | null, cartKey: string, online: boolean) {
  const [couponCode, setCouponCode] = useState<string | null>(null);
  const [points, setPoints] = useState(0);
  const quote = useQuery({
    queryKey: ["checkout-quote", companyId, cartKey, couponCode, points],
    queryFn: () => couponsApi.quote({ companyId: companyId!, ...(couponCode ? { couponCode } : {}), ...(points > 0 ? { pointsToRedeem: points } : {}) }),
    enabled: Boolean(companyId) && online && cartKey !== "",
    placeholderData: (previous) => previous,
    retry: false,
  });
  const usesDiscounts = Boolean(couponCode) || points > 0;
  const request = () => (quote.data ? {
    ...(couponCode ? { couponCode } : {}),
    ...(points > 0 ? { pointsToRedeem: quote.data.pointsRedeemed } : {}),
    expectedTotal: quote.data.total,
  } : {});
  return { quote, couponCode, setCouponCode, points, setPoints, request, usesDiscounts };
}
