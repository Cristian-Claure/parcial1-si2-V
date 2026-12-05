import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  formatDateTime, ratingLabel, REVIEW_BODY_MAX, REVIEW_STATUS_LABELS, REVIEW_TITLE_MAX, type MyProductReviewResponse, type ReviewStats,
} from "@velora/contracts";
import { ApiClientError } from "../../core/api/apiClient";
import { reviewsApi } from "../../core/api/reviewsApi";
import { useAuthStore } from "../../core/auth/authStore";
import { Notice } from "../../shared/feedback/Notice";
import { Pagination } from "../../shared/ui/Pagination/Pagination";

const PAGE_SIZE = 5;

/** Estrellas de solo lectura con texto accesible (la escala visual se oculta a lectores de pantalla). */
export function Stars({ value, size = "md" }: { value: number | null; size?: "sm" | "md" }) {
  const rounded = Math.round(value ?? 0);
  return (
    <span className={`stars stars-${size}`} role="img" aria-label={ratingLabel(value)}>
      {[1, 2, 3, 4, 5].map((star) => <span key={star} aria-hidden="true" className={star <= rounded ? "star on" : "star"}>★</span>)}
    </span>
  );
}

/** Sección de reseñas del detalle de producto: promedio, resumen IA, lista paginada y formulario. */
export function ProductReviews({ companyId, productId }: { companyId: string; productId: string }) {
  const user = useAuthStore((state) => state.user);
  const [page, setPage] = useState(1);
  const reviews = useQuery({ queryKey: ["reviews", companyId, productId, page], queryFn: () => reviewsApi.page(companyId, productId, page, PAGE_SIZE) });
  const summary = useQuery({ queryKey: ["review-summary", companyId, productId], queryFn: () => reviewsApi.summary(companyId, productId) });
  const stats = reviews.data?.stats ?? summary.data?.stats ?? null;

  return (
    <section className="product-reviews" aria-labelledby="reviews-heading">
      <div className="reviews-head">
        <h2 id="reviews-heading">Reseñas</h2>
        {stats ? <RatingOverview stats={stats} /> : null}
      </div>
      {summary.data?.aiAvailable && summary.data.ai ? (
        <aside className="panel review-ai" aria-label="Resumen de reseñas generado con IA">
          <span className="eyebrow">Resumen · generado con IA</span>
          <p>{summary.data.ai.summary}</p>
          {summary.data.ai.pros.length || summary.data.ai.cons.length ? (
            <div className="review-ai-lists">
              {summary.data.ai.pros.length ? <div><h3>Lo que destacan</h3><ul>{summary.data.ai.pros.map((item) => <li key={item}>{item}</li>)}</ul></div> : null}
              {summary.data.ai.cons.length ? <div><h3>A considerar</h3><ul>{summary.data.ai.cons.map((item) => <li key={item}>{item}</li>)}</ul></div> : null}
            </div>
          ) : null}
          <small>Basado en {summary.data.summarizedCount} reseñas publicadas. Puede contener imprecisiones.</small>
        </aside>
      ) : null}
      {user?.role === "CUSTOMER" ? <MyReview productId={productId} companyId={companyId} /> : null}
      {reviews.isLoading ? <p className="muted">Cargando reseñas…</p> : null}
      {reviews.error ? <Notice kind="error">No fue posible cargar las reseñas.</Notice> : null}
      {reviews.data && reviews.data.items.length === 0 ? <p className="muted">Aún no hay reseñas publicadas de este producto.</p> : null}
      <ul className="review-list">
        {reviews.data?.items.map((review) => (
          <li key={review.id} className="review-item">
            <div className="review-meta"><Stars value={review.rating} size="sm" /><strong>{review.authorName}</strong><time dateTime={review.publishedAt}>{formatDateTime(review.publishedAt)}</time></div>
            {review.title ? <h3>{review.title}</h3> : null}
            {review.body ? <p>{review.body}</p> : null}
          </li>
        ))}
      </ul>
      {reviews.data ? <Pagination page={page} pageCount={Math.ceil(reviews.data.total / PAGE_SIZE)} total={reviews.data.total} onPage={setPage} label="reseñas" /> : null}
    </section>
  );
}

