import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { formatDateTime } from "@velora/contracts";
import { deliveryApi } from "../../core/api/deliveryApi";
import { useAuthStore } from "../../core/auth/authStore";

const SEEN_KEY = "velora.delivery-notifications.seen";

function readSeen(userId: string): number {
  try { return Number(localStorage.getItem(`${SEEN_KEY}.${userId}`) ?? 0) || 0; } catch { return 0; }
}
function writeSeen(userId: string, value: number): void {
  try { localStorage.setItem(`${SEEN_KEY}.${userId}`, String(value)); } catch { /* sin almacenamiento: el contador se reinicia */ }
}

/**
 * Notificaciones dentro de la app (decisión 5): derivadas de los eventos de entrega, sin tabla propia.
 * "Visto" es una preferencia del navegador (localStorage); push solo si Firebase está configurado.
 */
export function DeliveryNotifications() {
  const user = useAuthStore((state) => state.user);
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(() => (user ? readSeen(user.id) : 0));
  const notifications = useQuery({ queryKey: ["customer-notifications", user?.id], queryFn: deliveryApi.notifications, enabled: user?.role === "CUSTOMER", refetchInterval: 60_000 });
  if (!user || user.role !== "CUSTOMER") return null;
  const items = notifications.data ?? [];
  const unread = items.filter((item) => new Date(item.occurredAt).getTime() > seen).length;
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && items[0]) { const latest = new Date(items[0].occurredAt).getTime(); writeSeen(user.id, latest); setSeen(latest); }
  };
  return (
    <div className="notifications">
      <button type="button" className="nav-button" aria-expanded={open} aria-controls="delivery-notifications" onClick={toggle}>
        Novedades{unread ? <span className="badge" aria-label={`${unread} sin leer`}>{unread}</span> : null}
      </button>
      {open ? (
        <div id="delivery-notifications" className="notifications-panel" role="region" aria-label="Novedades de tus envíos">
          {items.length === 0 ? <p className="muted">Sin novedades de tus envíos.</p> : (
            <ul>{items.slice(0, 8).map((item) => <li key={item.id}><strong>{item.title}</strong><span>{item.body}</span><time dateTime={item.occurredAt}>{formatDateTime(item.occurredAt)}</time></li>)}</ul>
          )}
          <Link to="/mis-pedidos" onClick={() => setOpen(false)}>Ver mis pedidos</Link>
        </div>
      ) : null}
    </div>
  );
}
