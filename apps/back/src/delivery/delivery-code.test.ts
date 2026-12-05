import { describe, expect, it } from "vitest";
import { codeMatches, deliveryCode, deliveryCodeKey, initialPassword } from "./delivery-code.js";
import { assertOperationalAccess } from "./delivery.service.js";

describe("código de entrega (HMAC, sin guardarlo)", () => {
  const key = deliveryCodeKey("secreto-de-prueba");
  it("es estable, de 6 dígitos y distinto por asignación y por secreto", () => {
    const code = deliveryCode(key, "a1");
    expect(code).toMatch(/^\d{6}$/);
    expect(deliveryCode(key, "a1")).toBe(code);
    const codes = new Set(["a1", "a2", "a3", "a4", "a5"].map((id) => deliveryCode(key, id)));
    expect(codes.size).toBeGreaterThan(1);
    const otherSecret = new Set(["a1", "a2", "a3"].map((id) => deliveryCode(deliveryCodeKey("otro"), id)));
    expect([...otherSecret].join()).not.toBe(["a1", "a2", "a3"].map((id) => deliveryCode(key, id)).join());
  });
  it("compara en tiempo constante y tolera longitudes distintas", () => {
    const code = deliveryCode(key, "a1");
    expect(codeMatches(key, "a1", code)).toBe(true);
    expect(codeMatches(key, "a1", "12")).toBe(false);
    expect(codeMatches(key, "a2", code)).toBe(deliveryCode(key, "a2") === code);
  });
  it("contraseña inicial segura", () => {
    for (let index = 0; index < 20; index += 1) expect(initialPassword()).toMatch(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[A-Za-z2-9]{12}$/);
  });
});

describe("alcance operativo de entregas", () => {
  const base = { userId: "u", storeId: "s1", companyId: "c1", ownedCompanyIds: ["c1"], ownedStoreIds: ["s1"] };
  it("encargado solo su sucursal; repartidor y cliente no gestionan", () => {
    expect(() => assertOperationalAccess({ ...base, role: "STORE_MANAGER" }, { companyId: "c1", storeId: "s1" })).not.toThrow();
    expect(() => assertOperationalAccess({ ...base, role: "STORE_MANAGER" }, { companyId: "c1", storeId: "s2" })).toThrow();
    expect(() => assertOperationalAccess({ ...base, role: "COURIER" }, { companyId: "c1", storeId: "s1" })).toThrow(/gestionar entregas/);
    expect(() => assertOperationalAccess({ ...base, role: "ADMIN", ownedStoreIds: ["s1", "s2"] }, { companyId: "c1", storeId: "s2" })).not.toThrow();
  });
});
