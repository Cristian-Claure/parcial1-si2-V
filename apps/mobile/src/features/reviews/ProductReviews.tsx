import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  formatDateTime, ratingLabel, REVIEW_BODY_MAX, REVIEW_STATUS_LABELS, REVIEW_TITLE_MAX, type MyProductReviewResponse,
} from "@velora/contracts";
import { reviewsApi } from "@/core/api/reviewsApi";
import { useAuthStore } from "@/core/auth/authStore";
import { useNetworkStore } from "@/core/network/networkStore";
import { cachedFetch } from "@/core/offline/cachedFetch";
import { makeStyles, useCommonStyles } from "@/shared/theme";
import { Button, Field, Notice } from "@/shared/ui";

const PAGE_SIZE = 5;

export function Stars({ value, size = 16 }: { value: number | null; size?: number }) {
  const styles = useStyles();
  const rounded = Math.round(value ?? 0);
  return (
    <View style={styles.stars} accessible accessibilityRole="image" accessibilityLabel={ratingLabel(value)}>
      {[1, 2, 3, 4, 5].map((star) => <Text key={star} style={[styles.star, { fontSize: size }, star <= rounded && styles.starOn]} importantForAccessibility="no">★</Text>)}
    </View>
  );
}

/** Reseñas del detalle de producto: promedio, resumen IA, lista y formulario (solo con conexión). */
export function ProductReviews({ companyId, productId }: { companyId: string; productId: string }) {
  const styles = useStyles(); const commonStyles = useCommonStyles();
  const user = useAuthStore((state) => state.user);
  const online = useNetworkStore((state) => state.isConnected);
  const [pages, setPages] = useState(1);
  const reviews = useQuery({
    queryKey: ["reviews", companyId, productId, pages],
    queryFn: () => cachedFetch("reviews", `${companyId}:${productId}:${pages}`, () => reviewsApi.page(companyId, productId, 1, PAGE_SIZE * pages)),
  });
  const summary = useQuery({
    queryKey: ["review-summary", companyId, productId],
    queryFn: () => cachedFetch("review-summary", `${companyId}:${productId}`, () => reviewsApi.summary(companyId, productId)),
  });
  const stats = reviews.data?.stats ?? summary.data?.stats ?? null;
  const ai = summary.data?.aiAvailable ? summary.data.ai : null;

  return (
    <View style={styles.section}>
      <Text style={commonStyles.subheading} accessibilityRole="header">Reseñas</Text>
      {stats ? (
        <View style={styles.overview}>
          <Text style={styles.score}>{stats.average?.toLocaleString("es-BO", { maximumFractionDigits: 1 }) ?? "—"}</Text>
          <View style={{ gap: 2 }}>
            <Stars value={stats.average} size={18} />
            <Text style={commonStyles.muted}>{stats.count} {stats.count === 1 ? "reseña" : "reseñas"}</Text>
          </View>
        </View>
      ) : null}
      {ai ? (
        <View style={[commonStyles.card, styles.aiCard]} accessibilityLabel="Resumen de reseñas generado con IA">
          <Text style={commonStyles.eyebrow}>Resumen · generado con IA</Text>
          <Text style={commonStyles.body}>{ai.summary}</Text>
          {ai.pros.length ? <Text style={commonStyles.body}>Destacan: {ai.pros.join(" · ")}</Text> : null}
          {ai.cons.length ? <Text style={commonStyles.body}>A considerar: {ai.cons.join(" · ")}</Text> : null}
          <Text style={commonStyles.muted}>Basado en {summary.data?.summarizedCount} reseñas. Puede contener imprecisiones.</Text>
        </View>
      ) : null}
      {user?.role === "CUSTOMER" ? <MyReview productId={productId} companyId={companyId} online={online} /> : null}
      {reviews.data && reviews.data.items.length === 0 ? <Text style={commonStyles.muted}>Aún no hay reseñas publicadas.</Text> : null}
      {reviews.data?.items.map((review) => (
        <View key={review.id} style={styles.item}>
          <View style={styles.meta}><Stars value={review.rating} size={14} /><Text style={styles.author}>{review.authorName}</Text></View>
          <Text style={commonStyles.muted}>{formatDateTime(review.publishedAt)}</Text>
          {review.title ? <Text style={styles.title}>{review.title}</Text> : null}
          {review.body ? <Text style={commonStyles.body}>{review.body}</Text> : null}
        </View>
      ))}
      {reviews.data && reviews.data.total > reviews.data.items.length ? (
        <Button title="Ver más reseñas" variant="secondary" disabled={!online} onPress={() => setPages((value) => value + 1)} />
      ) : null}
    </View>
  );
}

