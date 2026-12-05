import { Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { formatMoney, LOYALTY_ENTRY_LABELS, type LoyaltySummary } from "@velora/contracts";
import { couponsApi } from "@/core/api/couponsApi";
import { useAuthStore } from "@/core/auth/authStore";
import { useCompanyStore } from "@/core/company/companyStore";
import { cachedFetch } from "@/core/offline/cachedFetch";
import { makeStyles, useCommonStyles } from "@/shared/theme";

/** "Mis puntos" en la cuenta: saldo y últimos movimientos de la tienda activa (en caché sin red). */
export function LoyaltyCard() {
  const styles = useStyles(); const commonStyles = useCommonStyles();
  const user = useAuthStore((state) => state.user);
  const companyId = useCompanyStore((state) => state.selectedCompanyId);
  const loyalty = useQuery({
    queryKey: ["loyalty", user?.id, companyId],
    enabled: Boolean(user && companyId),
    queryFn: () => cachedFetch<LoyaltySummary>("loyalty", `${user!.id}:${companyId}`, () => couponsApi.loyalty(companyId!)),
  });
  const data = loyalty.data;
  if (!data?.enabled) return null;
  return (
    <View style={[commonStyles.card, { gap: 6 }]} accessible accessibilityLabel={`Mis puntos: ${data.balance}, equivalen a ${formatMoney(data.balanceValue)}`}>
      <Text style={commonStyles.eyebrow}>MIS PUNTOS</Text>
      <Text style={styles.balance}>{data.balance} puntos</Text>
      <Text style={commonStyles.muted}>Equivalen a {formatMoney(data.balanceValue)}. Ganas 1 punto por cada {data.earnPerAmount} BOB de pedidos entregados y los canjeas en el checkout (hasta 30 %).</Text>
      {data.entries.slice(0, 3).map((entry) => (
        <Text key={entry.id} style={commonStyles.body}>{entry.points > 0 ? `+${entry.points}` : entry.points} · {LOYALTY_ENTRY_LABELS[entry.kind]}{entry.orderNumber ? ` · ${entry.orderNumber}` : ""}</Text>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  balance: { fontFamily: "Inter_800ExtraBold", fontSize: 26, color: colors.ink },
}));