function RatingOverview({ stats }: { stats: ReviewStats }) {
  return (
    <div className="rating-overview">
      <div className="rating-score"><strong>{stats.average?.toLocaleString("es-BO", { maximumFractionDigits: 1 }) ?? "—"}</strong><Stars value={stats.average} /><span>{stats.count} {stats.count === 1 ? "reseña" : "reseñas"}</span></div>
      <dl className="rating-bars">
        {[5, 4, 3, 2, 1].map((star) => {
          const n = stats.distribution[star - 1] ?? 0;
          const percent = stats.count ? Math.round((n / stats.count) * 100) : 0;
          return <div key={star}><dt>{star} ★</dt><dd><span className="bar" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span><span className="sr-only">{n} reseñas de {star} estrellas</span><span aria-hidden="true">{n}</span></dd></div>;
        })}
      </dl>
    </div>
  );
}

function MyReview({ productId, companyId }: { productId: string; companyId: string }) {
  const client = useQueryClient();
  const mine = useQuery({ queryKey: ["my-review", productId], queryFn: () => reviewsApi.mine(productId) });
  const [editing, setEditing] = useState(false);
  if (mine.isLoading || !mine.data) return null;
  const data: MyProductReviewResponse = mine.data;
  if (!data.review && !data.eligible) {
    return <Notice>Podrás calificar este producto cuando recibas un pedido que lo incluya.</Notice>;
  }
  if (data.review && !editing) {
    return (
      <div className="panel my-review">
        <div className="review-meta"><strong>Tu reseña</strong><span className={`status-pill status-${data.review.status.toLowerCase()}`}>{REVIEW_STATUS_LABELS[data.review.status]}</span></div>
        <Stars value={data.review.rating} size="sm" />
        {data.review.title ? <h3>{data.review.title}</h3> : null}
        {data.review.body ? <p>{data.review.body}</p> : null}
        {data.review.status === "REJECTED" && data.review.rejectionReason ? <Notice kind="warning">Motivo del rechazo: {data.review.rejectionReason}</Notice> : null}
        {data.review.status === "PENDING" ? <small>La tienda revisará tu reseña antes de publicarla.</small> : null}
        {data.eligible ? <button type="button" className="button secondary small" onClick={() => setEditing(true)}>Editar mi reseña</button> : null}
      </div>
    );
  }
  return <ReviewForm productId={productId} initial={data.review} onDone={async () => { setEditing(false); await client.invalidateQueries({ queryKey: ["my-review", productId] }); await client.invalidateQueries({ queryKey: ["reviews", companyId, productId] }); }} onCancel={data.review ? () => setEditing(false) : null} />;
}

function ReviewForm({ productId, initial, onDone, onCancel }: { productId: string; initial: MyProductReviewResponse["review"]; onDone: () => Promise<void>; onCancel: (() => void) | null }) {
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const save = useMutation({ mutationFn: () => reviewsApi.upsert(productId, { rating, title, body }), onSuccess: onDone });
  const submit = (event: FormEvent) => { event.preventDefault(); if (rating >= 1) save.mutate(); };
  const error = save.error instanceof ApiClientError ? save.error.message : save.error ? "No fue posible guardar la reseña." : null;
  return (
    <form className="panel review-form" onSubmit={submit}>
      <h3>{initial ? "Editar mi reseña" : "Califica este producto"}</h3>
      <fieldset className="star-input">
        <legend>Calificación (obligatoria)</legend>
        {[1, 2, 3, 4, 5].map((star) => (
          <label key={star} className={star <= rating ? "on" : ""}>
            <input type="radio" name="rating" value={star} checked={rating === star} onChange={() => setRating(star)} />
            <span aria-hidden="true">★</span><span className="sr-only">{star} {star === 1 ? "estrella" : "estrellas"}</span>
          </label>
        ))}
      </fieldset>
      <label>Título (opcional)<input value={title} maxLength={REVIEW_TITLE_MAX} onChange={(event) => setTitle(event.target.value)} /></label>
      <label>Comentario (opcional)<textarea value={body} maxLength={REVIEW_BODY_MAX} onChange={(event) => setBody(event.target.value)} /><small>{body.length}/{REVIEW_BODY_MAX}</small></label>
      {error ? <Notice kind="error">{error}</Notice> : null}
      <p className="muted">Tu reseña se publicará después de que la tienda la revise. Se mostrará tu nombre y la inicial de tu apellido.</p>
      <div className="actions">
        <button className="button primary" disabled={rating < 1 || save.isPending}>{save.isPending ? "Guardando…" : "Enviar reseña"}</button>
        {onCancel ? <button type="button" className="button secondary" onClick={onCancel}>Cancelar</button> : null}
      </div>
    </form>
  );
}
