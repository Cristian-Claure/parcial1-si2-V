import { useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { COURIER_NEXT_STATUS, DELIVERY_STATUS_LABELS, formatMoney, type CourierDelivery, type CourierStatusRequest } from "@velora/contracts";
import { deliveryApi } from "@/core/api/deliveryApi";
import { useAuthStore } from "@/core/auth/authStore";
import { useNetworkStore } from "@/core/network/networkStore";
import { cachedFetch } from "@/core/offline/cachedFetch";
import { Timeline } from "@/features/delivery/DeliveryTimeline";
import { makeStyles, useCommonStyles } from "@/shared/theme";
import { Button, ErrorState, Field, Loading, Notice, Screen } from "@/shared/ui";

/** Detalle de una entrega: dirección, teléfono, cobro, estados y confirmación con el código del cliente. */
export default function CourierDeliveryScreen() {
  const styles = useStyles(); const commonStyles = useCommonStyles();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  const user = useAuthStore((state) => state.user)!;
  const online = useNetworkStore((state) => state.isConnected);
  const client = useQueryClient();
  const [code, setCode] = useState("");
  const [reason, setReason] = useState("");
  const [failing, setFailing] = useState(false);
  const delivery = useQuery({ queryKey: ["courier-delivery", id], enabled: Boolean(id), queryFn: () => cachedFetch<CourierDelivery>("courier-delivery", `${user.id}:${id}`, () => deliveryApi.delivery(id)) });
  const refresh = async (value: CourierDelivery) => {
    client.setQueryData(["courier-delivery", id], value);
    await client.invalidateQueries({ queryKey: ["courier-deliveries", user.id] });
  };
  const status = useMutation({ mutationFn: (body: CourierStatusRequest) => deliveryApi.setStatus(id, body), onSuccess: async (value) => { setFailing(false); await refresh(value); } });
  const deliver = useMutation({ mutationFn: () => deliveryApi.deliver(id, code), onSuccess: refresh });

  if (delivery.isLoading) return <Screen><Loading label="Cargando entrega…" /></Screen>;
  if (!delivery.data) return <Screen><ErrorState message="Entrega no disponible." onRetry={() => void delivery.refetch()} /></Screen>;
  const data = delivery.data;
  const next = COURIER_NEXT_STATUS[data.status] ?? [];
  const cod = data.paymentMethod === "COD" && data.paymentStatus !== "PAID";
  const canDeliver = data.active && (data.status === "PICKED_UP" || data.status === "ON_THE_WAY");
  const error = status.error ?? deliver.error;
  const address = [data.addressLine, data.zone, data.city].filter(Boolean).join(", ");

  return (
    <Screen>
      <Pressable accessibilityRole="button" accessibilityLabel="Volver" onPress={() => router.back()} style={styles.back} hitSlop={8}><Text style={styles.backText}>← Mis entregas</Text></Pressable>
      <Text style={commonStyles.eyebrow}>{DELIVERY_STATUS_LABELS[data.status].toUpperCase()}</Text>
      <Text style={commonStyles.heading} accessibilityRole="header">{data.orderNumber}</Text>
      <View style={[commonStyles.card, { gap: 4 }]}>
        <Text style={styles.label}>Entregar a</Text>
        <Text style={commonStyles.body}>{data.recipientName}</Text>
        <Text style={commonStyles.body}>{address}</Text>
        {data.addressReference ? <Text style={commonStyles.muted}>Referencia: {data.addressReference}</Text> : null}
        {data.recipientPhone ? <Button title={`Llamar al ${data.recipientPhone}`} variant="secondary" onPress={() => void Linking.openURL(`tel:${data.recipientPhone}`)} /> : null}
        {data.notes ? <Text style={commonStyles.muted}>Nota: {data.notes}</Text> : null}
        <Text style={styles.label}>Total · {data.itemCount} artículo(s) · {data.storeName}</Text>
        <Text style={styles.total}>{formatMoney(data.total, data.currency)}</Text>
      </View>
      {cod ? <Notice kind="warning">Contra entrega: cobra {formatMoney(data.total, data.currency)}. Al confirmar con el código se registra el cobro.</Notice> : null}
      {!online ? <Notice kind="warning">Sin conexión: solo lectura. Los cambios de estado necesitan red.</Notice> : null}
      {error ? <Notice kind="error">{error instanceof Error ? error.message : "No fue posible completar la operación."}</Notice> : null}
      {data.active ? (
        <View style={{ gap: 8 }}>
          {next.map((value) => <Button key={value} title={`Marcar “${DELIVERY_STATUS_LABELS[value]}”`} disabled={!online} busy={status.isPending} onPress={() => status.mutate({ status: value })} />)}
          {canDeliver ? (
            <View style={[commonStyles.card, { gap: 8 }]}>
              <Field label="Código de entrega (6 dígitos)" value={code} onChangeText={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))} keyboardType="number-pad" maxLength={6} />
              <Button title="Confirmar entrega" disabled={!online || code.length !== 6} busy={deliver.isPending} onPress={() => deliver.mutate()} />
            </View>
          ) : null}
          <Button title={failing ? "Cancelar" : "No se pudo entregar"} variant="danger" disabled={!online} onPress={() => setFailing((value) => !value)} />
          {failing ? (
            <View style={{ gap: 8 }}>
              <Field label="Motivo (lo verán la tienda y el cliente)" value={reason} onChangeText={setReason} maxLength={300} />
              <Button title="Registrar entrega fallida" variant="danger" disabled={!online || reason.trim().length < 3} busy={status.isPending} onPress={() => status.mutate({ status: "FAILED", reason: reason.trim() })} />
            </View>
          ) : null}
        </View>
      ) : <Notice kind={data.status === "DELIVERED" ? "success" : "info"}>Entrega cerrada: {DELIVERY_STATUS_LABELS[data.status]}.</Notice>}
      <Text style={commonStyles.subheading}>Línea de tiempo</Text>
      <Timeline events={data.events} />
    </Screen>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  back: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  backText: { fontFamily: "Inter_700Bold", fontSize: 15, color: colors.accentDeep },
  label: { fontFamily: "Inter_700Bold", fontSize: 12, color: colors.inkSoft },
  total: { fontFamily: "Inter_800ExtraBold", fontSize: 20, color: colors.ink },
}));
