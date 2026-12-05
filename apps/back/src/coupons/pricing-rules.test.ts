import { describe, expect, it } from "vitest";
import { roundMoney } from "@velora/contracts";
import { calculatePricing, couponAmount, discountReason, type PricingInput } from "./pricing-rules.js";

const base: PricingInput = {
  currency: "BOB", subtotal: 200, automatic: { amount: 0, reason: null }, coupon: null, couponError: null, couponRequested: null,
  pointsEnabled: true, couponsEnabled: true, pointsBalance: 0, pointsRequested: 0, pointValue: 0.1,
};
const pct = (value: number, maxDiscount: number | null = null) => ({ id: "c1", code: "PCT", kind: "PERCENT" as const, value, maxDiscount });

describe("reglas de precio (punto único de cálculo)", () => {
  it("redondeo: 2 decimales, mitad hacia arriba", () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(2.675)).toBe(2.68);
    expect(couponAmount(pct(15), 33.3)).toBe(5);
  });
  it("no combina: gana el mayor entre automático MAX y cupón; empate → automático", () => {
    expect(calculatePricing({ ...base, automatic: { amount: 10, reason: "Fidelidad 5%" }, coupon: pct(10), couponRequested: "PCT" })).toMatchObject({ appliedRule: "COUPON", couponDiscount: 20, automaticDiscount: 0, total: 180 });
    const auto = calculatePricing({ ...base, automatic: { amount: 30, reason: "Fidelidad 15%" }, coupon: pct(10), couponRequested: "PCT" });
    expect(auto).toMatchObject({ appliedRule: "AUTOMATIC", couponDiscount: 0, couponCode: null, automaticDiscount: 30, total: 170 });
    expect(auto.couponMessage).toContain("se aplica el mayor");
    expect(calculatePricing({ ...base, automatic: { amount: 20, reason: "x" }, coupon: pct(10), couponRequested: "PCT" }).appliedRule).toBe("AUTOMATIC");
  });
  it("tope del cupón porcentual y monto fijo que no deja el total bajo el mínimo", () => {
    expect(calculatePricing({ ...base, coupon: pct(50, 25), couponRequested: "PCT" }).couponDiscount).toBe(25);
    const fixed = calculatePricing({ ...base, subtotal: 20, coupon: { id: "f", code: "F", kind: "FIXED", value: 50, maxDiscount: null }, couponRequested: "F" });
    expect(fixed).toMatchObject({ couponDiscount: 19, total: 1 });
  });
  it("puntos: se suman al ganador con tope del 30 % del subtotal y del saldo", () => {
    const result = calculatePricing({ ...base, coupon: pct(10), couponRequested: "PCT", pointsBalance: 5000, pointsRequested: 5000 });
    expect(result).toMatchObject({ couponDiscount: 20, pointsMaxRedeemable: 600, pointsRedeemed: 600, pointsDiscount: 60, discountAmount: 80, total: 120 });
    expect(calculatePricing({ ...base, pointsBalance: 50, pointsRequested: 80 })).toMatchObject({ pointsRedeemed: 50, pointsMessage: "Solo tienes 50 puntos." });
    expect(calculatePricing({ ...base, pointsEnabled: false, pointsBalance: 50, pointsRequested: 10 })).toMatchObject({ pointsRedeemed: 0, pointsAvailable: null });
  });
  it("cupón inválido: aviso en la cotización y bandera de error para la creación", () => {
    const result = calculatePricing({ ...base, couponError: "El cupón venció.", couponRequested: "OLD" });
    expect(result).toMatchObject({ couponInvalid: true, couponMessage: "El cupón venció.", total: 200 });
    expect(discountReason(calculatePricing({ ...base, coupon: pct(10), couponRequested: "PCT", pointsBalance: 100, pointsRequested: 100 }))).toBe("Cupón PCT + 100 puntos canjeados");
  });
});
