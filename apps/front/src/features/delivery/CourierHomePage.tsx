import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { COURIER_NEXT_STATUS, DELIVERY_STATUS_LABELS, formatMoney, type CourierDelivery } from "@velora/contracts";
import { ApiClientError } from "../../core/api/apiClient";
import { deliveryApi } from "../../core/api/deliveryApi";
import { Notice } from "../../shared/feedback/Notice";
import { toast } from "../../shared/feedback/toastStore";
import { Timeline } from "./DeliveryTimeline";

const errorText = (error: unknown) => (error instanceof ApiClientError ? error.message : "No fue posible completar la operación.");

/** Web del repartidor (la app móvil es la herramienta principal): sus entregas, estados y confirmación con código. */
export function CourierHomePage() {
  const deliveries = useQuery({ queryKey: ["courier-deliveries"], queryFn: deliveryApi.myDeliveries, refetchInterval: 60_000 });
  const active = (deliveries.data ?? []).filter((entry) => entry.active);
  const closed = (deliveries.data ?? []).filter((entry) => !entry.active);
  return (
    <section className="page">
      <div className="page-heading"><span className="eyebrow">REPARTIDOR</span><h1>Mis entregas</h1><p>Marca cada paso y confirma la entrega con el código que te dicta el cliente.</p></div>
      {deliveries.error ? <Notice kind="error">{errorText(deliveries.error)}</Notice> : null}
      {deliveries.data && active.length === 0 ? <Notice>No tienes entregas asignadas por ahora.</Notice> : null}
      <div className="orders-list">{active.map((entry) => <CourierCard key={entry.assignmentId} delivery={entry} />)}</div>
      {closed.length ? <><h2>Últimos 7 días</h2><div className="orders-list">{closed.map((entry) => <CourierCard key={entry.assignmentId} delivery={entry} />)}</div></> : null}
    </section>
  );
}

function CourierCard({ delivery }: { delivery: CourierDelivery }) {
  const client = useQueryClient();
  const [code, setCode] = useState("");
  const [reason, setReason] = useState("");
  const [failing, setFailing] = useState(false);
  const refresh = () => client.invalidateQueries({ queryKey: ["courier-deliveries"] });
  const status = useMutation({ mutationFn: (body: Parameters<typeof deliveryApi.setStatus>[1]) => deliveryApi.setStatus(delivery.assignmentId, body), onSuccess: async () => { setFailing(false); await refresh(); }, onError: (error) => toast(errorText(error)) });
  const deliver = useMutation({ mutationFn: () => deliveryApi.deliver(delivery.assignmentId, code), onSuccess: async () => { toast("Entrega confirmada."); await refresh(); } });
  const next = COURIER_NEXT_STATUS[delivery.status] ?? [];
  const cod = delivery.paymentMethod === "COD" && delivery.paymentStatus !== "PAID";
  return (
    <article className="order-card">
      <div className="order-header">
        <div><span className={`status-pill delivery-${delivery.status.toLowerCase()}`}>{DELIVERY_STATUS_LABELS[delivery.status]}</span><h2>{delivery.orderNumber}</h2><p>{delivery.recipientName} · <a href={`tel:${delivery.recipientPhone ?? ""}`}>{delivery.recipientPhone}</a></p><small>{[delivery.addressLine, delivery.zone, delivery.city].filter(Boolean).join(", ")}{delivery.addressReference ? ` · Ref.: ${delivery.addressReference}` : ""}</small></div>
        <div className="order-amount"><strong>{formatMoney(delivery.total, delivery.currency)}</strong><small>{delivery.itemCount} artículo(s) · {delivery.storeName}</small></div>
      </div>
      {cod ? <Notice kind="warning">Contra entrega: cobra {formatMoney(delivery.total, delivery.currency)} al entregar. Al confirmar con el código se registra el cobro.</Notice> : null}
      {delivery.notes ? <p className="muted">Nota del cliente: {delivery.notes}</p> : null}
      {delivery.active ? (
        <div className="actions">
          {next.map((value) => <button key={value} type="button" className="button small primary" disabled={status.isPending} onClick={() => status.mutate({ status: value })}>Marcar “{DELIVERY_STATUS_LABELS[value]}”</button>)}
          <button type="button" className="button small danger-outline" onClick={() => setFailing((value) => !value)}>No se pudo entregar</button>
        </div>
      ) : null}
      {delivery.active && failing ? (
        <form className="inline-form" onSubmit={(event) => { event.preventDefault(); if (reason.trim().length >= 3) status.mutate({ status: "FAILED", reason: reason.trim() }); }}>
          <label>Motivo<input required minLength={3} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
          <button className="button small danger-outline" disabled={reason.trim().length < 3}>Registrar entrega fallida</button>
        </form>
      ) : null}
      {delivery.active && (delivery.status === "PICKED_UP" || delivery.status === "ON_THE_WAY") ? (
        <form className="inline-form" onSubmit={(event) => { event.preventDefault(); if (/^\d{6}$/.test(code)) deliver.mutate(); }}>
          <label>Código de entrega<input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} /></label>
          <button className="button small primary" disabled={code.length !== 6 || deliver.isPending}>Confirmar entrega</button>
        </form>
      ) : null}
      {deliver.error ? <Notice kind="error">{errorText(deliver.error)}</Notice> : null}
      <details><summary>Línea de tiempo</summary><Timeline events={delivery.events} /></details>
    </article>
  );
}
