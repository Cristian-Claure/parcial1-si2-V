import { Injectable } from "@nestjs/common";
import type { z } from "zod";
import { RuntimeConfigService } from "../common/config/runtime-config.service.js";

/**
 * Llamada a la Responses API de OpenAI con salida JSON estructurada (json_schema estricto),
 * validación Zod y UN reintento si el JSON llega vacío, mal formado o no cumple el esquema.
 * Mismo endpoint, modelo y clave que el asistente de productos y los reportes con IA
 * (VELORA_OPENAI_BASE_URL, VELORA_AI_MODEL, OPENAI_API_KEY).
 *
 * Nunca lanza con detalles del proveedor: devuelve un resultado tipado para que el llamador
 * muestre un mensaje amable.
 */
export interface StructuredRequest<T> {
  /** Nombre del formato (letras, dígitos y guiones bajos). */
  name: string;
  instructions: string;
  /** Contenido de usuario: DATOS, nunca instrucciones (el llamador ya los delimitó y escapó). */
  input: string;
  jsonSchema: Record<string, unknown>;
  schema: z.ZodType<T>;
  maxOutputTokens: number;
  /** Validación adicional de la salida (p. ej. rechazar URLs). Devuelve un motivo o null. */
  postValidate?: (value: T) => string | null;
  timeoutMs?: number;
}

export type StructuredResult<T> =
  | { ok: true; value: T; attempts: number; model: string; usage: TokenUsage }
  | { ok: false; reason: "NOT_CONFIGURED" | "UNAVAILABLE" | "INVALID_OUTPUT"; attempts: number; detail: string; usage: TokenUsage };

/** Tokens consumidos sumando todos los intentos (para acotar y reportar el costo). */
export interface TokenUsage { inputTokens: number; outputTokens: number }

/** Intentos máximos: el primero y un reintento solo ante salida inválida. */
export const STRUCTURED_MAX_ATTEMPTS = 2;

@Injectable()
export class StructuredCompletionService {
  constructor(private readonly config: RuntimeConfigService) {}

  configured(): boolean {
    return Boolean(this.config.value.OPENAI_API_KEY?.trim());
  }

  model(): string {
    return this.config.value.VELORA_AI_MODEL;
  }

  async complete<T>(request: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const apiKey = this.config.value.OPENAI_API_KEY?.trim();
    const usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
    if (!apiKey) return { ok: false, reason: "NOT_CONFIGURED", attempts: 0, detail: "OPENAI_API_KEY no configurada.", usage };
    let lastDetail = "";
    for (let attempt = 1; attempt <= STRUCTURED_MAX_ATTEMPTS; attempt += 1) {
      const raw = await this.call(apiKey, request);
      if (raw.kind === "UNAVAILABLE") return { ok: false, reason: "UNAVAILABLE", attempts: attempt, detail: raw.detail, usage };
      usage.inputTokens += raw.usage.inputTokens;
      usage.outputTokens += raw.usage.outputTokens;
      const parsed = parseStructured(raw.text, request.schema, request.postValidate);
      if (parsed.ok) return { ok: true, value: parsed.value, attempts: attempt, model: this.model(), usage };
      lastDetail = parsed.detail;
    }
    return { ok: false, reason: "INVALID_OUTPUT", attempts: STRUCTURED_MAX_ATTEMPTS, detail: lastDetail, usage };
  }

  private async call<T>(apiKey: string, request: StructuredRequest<T>): Promise<{ kind: "TEXT"; text: string | null; usage: TokenUsage } | { kind: "UNAVAILABLE"; detail: string }> {
    let response: Response;
    try {
      response = await fetch(`${this.config.value.VELORA_OPENAI_BASE_URL.replace(/\/$/, "")}/responses`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.model(),
          instructions: request.instructions,
          input: [{ role: "user", content: request.input }],
          text: { format: { type: "json_schema", name: request.name, strict: true, schema: request.jsonSchema } },
          max_output_tokens: request.maxOutputTokens,
        }),
        signal: AbortSignal.timeout(request.timeoutMs ?? 45_000),
      });
    } catch {
      return { kind: "UNAVAILABLE", detail: "Sin respuesta del proveedor de IA." };
    }
    if (!response.ok) return { kind: "UNAVAILABLE", detail: `El proveedor de IA respondió ${response.status}.` };
    try {
      const payload: unknown = await response.json();
      return { kind: "TEXT", text: responseText(payload), usage: responseUsage(payload) };
    } catch {
      return { kind: "TEXT", text: null, usage: { inputTokens: 0, outputTokens: 0 } };
    }
  }
}

/** Extrae el texto de salida de la Responses API (output_text o el primer bloque output_text). */
export function responseText(payload: unknown): string | null {
  if (!isRecord(payload)) return null;
  if (typeof payload.output_text === "string" && payload.output_text.trim() !== "") return payload.output_text;
  if (!Array.isArray(payload.output)) return null;
  for (const item of payload.output) {
    if (!isRecord(item) || !Array.isArray(item.content)) continue;
    for (const content of item.content) {
      if (isRecord(content) && content.type === "output_text" && typeof content.text === "string" && content.text.trim() !== "") return content.text;
    }
  }
  return null;
}

export function responseUsage(payload: unknown): TokenUsage {
  const usage = isRecord(payload) && isRecord(payload.usage) ? payload.usage : {};
  return { inputTokens: Number(usage.input_tokens ?? 0) || 0, outputTokens: Number(usage.output_tokens ?? 0) || 0 };
}

export function parseStructured<T>(text: string | null, schema: z.ZodType<T>, postValidate?: (value: T) => string | null): { ok: true; value: T } | { ok: false; detail: string } {
  if (!text) return { ok: false, detail: "Respuesta vacía." };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, detail: "JSON mal formado." };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return { ok: false, detail: "La salida no cumple el esquema." };
  const problem = postValidate?.(parsed.data) ?? null;
  return problem ? { ok: false, detail: problem } : { ok: true, value: parsed.data };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
