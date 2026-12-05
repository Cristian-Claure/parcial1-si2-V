import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DELIVERY_STATUS_LABELS, formatDateTime, type DeliveryEvent, type DeliveryTracking } from "@velora/contracts";
import { ApiClientError } from "../../core/api/apiClient";
import { deliveryApi } from "../../core/api/deliveryApi";
import { useAuthStore } from "../../core/auth/authStore";
import { useOperationalCompanyId } from "../../core/company/useOperationalCompany";
import { Notice } from "../../shared/feedback/Notice";
import { toast } from "../../shared/feedback/toastStore";

const errorText = (error: unknown) => (error instanceof ApiClientError ? error.message : "No fue posible completar la operación.");

/** Línea de tiempo accesible (lista ordenada con hora y autor). */
export function Timeline({ events }: { events: DeliveryEvent[] }) {
  if (!events.length) return <p className="muted">Aún sin movimientos de entrega.</p>;
  return (
    <ol className="delivery-timeline">
      {events.map((event) => (
        <li key={event.id} className={`timeline-${event.type.toLowerCase()}`}>
          <strong>{DELIVERY_STATUS_LABELS[event.type]}</strong>
          <time dateTime={event.occurredAt}>{formatDateTime(event.occurredAt)}</time>
          <small>{event.type === "ASSIGNED" ? `Repartidor: ${event.courierName}` : `Por ${event.actorName}`}{event.note ? ` · ${event.note}` : ""}</small>
        </li>
      ))}
    </ol>
  );
}

/** "Mis pedidos": seguimiento y código de entrega (solo del dueño, mientras la entrega está en curso). */
export function CustomerDeliveryTracking({ orderId }: { orderId: string }) {
  const tracking = useQuery({ queryKey: ["delivery", orderId], queryFn: () => deliveryApi.customerTracking(orderId), refetchInterval: 30_000 });
  if (!tracking.data) return null;
  const data: DeliveryTracking = tracking.data;
  return (
    <div className="delivery-area">
      <h3>Entrega a domicilio</h3>
      {data.status ? <p><span className={`status-pill delivery-${data.status.toLowerCase()}`}>{DELIVERY_STATUS_LABELS[data.status]}</span>{data.courierName ? <> · {data.courierName}</> : null}</p> : <p className="muted">La tienda asignará un repartidor.</p>}
      {data.deliveryCode ? (
        <div className="delivery-code" role="group" aria-label="Código de entrega">
          <span>Código de entrega</span>
          <strong aria-label={`Código ${data.deliveryCode.split("").join(" ")}`}>{data.deliveryCode}</strong>
          <small>Dáselo al repartidor solo cuando recibas el pedido.</small>
        </div>
      ) : null}
      {data.codeLocked ? <Notice kind="warning">El código se bloqueó por intentos fallidos. La tienda reasignará la entrega.</Notice> : null}
      <Timeline events={data.events} />
    </div>
  );
}

/** Gestión de pedidos: asignar o reasignar repartidor y ver la línea de tiempo. */
export function DeliveryPanel({ orderId }: { orderId: string }) {
  const user = useAuthStore((state) => state.user)!;
  const role = user.role as "ADMIN" | "STORE_MANAGER";
  const companyId = useOperationalCompanyId();
  const client = useQueryClient();
  const [courierId, setCourierId] = useState("");
  const tracking = useQuery({ queryKey: ["delivery", role, orderId], queryFn: () => deliveryApi.tracking(role, orderId) });
  const couriers = useQuery({ queryKey: ["couriers", role, companyId], queryFn: () => deliveryApi.couriers(role, companyId!), enabled: Boolean(companyId) && Boolean(tracking.data?.assignable) });
  const assign = useMutation({
    mutationFn: () => deliveryApi.assign(role, orderId, { courierId }),
    onSuccess: async () => { toast("Repartidor asignado."); setCourierId(""); await client.invalidateQueries({ queryKey: ["delivery", role, orderId] }); },
    onError: (error) => toast(errorText(error)),
  });
  if (!tracking.data) return null;
  const data = tracking.data;
  const active = data.status === "ASSIGNED" || data.status === "PICKED_UP" || data.status === "ON_THE_WAY";
  const options = (couriers.data ?? []).filter((courier) => courier.status === "ACTIVE");
  return (
    <div className="delivery-area">
      <h3>Entrega</h3>
      {data.status ? <p><span className={`status-pill delivery-${data.status.toLowerCase()}`}>{DELIVERY_STATUS_LABELS[data.status]}</span>{data.courierName ? <> · {data.courierName}</> : null}{data.codeLocked ? " · código bloqueado" : ""}</p> : null}
      {data.assignable ? (
        <form className="inline-form" onSubmit={(event) => { event.preventDefault(); if (courierId) assign.mutate(); }}>
          <label>{active ? "Reasignar a" : "Asignar repartidor"}
            <select value={courierId} onChange={(event) => setCourierId(event.target.value)} required>
              <option value="">Elegir…</option>
              {options.map((courier) => <option key={courier.id} value={courier.id}>{courier.firstName} {courier.lastName} · {courier.storeName} ({courier.activeDeliveries} activas)</option>)}
            </select>
          </label>
          <button className="button small primary" disabled={!courierId || assign.isPending}>{active ? "Reasignar" : "Asignar"}</button>
        </form>
      ) : null}
      {couriers.error ? <Notice kind="warning">{errorText(couriers.error)}</Notice> : null}
      {data.assignable && couriers.data && options.length === 0 ? <Notice>No hay repartidores activos. Regístralos en “Repartidores”.</Notice> : null}
      <Timeline events={data.events} />
    </div>
  );
}
