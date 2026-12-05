import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDateTime, REVIEW_REJECTION_REASON_MAX, REVIEW_STATUS_LABELS, type AdminReview, type ReviewStatus } from "@velora/contracts";
import { ApiClientError } from "../../core/api/apiClient";
import { reviewsApi } from "../../core/api/reviewsApi";
import { useAuthStore } from "../../core/auth/authStore";
import { useOperationalCompanyId } from "../../core/company/useOperationalCompany";
import { Notice } from "../../shared/feedback/Notice";
import { toast } from "../../shared/feedback/toastStore";
import { Pagination } from "../../shared/ui/Pagination/Pagination";
import { Stars } from "./ProductReviews";

const FILTERS: (ReviewStatus | "")[] = ["PENDING", "PUBLISHED", "REJECTED", ""];

const errorText = (error: unknown) => (error instanceof ApiClientError ? error.message : "No fue posible completar la operación.");

/** Moderación de reseñas: el encargado ve las de su sucursal; el propietario, todas las de la empresa. */
export function ReviewsModerationPage() {
  const user = useAuthStore((state) => state.user)!;
  const role = user.role as "ADMIN" | "STORE_MANAGER";
  const companyId = useOperationalCompanyId();
  const client = useQueryClient();
  const [status, setStatus] = useState<ReviewStatus | "">("PENDING");
  const [page, setPage] = useState(1);
  const [rejecting, setRejecting] = useState<AdminReview | null>(null);
  const list = useQuery({ queryKey: ["moderation-reviews", role, companyId, status, page], queryFn: () => reviewsApi.moderation(role, companyId!, status, page), enabled: Boolean(companyId) });
  const refresh = () => client.invalidateQueries({ queryKey: ["moderation-reviews"] });
  const publish = useMutation({ mutationFn: (id: string) => reviewsApi.publish(role, id), onSuccess: async () => { toast("Reseña publicada."); await refresh(); }, onError: (error) => toast(errorText(error)) });
  const regenerate = useMutation({
    mutationFn: (productId: string) => reviewsApi.regenerate(role, productId),
    onSuccess: () => toast("Resumen con IA actualizado."),
    onError: (error) => toast(error instanceof ApiClientError && error.status === 402 ? `${error.message}` : errorText(error)),
  });

  if (!companyId) return <section className="page"><Notice kind="error">Seleccione una empresa.</Notice></section>;
  return (
    <section className="page">
      <div className="page-heading"><span className="eyebrow">RESEÑAS</span><h1>Moderación de reseñas</h1><p>{role === "STORE_MANAGER" ? "Reseñas de pedidos entregados por tu sucursal." : "Reseñas de todas las sucursales de la empresa."} Solo las publicadas se muestran en el catálogo.</p></div>
      <div className="toolbar" role="group" aria-label="Filtrar por estado">
        {FILTERS.map((value) => (
          <button key={value || "ALL"} type="button" aria-pressed={status === value} className={status === value ? "button primary small" : "button secondary small"} onClick={() => { setStatus(value); setPage(1); }}>
            {value ? REVIEW_STATUS_LABELS[value] : "Todas"}
          </button>
        ))}
      </div>
      {list.error ? <Notice kind="error">{errorText(list.error)}</Notice> : null}
      {list.isLoading ? <p className="muted">Cargando…</p> : null}
      {list.data && list.data.items.length === 0 ? <Notice>No hay reseñas en este estado.</Notice> : null}
      <ul className="moderation-list">
        {list.data?.items.map((review) => (
          <li key={review.id} className="panel">
            <div className="review-meta">
              <Stars value={review.rating} size="sm" />
              <strong>{review.productName}</strong>
              <span className={`status-pill status-${review.status.toLowerCase()}`}>{REVIEW_STATUS_LABELS[review.status]}</span>
            </div>
            <small>{review.customerName} · pedido {review.orderNumber} · {review.storeName} · {formatDateTime(review.updatedAt)}</small>
            {review.title ? <h3>{review.title}</h3> : null}
            {review.body ? <p>{review.body}</p> : <p className="muted">Sin comentario.</p>}
            {review.status === "REJECTED" && review.rejectionReason ? <Notice kind="warning">Motivo: {review.rejectionReason}</Notice> : null}
            <div className="actions">
              {review.status !== "PUBLISHED" ? <button type="button" className="button primary small" disabled={publish.isPending} onClick={() => publish.mutate(review.id)}>Publicar</button> : null}
              {review.status !== "REJECTED" ? <button type="button" className="button secondary small" onClick={() => setRejecting(review)}>Rechazar</button> : null}
              <button type="button" className="button secondary small" disabled={regenerate.isPending} onClick={() => regenerate.mutate(review.productId)}>Regenerar resumen IA</button>
            </div>
          </li>
        ))}
      </ul>
      {list.data ? <Pagination page={page} pageCount={Math.ceil(list.data.total / 20)} total={list.data.total} onPage={setPage} label="reseñas" /> : null}
      {rejecting ? <RejectDialog review={rejecting} role={role} onClose={async (done) => { setRejecting(null); if (done) { toast("Reseña rechazada."); await refresh(); } }} /> : null}
    </section>
  );
}

function RejectDialog({ review, role, onClose }: { review: AdminReview; role: "ADMIN" | "STORE_MANAGER"; onClose: (done: boolean) => void }) {
  const [reason, setReason] = useState("");
  const reject = useMutation({ mutationFn: () => reviewsApi.reject(role, review.id, reason.trim()), onSuccess: () => onClose(true) });
  return (
    <div className="modal-backdrop" role="presentation">
      <form className="modal-card" role="dialog" aria-modal="true" aria-labelledby="reject-title" onSubmit={(event) => { event.preventDefault(); if (reason.trim().length >= 3) reject.mutate(); }}>
        <h2 id="reject-title">Rechazar reseña de {review.productName}</h2>
        <label>Motivo (lo verá el cliente)<textarea autoFocus required minLength={3} maxLength={REVIEW_REJECTION_REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        {reject.error ? <Notice kind="error">{errorText(reject.error)}</Notice> : null}
        <div className="actions">
          <button className="button primary" disabled={reason.trim().length < 3 || reject.isPending}>Rechazar</button>
          <button type="button" className="button secondary" onClick={() => onClose(false)}>Cancelar</button>
        </div>
      </form>
    </div>
  );
}
