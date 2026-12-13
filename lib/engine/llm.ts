// Model access. Every inhabitant shares one provider but has a fully
// independent context and memory. The provider is interchangeable: the
// identity and history of inhabitants live in the database, not the model.

import { generateText } from "ai";

export const FALLBACK_MODEL = process.env.KAJU_FALLBACK_MODEL ?? "deepseek/deepseek-v4-flash";
export const DEFAULT_MODEL = process.env.KAJU_MODEL ?? "alibaba/qwen3.7-flash";
export const REFLECT_MODEL = process.env.KAJU_REFLECT_MODEL ?? "deepseek/deepseek-v4-flash";

// USD per token (input, output). Used to keep spending inside the daily budget.
const PRICES: Record<string, [number, number]> = {
  "alibaba/qwen3.7-flash": [0.03e-6, 0.13e-6],
  "alibaba/qwen3.5-flash": [0.1e-6, 0.4e-6],
  "deepseek/deepseek-v4-flash": [0.13e-6, 0.26e-6],
  "google/gemini-2.5-flash-lite": [0.1e-6, 0.4e-6],
  "google/gemini-2.5-flash": [0.3e-6, 2.5e-6],
};

export function estimateCost(model: string, input: number, output: number) {
  const p = PRICES[model] ?? [0.5e-6, 2e-6];
  return input * p[0] + output * p[1];
}

export interface LlmCall {
  model: string;
  system: string;
  prompt: string;
  maxOutputTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  retries?: number;
}

export interface LlmResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  model: string;
}

export type LlmFn = (c: LlmCall) => Promise<LlmResult>;

export const gatewayLlm: LlmFn = async (c) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), c.timeoutMs ?? 24000);
  try {
    const r = await generateText({
      model: c.model,
      system: c.system,
      prompt: c.prompt,
      maxOutputTokens: c.maxOutputTokens ?? 900,
      temperature: c.temperature ?? 0.9,
      abortSignal: ctrl.signal,
      maxRetries: c.retries ?? 2,
      providerOptions: {
        // Keep routine decisions quick and inexpensive; deliberation lives in the reflection text itself.
        alibaba: { enableThinking: false },
        deepseek: { thinking: { type: "disabled" } },
      },
    });
    const inputTokens = r.usage.inputTokens ?? 0;
    const outputTokens = r.usage.outputTokens ?? 0;
    return { text: r.text, inputTokens, outputTokens, costUsd: estimateCost(c.model, inputTokens, outputTokens), model: c.model };
  } catch (e) {
    // Surface the provider's real reason rather than a generic abort.
    const err = e as Error & { lastError?: Error; errors?: Error[]; statusCode?: number };
    const inner = err.lastError ?? err.errors?.[err.errors.length - 1];
    throw new Error(inner ? `${err.message} (${inner.message})` : err.message);
  } finally {
    clearTimeout(timer);
  }
};

// Extract a JSON object from model text (tolerates code fences and stray prose).
export function extractJson(text: string): unknown {
  let t = text.trim();
  t = t.replace(/^```(?:json)?/i, "").replace(/```\s*$/i, "").trim();
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in reply");
  const body = t.slice(start, end + 1);
  try {
    return JSON.parse(body);
  } catch {
    // Common repairs: trailing commas, smart quotes.
    return JSON.parse(body.replace(/,\s*([}\]])/g, "$1").replace(/[“”]/g, '"'));
  }
}
