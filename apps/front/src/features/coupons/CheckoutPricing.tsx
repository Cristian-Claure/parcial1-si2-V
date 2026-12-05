import { useState } from "react";
import { formatMoney, type CheckoutQuote } from "@velora/contracts";
import { Notice } from "../../shared/feedback/Notice";
import type { useCheckoutPricing } from "./useCheckoutPricing";

export function PricingSummary({ pricing, offline, fallbackSubtotal, currency }: {
  pricing: ReturnType<typeof useCheckoutPricing>;
  offline: boolean;
  fallbackSubtotal: number;
  currency: string;
}) {
  const [draft, setDraft] = useState("");
  const [pointsDraft, setPointsDraft] = useState("");
  const data: CheckoutQuote | undefined = pricing.quote.data;
  if (offline || !data) {
    return (
      <>
        <div className="preview-total"><span>Subtotal</span><strong>{formatMoney(fallbackSubtotal, currency)}</strong></div>
        {offline ? <Notice>Sin conexión no se aplican cupones ni puntos; el total final se calcula al sincronizar.</Notice> : null}
      </>
    );
  }
  return (
    <div className="pricing">
      {data.couponsEnabled ? (
        <form className="inline-form" onSubmit={(event) => { event.preventDefault(); pricing.setCouponCode(draft.trim().toUpperCase() || null); }}>
          <label>Cupón<input value={draft} maxLength={32} autoComplete="off" onChange={(event) => setDraft(event.target.value)} placeholder="Código" /></label>
          <button className="button small secondary" type="submit">Aplicar</button>
          {pricing.couponCode ? <button className="button small secondary" type="button" onClick={() => { setDraft(""); pricing.setCouponCode(null); }}>Quitar</button> : null}
        </form>
      ) : null}
      {data.couponMessage ? <Notice kind={data.appliedRule === "COUPON" ? "success" : "warning"}>{data.couponMessage}</Notice> : null}
      {data.pointsEnabled && data.pointsAvailable !== null ? (
        <form className="inline-form" onSubmit={(event) => { event.preventDefault(); pricing.setPoints(Math.max(0, Math.floor(Number(pointsDraft) || 0))); }}>
          <label>Canjear puntos (tienes {data.pointsAvailable}; máx. {data.pointsMaxRedeemable})
            <input type="number" min={0} max={data.pointsMaxRedeemable} inputMode="numeric" value={pointsDraft} onChange={(event) => setPointsDraft(event.target.value)} />
          </label>
          <button className="button small secondary" type="submit" disabled={data.pointsMaxRedeemable === 0}>Canjear</button>
          {data.pointsMaxRedeemable > 0 ? <button className="button small secondary" type="button" onClick={() => { setPointsDraft(String(data.pointsMaxRedeemable)); pricing.setPoints(data.pointsMaxRedeemable); }}>Usar el máximo</button> : null}
        </form>
      ) : null}
      {data.pointsMessage ? <Notice kind="warning">{data.pointsMessage}</Notice> : null}
      <dl className="pricing-lines" aria-live="polite">
        <div><dt>Subtotal</dt><dd>{formatMoney(data.subtotal, data.currency)}</dd></div>
        {data.automaticDiscount > 0 ? <div><dt>Descuento automático{data.automaticReason ? <small> · {data.automaticReason}</small> : null}</dt><dd>−{formatMoney(data.automaticDiscount, data.currency)}</dd></div> : null}
        {data.couponDiscount > 0 ? <div><dt>Cupón {data.couponCode}</dt><dd>−{formatMoney(data.couponDiscount, data.currency)}</dd></div> : null}
        {data.pointsDiscount > 0 ? <div><dt>{data.pointsRedeemed} puntos</dt><dd>−{formatMoney(data.pointsDiscount, data.currency)}</dd></div> : null}
      </dl>
      <div className="preview-total"><span>Total a pagar</span><strong>{formatMoney(data.total, data.currency)}</strong></div>
      {pricing.quote.isFetching ? <small className="muted">Actualizando…</small> : null}
    </div>
  );
}