function MyReview({ productId, companyId, online }: { productId: string; companyId: string; online: boolean }) {
  const commonStyles = useCommonStyles(); const styles = useStyles();
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const mine = useQuery({ queryKey: ["my-review", productId], queryFn: () => reviewsApi.mine(productId), enabled: online, retry: false });
  if (!online) return <Notice kind="info">Sin conexión: podrás calificar este producto cuando vuelvas a estar en línea.</Notice>;
  if (!mine.data) return null;
  const data: MyProductReviewResponse = mine.data;
  if (!data.review && !data.eligible) return <Notice>Podrás calificar este producto cuando recibas un pedido que lo incluya.</Notice>;
  if (data.review && !editing) {
    return (
      <View style={[commonStyles.card, { gap: 6 }]}>
        <View style={styles.meta}><Text style={styles.author}>Tu reseña</Text><Text style={styles.status}>{REVIEW_STATUS_LABELS[data.review.status]}</Text></View>
        <Stars value={data.review.rating} />
        {data.review.title ? <Text style={styles.title}>{data.review.title}</Text> : null}
        {data.review.body ? <Text style={commonStyles.body}>{data.review.body}</Text> : null}
        {data.review.status === "REJECTED" && data.review.rejectionReason ? <Notice kind="warning">Motivo del rechazo: {data.review.rejectionReason}</Notice> : null}
        {data.review.status === "PENDING" ? <Text style={commonStyles.muted}>La tienda revisará tu reseña antes de publicarla.</Text> : null}
        {data.eligible ? <Button title="Editar mi reseña" variant="secondary" onPress={() => setEditing(true)} /> : null}
      </View>
    );
  }
  return (
    <ReviewForm
      productId={productId}
      initial={data.review}
      onCancel={data.review ? () => setEditing(false) : null}
      onDone={async () => {
        setEditing(false);
        await client.invalidateQueries({ queryKey: ["my-review", productId] });
        await client.invalidateQueries({ queryKey: ["reviews", companyId, productId] });
      }}
    />
  );
}

function ReviewForm({ productId, initial, onDone, onCancel }: { productId: string; initial: MyProductReviewResponse["review"]; onDone: () => Promise<void>; onCancel: (() => void) | null }) {
  const commonStyles = useCommonStyles(); const styles = useStyles();
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const save = useMutation({ mutationFn: () => reviewsApi.upsert(productId, { rating, title, body }), onSuccess: onDone });
  return (
    <View style={[commonStyles.card, { gap: 10 }]}>
      <Text style={styles.title}>{initial ? "Editar mi reseña" : "Califica este producto"}</Text>
      <View style={styles.starRow} accessibilityRole="radiogroup" accessibilityLabel="Calificación">
        {[1, 2, 3, 4, 5].map((star) => (
          <Pressable key={star} onPress={() => setRating(star)} accessibilityRole="radio" accessibilityState={{ selected: rating === star }} accessibilityLabel={`${star} ${star === 1 ? "estrella" : "estrellas"}`} style={styles.starButton} hitSlop={4}>
            <Text style={[styles.star, { fontSize: 30 }, star <= rating && styles.starOn]}>★</Text>
          </Pressable>
        ))}
      </View>
      <Field label="Título (opcional)" value={title} onChangeText={setTitle} maxLength={REVIEW_TITLE_MAX} />
      <Field label={`Comentario (opcional, ${body.length}/${REVIEW_BODY_MAX})`} value={body} onChangeText={setBody} maxLength={REVIEW_BODY_MAX} multiline />
      {save.error ? <Notice kind="error">{save.error instanceof Error ? save.error.message : "No fue posible guardar la reseña."}</Notice> : null}
      <Text style={commonStyles.muted}>Se publicará después de que la tienda la revise.</Text>
      <Button title="Enviar reseña" busy={save.isPending} disabled={rating < 1} onPress={() => save.mutate()} />
      {onCancel ? <Button title="Cancelar" variant="secondary" onPress={onCancel} /> : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  section: { gap: 10, marginTop: 8 },
  overview: { flexDirection: "row", alignItems: "center", gap: 12 },
  score: { fontFamily: "Inter_800ExtraBold", fontSize: 34, color: colors.ink },
  stars: { flexDirection: "row", gap: 1 },
  star: { color: colors.borderStrong },
  starOn: { color: colors.accentDeep },
  starRow: { flexDirection: "row", gap: 4 },
  starButton: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  aiCard: { gap: 6, borderLeftWidth: 4, borderLeftColor: colors.accent },
  item: { gap: 3, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.hairline },
  meta: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  author: { fontFamily: "Inter_700Bold", fontSize: 14, color: colors.ink },
  title: { fontFamily: "Inter_700Bold", fontSize: 15, color: colors.ink },
  status: { fontFamily: "Inter_700Bold", fontSize: 12, color: colors.accentDeep },
}));
