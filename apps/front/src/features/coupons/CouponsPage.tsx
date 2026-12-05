import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { COUPON_STATE_LABELS, formatDateTime, formatMoney, type Coupon, type CouponKind } from "@velora/contracts";
import { ApiClientError } from "../../core/api/apiClient";
import { couponsApi } from "../../core/api/couponsApi";
import { useOperationalCompanyId } from "../../core/company/useOperationalCompany";
import { Notice } from "../../shared/feedback/Notice";
import { toast } from "../../shared/feedback/toastStore";

const errorText = (error: unknown) => (error instanceof ApiClientError ? error.message : "No fue posible completar la operación.");
const EMPTY = { code: "", description: "", kind: "PERCENT" as CouponKind, value: "", maxDiscount: "", minSubtotal: "", endsAt: "", maxUses: "", maxUsesPerCustomer: "1" };

/** Propietario: cupones (desde PLUS) y configuración de puntos (MAX). */
export function CouponsPage() {
  const companyId = useOperationalCompanyId();
  const client = useQueryClient();
  const [form, setForm] = useState(EMPTY);
  const [selected, setSelected] = useState<Coupon | null>(null);
  const coupons = useQuery({ queryKey: ["coupons", companyId], queryFn: () => couponsApi.list(companyId!), enabled: Boolean(companyId) });
  const refresh = () => client.invalidateQueries({ queryKey: ["coupons", companyId] });
  const create = useMutation({
    mutationFn: () => couponsApi.create({
      companyId: companyId!, code: form.code, kind: form.kind, value: Number(form.value), minSubtotal: Number(form.minSubtotal || 0),
      maxUsesPerCustomer: Number(form.maxUsesPerCustomer || 1),
      ...(form.description.trim() ? { description: form.description.trim() } : {}),
      ...(form.maxDiscount ? { maxDiscount: Number(form.maxDiscount) } : {}),
      ...(form.endsAt ? { endsAt: new Date(`${form.endsAt}T23:59:59`).toISOString() } : {}),
      ...(form.maxUses ? { maxUses: Number(form.maxUses) } : {}),
    }),
    onSuccess: async () => { toast("Cupón creado."); setForm(EMPTY); await refresh(); },
  });
  const toggle = useMutation({ mutationFn: (coupon: Coupon) => couponsApi.update(coupon.id, { active: !coupon.active }), onSuccess: refresh, onError: (error) => toast(errorText(error)) });
  const submit = (event: FormEvent) => { event.preventDefault(); create.mutate(); };
  if (!companyId) return <section className="page"><Notice kind="error">Seleccione una empresa.</Notice></section>;
  const planBlocked = coupons.error instanceof ApiClientError && coupons.error.status === 402;
  return (
    <section className="page">
      <div className="page-heading"><span className="eyebrow">FIDELIZACIÓN</span><h1>Cupones y puntos</h1><p>El descuento automático y el cupón no se combinan: se aplica el mayor. Los puntos se suman con tope del 30 % del subtotal.</p></div>
      <form className="panel" onSubmit={submit}>
        <h2>Nuevo cupón</h2>
        <div className="form-grid">
          <label>Código<input required minLength={3} maxLength={32} pattern="[A-Za-z0-9_-]{3,32}" value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase() })} /></label>
          <label>Descripción (opcional)<input maxLength={160} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
          <label>Tipo<select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value as CouponKind })}><option value="PERCENT">Porcentaje</option><option value="FIXED">Monto fijo (BOB)</option></select></label>
          <label>{form.kind === "PERCENT" ? "Porcentaje (1–100)" : "Monto (BOB)"}<input required type="number" min={0.01} max={form.kind === "PERCENT" ? 100 : undefined} step="0.01" value={form.value} onChange={(event) => setForm({ ...form, value: event.target.value })} /></label>
          {form.kind === "PERCENT" ? <label>Tope del descuento (BOB, opcional)<input type="number" min={0.01} step="0.01" value={form.maxDiscount} onChange={(event) => setForm({ ...form, maxDiscount: event.target.value })} /></label> : null}
          <label>Compra mínima (BOB)<input type="number" min={0} step="0.01" value={form.minSubtotal} onChange={(event) => setForm({ ...form, minSubtotal: event.target.value })} /></label>
          <label>Vence el (opcional)<input type="date" value={form.endsAt} onChange={(event) => setForm({ ...form, endsAt: event.target.value })} /></label>
          <label>Usos máximos (opcional)<input type="number" min={1} value={form.maxUses} onChange={(event) => setForm({ ...form, maxUses: event.target.value })} /></label>
          <label>Usos por cliente<input type="number" min={1} max={100} value={form.maxUsesPerCustomer} onChange={(event) => setForm({ ...form, maxUsesPerCustomer: event.target.value })} /></label>
        </div>
        {create.error ? <Notice kind={create.error instanceof ApiClientError && create.error.status === 402 ? "warning" : "error"}>{errorText(create.error)}</Notice> : null}
        <div className="actions"><button className="button primary" disabled={create.isPending}>Crear cupón</button></div>
      </form>
      <div className="panel">
        <h2>Cupones</h2>
        {planBlocked ? <Notice kind="warning">{errorText(coupons.error)}</Notice> : null}
        {coupons.data && coupons.data.length === 0 ? <p className="muted">Aún no hay cupones.</p> : null}
        <div className="table-wrap"><table>
          <thead><tr><th scope="col">Código</th><th scope="col">Descuento</th><th scope="col">Condiciones</th><th scope="col">Usos</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr></thead>
          <tbody>{coupons.data?.map((coupon) => (
            <tr key={coupon.id}>
              <td><strong>{coupon.code}</strong>{coupon.description ? <><br /><small>{coupon.description}</small></> : null}</td>
              <td>{coupon.kind === "PERCENT" ? `${coupon.value} %${coupon.maxDiscount ? ` (tope ${formatMoney(coupon.maxDiscount)})` : ""}` : formatMoney(coupon.value)}</td>
              <td><small>Mín. {formatMoney(coupon.minSubtotal)} · {coupon.maxUsesPerCustomer} por cliente{coupon.endsAt ? ` · vence ${formatDateTime(coupon.endsAt)}` : ""}</small></td>
              <td>{coupon.usesCount}{coupon.maxUses ? ` / ${coupon.maxUses}` : ""}<br /><small>{formatMoney(coupon.discountGranted)} otorgados</small></td>
              <td><span className={`status-pill ${coupon.state === "ACTIVE" ? "status-paid" : coupon.state === "SCHEDULED" ? "status-pending" : "status-neutral"}`}>{COUPON_STATE_LABELS[coupon.state]}</span></td>
              <td className="actions">
                <button type="button" className="button small secondary" onClick={() => toggle.mutate(coupon)}>{coupon.active ? "Desactivar" : "Activar"}</button>
                <button type="button" className="button small secondary" onClick={() => setSelected(coupon)}>Ver usos</button>
              </td>
            </tr>
          ))}</tbody>
        </table></div>
        {selected ? <Redemptions coupon={selected} onClose={() => setSelected(null)} /> : null}
      </div>
      <LoyaltySettingsPanel companyId={companyId} />
    </section>
  );
}

