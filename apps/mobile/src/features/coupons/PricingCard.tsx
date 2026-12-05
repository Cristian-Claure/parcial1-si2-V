import { useState } from "react";
import { Text, View } from "react-native";
import { formatMoney } from "@velora/contracts";
import { makeStyles, useCommonStyles } from "@/shared/theme";
import { Button, Field, Notice } from "@/shared/ui";
import type { useCheckoutPricing } from "./useCheckoutPricing";

/** Desglose del checkout desde la cotización: cupón, puntos y total a pagar. Sin red: solo subtotal. */
export function PricingCard({ pricing, online, subtotal, currency, footer }: {
  pricing: ReturnType<typeof useCheckoutPricing>;
  online: boolean;
  subtotal: number;
  currency: string;
  footer?: string;
}) {
  const styles = useStyles(); const commonStyles = useCommonStyles();
  const [draft, setDraft] = useState("");
  const [pointsDraft, setPointsDraft] = useState("");
  const data = pricing.quote.data;
  if (!online || !data) {
    return (
      <View style={commonStyles.card}>
        <View style={commonStyles.rowBetween}><Text style={commonStyles.subheading}>Subtotal</Text><Text style={styles.total}>{formatMoney(subtotal, currency)}</Text></View>
        {!online ? <Text style={commonStyles.muted}>Sin conexión no se aplican cupones ni puntos; el total final se calcula al sincronizar.</Text> : null}
        {footer ? <Text style={commonStyles.muted}>{footer}</Text> : null}
      </View>
    );
  }
  return (
    <View style={[commonStyles.card, { gap: 10 }]}>
      {data.couponsEnabled ? (
        <View style={{ gap: 6 }}>
          <Field label="Cupón" value={draft} onChangeText={(value) => setDraft(value.toUpperCase())} autoCapitalize="characters" maxLength={32} />
          <Button title={pricing.couponCode ? "Cambiar cupón" : "Aplicar cupón"} variant="secondary" disabled={!draft.trim()} onPress={() => pricing.setCouponCode(draft.trim() || null)} />
          {pricing.couponCode ? <Button title="Quitar cupón" variant="secondary" onPress={() => { setDraft(""); pricing.setCouponCode(null); }} /> : null}
        </View>
      ) : null}
      {data.couponMessage ? <Notice kind={data.appliedRule === "COUPON" ? "success" : "warning"}>{data.couponMessage}</Notice> : null}
      {data.pointsEnabled && data.pointsAvailable !== null ? (
        <View style={{ gap: 6 }}>
          <Field label={`Canjear puntos (tienes ${data.pointsAvailable}; máx. ${data.pointsMaxRedeemable})`} value={pointsDraft} onChangeText={(value) => setPointsDraft(value.replace(/\D/g, ""))} keyboardType="number-pad" />
          <Button title="Canjear puntos" variant="secondary" disabled={data.pointsMaxRedeemable === 0} onPress={() => pricing.setPoints(Math.min(Number(pointsDraft) || 0, data.pointsMaxRedeemable))} />
        </View>
      ) : null}
      {data.pointsMessage ? <Notice kind="warning">{data.pointsMessage}</Notice> : null}
      <View style={commonStyles.divider} />
      <Line label="Subtotal" value={formatMoney(data.subtotal, data.currency)} />
      {data.automaticDiscount > 0 ? <Line label="Descuento automático" value={`−${formatMoney(data.automaticDiscount, data.currency)}`} /> : null}
      {data.couponDiscount > 0 ? <Line label={`Cupón ${data.couponCode}`} value={`−${formatMoney(data.couponDiscount, data.currency)}`} /> : null}
      {data.pointsDiscount > 0 ? <Line label={`${data.pointsRedeemed} puntos`} value={`−${formatMoney(data.pointsDiscount, data.currency)}`} /> : null}
      <View style={commonStyles.rowBetween} accessible accessibilityLabel={`Total a pagar ${formatMoney(data.total, data.currency)}`}>
        <Text style={commonStyles.subheading}>Total a pagar</Text>
        <Text style={styles.total}>{formatMoney(data.total, data.currency)}</Text>
      </View>
      {footer ? <Text style={commonStyles.muted}>{footer}</Text> : null}
    </View>
  );

  function Line({ label, value }: { label: string; value: string }) {
    return <View style={commonStyles.rowBetween}><Text style={commonStyles.body}>{label}</Text><Text style={commonStyles.body}>{value}</Text></View>;
  }
}

const useStyles = makeStyles(({ colors }) => ({
  total: { fontFamily: "Inter_800ExtraBold", fontSize: 18, color: colors.ink },
}));
