import { Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { DELIVERY_STATUS_LABELS, formatDateTime, type DeliveryEvent, type DeliveryTracking } from "@velora/contracts";
import { deliveryApi } from "@/core/api/deliveryApi";
import { cachedFetch } from "@/core/offline/cachedFetch";
import { makeStyles, useCommonStyles } from "@/shared/theme";
import { Notice } from "@/shared/ui";

export function Timeline({ events }: { events: DeliveryEvent[] }) {
  const styles = useStyles(); const commonStyles = useCommonStyles();
  if (!events.length) return <Text style={commonStyles.muted}>Aún sin movimientos de entrega.</Text>;
  return (
    <View style={styles.timeline} accessibilityRole="list">
      {events.map((event) => (
        <View key={event.id} style={styles.event} accessible accessibilityLabel={`${DELIVERY_STATUS_LABELS[event.type]}, ${formatDateTime(event.occurredAt)}`}>
          <View style={[styles.dot, event.type === "FAILED" && styles.dotFailed, event.type === "DELIVERED" && styles.dotDone]} />
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={styles.title}>{DELIVERY_STATUS_LABELS[event.type]}</Text>
            <Text style={commonStyles.muted}>{formatDateTime(event.occurredAt)} · {event.type === "ASSIGNED" ? event.courierName : event.actorName}{event.note ? ` · ${event.note}` : ""}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

/** "Mis pedidos" (cliente): estado, código de entrega y línea de tiempo; en caché sin conexión. */
export function CustomerDeliveryTracking({ orderId }: { orderId: string }) {
  const styles = useStyles(); const commonStyles = useCommonStyles();
  const tracking = useQuery({ queryKey: ["delivery", orderId], queryFn: () => cachedFetch<DeliveryTracking>("delivery", orderId, () => deliveryApi.customerTracking(orderId)), refetchInterval: 30_000 });
  if (!tracking.data) return null;
  const data = tracking.data;
  return (
    <View style={{ gap: 8 }}>
      <View style={commonStyles.divider} />
      <Text style={styles.title}>Entrega a domicilio{data.status ? ` · ${DELIVERY_STATUS_LABELS[data.status]}` : ""}</Text>
      {!data.status ? <Text style={commonStyles.muted}>La tienda asignará un repartidor.</Text> : null}
      {data.deliveryCode ? (
        <View style={styles.code} accessible accessibilityLabel={`Código de entrega ${data.deliveryCode.split("").join(" ")}. Dáselo al repartidor al recibir el pedido.`}>
          <Text style={styles.codeLabel}>Código de entrega</Text>
          <Text style={styles.codeValue}>{data.deliveryCode}</Text>
          <Text style={styles.codeLabel}>Dáselo al repartidor solo al recibir el pedido.</Text>
        </View>
      ) : null}
      {data.codeLocked ? <Notice kind="warning">El código se bloqueó por intentos fallidos. La tienda reasignará la entrega.</Notice> : null}
      <Timeline events={data.events} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  timeline: { gap: 10, paddingLeft: 4 },
  event: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  dot: { width: 12, height: 12, borderRadius: 6, marginTop: 4, backgroundColor: colors.accent },
  dotFailed: { backgroundColor: colors.error },
  dotDone: { backgroundColor: colors.success },
  title: { fontFamily: "Inter_700Bold", fontSize: 15, color: colors.ink },
  code: { gap: 2, padding: 12, borderRadius: 14, backgroundColor: colors.accentSoft, alignSelf: "flex-start" },
  codeLabel: { fontFamily: "Inter_700Bold", fontSize: 12, color: colors.accentDeep },
  codeValue: { fontFamily: "Inter_800ExtraBold", fontSize: 30, letterSpacing: 6, color: colors.ink },
}));
