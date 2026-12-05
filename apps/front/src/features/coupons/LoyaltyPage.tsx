import { useQuery } from "@tanstack/react-query";
import { formatDateTime, formatMoney, LOYALTY_ENTRY_LABELS } from "@velora/contracts";
import { couponsApi } from "../../core/api/couponsApi";
import { useCompanyStore } from "../../core/company/companyStore";
import { Notice } from "../../shared/feedback/Notice";

/** "Mis puntos": saldo y movimientos en la tienda activa. */
export function LoyaltyPage() {
  const companyId = useCompanyStore((state) => state.storefrontCompanyId);
  const loyalty = useQuery({ queryKey: ["loyalty", companyId], queryFn: () => couponsApi.loyalty(companyId!), enabled: Boolean(companyId) });
  if (!companyId) return <section className="page"><Notice kind="error">Elige una tienda.</Notice></section>;
  const data = loyalty.data;
  return (
    <section className="page">
      <div className="page-heading"><span className="eyebrow">MIS PUNTOS</span><h1>Puntos de fidelización</h1><p>Ganas puntos cuando tu pedido se entrega y los canjeas como descuento en el checkout (hasta el 30 % del subtotal).</p></div>
      {loyalty.isLoading ? <p className="muted">Cargando…</p> : null}
      {data && !data.enabled ? <Notice>Esta tienda no tiene programa de puntos{data.requiredPlan ? ` (disponible en el plan ${data.requiredPlan})` : ""}.</Notice> : null}
      {data?.enabled ? (
        <>
          <div className="panel loyalty-balance">
            <span>Saldo</span>
            <strong>{data.balance} puntos</strong>
            <small>Equivalen a {formatMoney(data.balanceValue)} · 1 punto por cada {data.earnPerAmount} BOB pagados · 1 punto = {data.pointValue} BOB</small>
          </div>
          <div className="panel">
            <h2>Movimientos</h2>
            {data.entries.length === 0 ? <p className="muted">Aún no tienes movimientos.</p> : null}
            <ul className="review-list">{data.entries.map((entry) => (
              <li key={entry.id} className="review-meta"><strong>{entry.points > 0 ? `+${entry.points}` : entry.points}</strong><span>{LOYALTY_ENTRY_LABELS[entry.kind]}{entry.orderNumber ? ` · ${entry.orderNumber}` : ""}</span><time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time></li>
            ))}</ul>
          </div>
        </>
      ) : null}
    </section>
  );
}
