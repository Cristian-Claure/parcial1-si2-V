import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { DELIVERY_STATUS_LABELS, formatMoney, type CourierDelivery } from "@velora/contracts";
import { deliveryApi } from "@/core/api/deliveryApi";
import { useAuthStore } from "@/core/auth/authStore";
import { useNetworkStore } from "@/core/network/networkStore";
import { cachedFetch } from "@/core/offline/cachedFetch";
import { useCourierCompany } from "@/features/delivery/useCourierCompany";
import { makeStyles, useCommonStyles } from "@/shared/theme";
import { Button, CompanyBrand, EmptyState, ErrorState, Loading, Notice, Screen } from "@/shared/ui";

/** Lista de entregas del repartidor. Sin conexión: solo lectura (última copia). */
export default function CourierDeliveriesScreen() {
  const styles = useStyles(); const commonStyles = useCommonStyles();
  const user = useAuthStore((state) => state.user)!;
  const logout = useAuthStore((state) => state.logout);
  const online = useNetworkStore((state) => state.isConnected);
  const company = useCourierCompany();
  const deliveries = useQuery({
    queryKey: ["courier-deliveries", user.id],
    queryFn: () => cachedFetch<CourierDelivery[]>("courier-deliveries", user.id, deliveryApi.myDeliveries),
    refetchInterval: online ? 60_000 : false,
  });
  const active = (deliveries.data ?? []).filter((entry) => entry.active);
  const closed = (deliveries.data ?? []).filter((entry) => !entry.active);
  return (
    <Screen header={company ? <CompanyBrand company={company} subtitle="Repartidor" /> : null} refreshing={deliveries.isFetching} onRefresh={() => void deliveries.refetch()}>
      <Text style={commonStyles.eyebrow}>REPARTIDOR</Text>
      <Text style={commonStyles.heading} accessibilityRole="header">Mis entregas</Text>
      {!online ? <Notice kind="warning">Sin conexión: ves la última copia y no puedes cambiar estados.</Notice> : null}
      {deliveries.isLoading ? <Loading label="Cargando entregas…" /> : null}
      {deliveries.error && !deliveries.data ? <ErrorState message="No fue posible cargar tus entregas." onRetry={() => void deliveries.refetch()} /> : null}
      {deliveries.data && active.length === 0 ? <EmptyState title="Sin entregas asignadas">La tienda te asignará pedidos con entrega a domicilio.</EmptyState> : null}
      {active.map((entry) => <DeliveryRow key={entry.assignmentId} delivery={entry} />)}
      {closed.length ? <Text style={commonStyles.subheading}>Últimos 7 días</Text> : null}
      {closed.map((entry) => <DeliveryRow key={entry.assignmentId} delivery={entry} />)}
      <Button title="Cerrar sesión" variant="secondary" onPress={() => void logout().then(() => router.replace("/login" as never))} />
    </Screen>
  );

  function DeliveryRow({ delivery }: { delivery: CourierDelivery }) {
    return (
      <Pressable
        onPress={() => router.push({ pathname: "/delivery/[id]", params: { id: delivery.assignmentId } } as never)}
        accessibilityRole="button"
        accessibilityLabel={`Pedido ${delivery.orderNumber}, ${DELIVERY_STATUS_LABELS[delivery.status]}, ${delivery.addressLine ?? ""}`}
        style={[commonStyles.card, styles.row]}
      >
        <View style={commonStyles.rowBetween}>
          <Text style={styles.status}>{DELIVERY_STATUS_LABELS[delivery.status]}</Text>
          <Text style={styles.total}>{formatMoney(delivery.total, delivery.currency)}</Text>
        </View>
        <Text style={commonStyles.subheading}>{delivery.orderNumber}</Text>
        <Text style={commonStyles.body}>{delivery.recipientName} · {[delivery.addressLine, delivery.zone].filter(Boolean).join(", ")}</Text>
        {delivery.paymentMethod === "COD" && delivery.paymentStatus !== "PAID" ? <Text style={styles.cod}>Cobrar contra entrega</Text> : null}
      </Pressable>
    );
  }
}

const useStyles = makeStyles(({ colors }) => ({
  row: { gap: 4 },
  status: { fontFamily: "Inter_700Bold", fontSize: 13, color: colors.accentDeep },
  total: { fontFamily: "Inter_800ExtraBold", fontSize: 16, color: colors.ink },
  cod: { fontFamily: "Inter_700Bold", fontSize: 13, color: colors.ink },
}));
