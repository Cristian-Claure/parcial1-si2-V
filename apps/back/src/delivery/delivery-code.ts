import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { DELIVERY_CODE_LENGTH } from "@velora/contracts";

/**
 * Código de entrega de 6 dígitos SIN guardarlo: HMAC-SHA256(clave del servidor, id de la asignación).
 * La clave se deriva del secreto JWT con un prefijo propio (no reutiliza el secreto tal cual).
 * Reasignar crea otra asignación → otro código. Un volcado de la BD no revela códigos.
 */
export function deliveryCodeKey(serverSecret: string): Buffer {
  return createHash("sha256").update(`velora-delivery-code:v1:${serverSecret}`).digest();
}

export function deliveryCode(key: Buffer, assignmentId: string): string {
  const digest = createHmac("sha256", key).update(assignmentId).digest();
  const value = digest.readUInt32BE(0) % 10 ** DELIVERY_CODE_LENGTH;
  return String(value).padStart(DELIVERY_CODE_LENGTH, "0");
}

/** Comparación en tiempo constante (el código llega del repartidor). */
export function codeMatches(key: Buffer, assignmentId: string, candidate: string): boolean {
  const expected = Buffer.from(deliveryCode(key, assignmentId));
  const given = Buffer.from(candidate.padEnd(DELIVERY_CODE_LENGTH, " ").slice(0, DELIVERY_CODE_LENGTH));
  return timingSafeEqual(expected, given);
}

/** Contraseña inicial segura (12 caracteres con mayúscula, minúscula y dígito; sin caracteres ambiguos). */
export function initialPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnpqrstuvwxyz";
  const digits = "23456789";
  const all = upper + lower + digits;
  const chars = [upper[randomInt(upper.length)], lower[randomInt(lower.length)], digits[randomInt(digits.length)]];
  while (chars.length < 12) chars.push(all[randomInt(all.length)]);
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swap = randomInt(index + 1);
    [chars[index], chars[swap]] = [chars[swap]!, chars[index]!];
  }
  return chars.join("");
}
