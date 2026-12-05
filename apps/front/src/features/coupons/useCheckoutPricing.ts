import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { couponsApi } from "../../core/api/couponsApi";

/**
 * Precio del checkout desde la COTIZACIÓN del servidor (punto único de cálculo): la web ya no calcula
 * descuentos. Sin conexión no hay cupones ni puntos (el total final se calcula al sincronizar).
 */
export function useCheckoutPricing(companyId: string | null, cartKey: string, online: boolean) {
  const [couponCode, setCouponCode] = useState<string | null>(null);
  const [points, setPoints] = useState(0);
  const quote = useQuery({
    queryKey: ["checkout-quote", companyId, cartKey, couponCode, points],
    queryFn: () => couponsApi.quote({ companyId: companyId!, ...(couponCode ? { couponCode } : {}), ...(points > 0 ? { pointsToRedeem: points } : {}) }),
    enabled: Boolean(companyId) && online,
    placeholderData: (previous) => previous,
  });
  const request = () => (quote.data ? {
    ...(couponCode ? { couponCode } : {}),
    ...(points > 0 ? { pointsToRedeem: quote.data.pointsRedeemed } : {}),
    expectedTotal: quote.data.total,
  } : {});
  return { quote, couponCode, setCouponCode, points, setPoints, request };
}
