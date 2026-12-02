/**
 * Google Gemini Multi-Key Resolver, Model Config & Retry Helper
 *
 * Server-side only. Never import in client components.
 */

export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
export const FALLBACK_GEMINI_MODEL = "gemini-3.5-flash-lite";

function stripQuotes(v: string): string {
  const t = v.trim();
  if (
    t.length >= 2 &&
    ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))
  ) {
    return t.slice(1, -1).trim();
  }
  return t;
}

export function getGeminiApiKeys(): string[] {
  const primary = stripQuotes(process.env.GEMINI_API_KEY || "");
  const backup = stripQuotes(process.env.GEMINI_API_KEY_BACKUP || process.env.GEMINI_API_KEY_SECONDARY || "");
  const combined = `${primary},${backup}`;
  const keys = combined
    .split(",")
    .map((k) => stripQuotes(k))
    .filter((k) => k.length > 10 && !k.startsWith("<"));

  return Array.from(new Set(keys));
}

export function isGeminiConfigured(): boolean {
  return getGeminiApiKeys().length > 0;
}

export function getGeminiModel(): string {
  const envModel = stripQuotes(process.env.GEMINI_MODEL || "");
  return envModel || DEFAULT_GEMINI_MODEL;
}

export interface GeminiCallResult {
  ok: boolean;
  text?: string;
  model: string;
  status?: number;
  error?: string;
  blockedReason?: string;
}

/**
 * Calls Gemini generateContent with key rotation and exponential backoff on 429/5xx only.
 * Never logs or exposes API keys in error messages.
 */
export async function callGeminiGenerateContent(
  payload: Record<string, unknown>,
  options?: { timeoutMs?: number; maxRetriesPerKey?: number }
): Promise<GeminiCallResult> {
  const model = getGeminiModel();
  const apiKeys = getGeminiApiKeys();
  if (apiKeys.length === 0) {
    return { ok: false, model, status: 503, error: "GEMINI_API_KEY is not configured on the server." };
  }

  const timeoutMs = options?.timeoutMs ?? 25000;
  const maxRetries = options?.maxRetriesPerKey ?? 2;
  let lastStatus = 500;
  let lastError = "Gemini request failed.";

  for (let i = 0; i < apiKeys.length; i++) {
    const apiKey = apiKeys[i]!;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${apiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            signal: controller.signal,
          }
        );
        clearTimeout(timer);
        lastStatus = res.status;

        if (!res.ok) {
          const errBody = await res.text().catch(() => "");
          lastError = `Gemini API error (HTTP ${res.status})${errBody ? `: ${errBody.slice(0, 180)}` : ""}`;
          const retryable = res.status === 429 || res.status >= 500;
          if (retryable && attempt < maxRetries) {
            await new Promise((r) => setTimeout(r, 300 * Math.pow(3, attempt)));
            continue;
          }
          break; // Move to next key
        }

        const data = (await res.json().catch(() => null)) as {
          promptFeedback?: { blockReason?: string };
          candidates?: Array<{
            finishReason?: string;
            content?: { parts?: Array<{ text?: string }> };
          }>;
        } | null;

        if (data?.promptFeedback?.blockReason) {
          return {
            ok: false,
            model,
            status: 422,
            blockedReason: data.promptFeedback.blockReason,
            error: `Document scan was blocked by safety filter (${data.promptFeedback.blockReason}).`,
          };
        }

        const candidate = data?.candidates?.[0];
        if (candidate?.finishReason === "SAFETY") {
          return {
            ok: false,
            model,
            status: 422,
            blockedReason: "SAFETY",
            error: "Document scan was blocked by Gemini safety policy.",
          };
        }

        const text = candidate?.content?.parts?.[0]?.text;
        if (!text || !text.trim()) {
          lastError = "Empty response returned from Gemini API.";
          lastStatus = 502;
          break;
        }

        return { ok: true, model, status: 200, text };
      } catch (err) {
        clearTimeout(timer);
        const msg = err instanceof Error ? err.message : String(err);
        lastError = msg.includes("aborted")
          ? `Gemini API request timed out after ${timeoutMs}ms.`
          : `Gemini API network error: ${msg}`;
        lastStatus = 504;
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 300 * Math.pow(3, attempt)));
          continue;
        }
      }
    }
  }

  return { ok: false, model, status: lastStatus, error: lastError };
}