function Redemptions({ coupon, onClose }: { coupon: Coupon; onClose: () => void }) {
  const list = useQuery({ queryKey: ["coupon-redemptions", coupon.id], queryFn: () => couponsApi.redemptions(coupon.id) });
  return (
    <div className="panel">
      <div className="review-meta"><h3>Usos de {coupon.code}</h3><button type="button" className="button small secondary" onClick={onClose}>Cerrar</button></div>
      {list.data && list.data.length === 0 ? <p className="muted">Sin usos todavía.</p> : null}
      <ul className="review-list">{list.data?.map((item) => <li key={item.id}>{item.orderNumber} · {item.customerName} · −{formatMoney(item.amount)} · {item.status === "APPLIED" ? "aplicado" : "devuelto por cancelación"} · {formatDateTime(item.createdAt)}</li>)}</ul>
    </div>
  );
}

function LoyaltySettingsPanel({ companyId }: { companyId: string }) {
  const client = useQueryClient();
  const settings = useQuery({ queryKey: ["loyalty-settings", companyId], queryFn: () => couponsApi.settings(companyId) });
  const [earn, setEarn] = useState("");
  const [value, setValue] = useState("");
  const save = useMutation({
    mutationFn: () => couponsApi.saveSettings({ companyId, earnPerAmount: Number(earn || settings.data?.earnPerAmount), pointValue: Number(value || settings.data?.pointValue) }),
    onSuccess: async () => { toast("Configuración de puntos guardada."); setEarn(""); setValue(""); await client.invalidateQueries({ queryKey: ["loyalty-settings", companyId] }); },
  });
  if (!settings.data) return null;
  return (
    <form className="panel" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
      <h2>Puntos de fidelización (plan MAX)</h2>
      <p className="muted">Hoy: 1 punto por cada {settings.data.earnPerAmount} BOB pagados en pedidos entregados; cada punto vale {settings.data.pointValue} BOB al canjear.</p>
      <div className="form-grid">
        <label>BOB por punto ganado<input type="number" min={1} step="0.01" placeholder={String(settings.data.earnPerAmount)} value={earn} onChange={(event) => setEarn(event.target.value)} /></label>
        <label>Valor de un punto (BOB)<input type="number" min={0.01} max={10} step="0.01" placeholder={String(settings.data.pointValue)} value={value} onChange={(event) => setValue(event.target.value)} /></label>
      </div>
      {save.error ? <Notice kind={save.error instanceof ApiClientError && save.error.status === 402 ? "warning" : "error"}>{errorText(save.error)}</Notice> : null}
      <div className="actions"><button className="button primary" disabled={save.isPending || (!earn && !value)}>Guardar</button></div>
    </form>
  );
}
