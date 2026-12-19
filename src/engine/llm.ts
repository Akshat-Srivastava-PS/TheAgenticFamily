/**
 * LLM provider abstraction. Thinking/speaking is LLM-driven when a provider is
 * configured; everything else (economy, needs, learning bookkeeping) is
 * deterministic code, so tokens are spent only on thoughts and speech.
 * With no keys the app runs in mock mode and demos fully offline.
 *
 * Failures are never silent: providers record a sanitized `lastError`
 * (HTTP status + provider message, never credentials) which /health
 * exposes as lastLlmError. Cloudflare tries a fallback model chain when
 * the configured model errors (unknown/deprecated model, bad request),
 * and remembers whichever model last worked for the process lifetime.
 */
export interface LlmProvider {
  name: string;
  /** Sanitized description of the most recent failure, or null. */
  lastError?: string | null;
  complete(
    system: string, user: string,
    opts?: { maxTokens?: number; temperature?: number },
  ): Promise<string | null>;
}

const mockProvider: LlmProvider = {
  name: 'mock',
  lastError: null,
  async complete() { return null; }, // simulation falls back to template dialogue
};

/** Strip anything credential-shaped and cap length before reporting. */
export function sanitizeLlmError(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._\-~+/=]+/gi, 'Bearer [redacted]')
    .replace(/\b[A-Za-z0-9_\-]{32,}\b/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

function errorMessage(status: number, bodyText: string): string {
  let detail = '';
  try {
    const json = JSON.parse(bodyText) as {
      errors?: { code?: number; message?: string }[];
      error?: { message?: string } | string;
      messages?: { message?: string }[];
    };
    detail =
      json.errors?.map((e) => `${e.code ?? ''} ${e.message ?? ''}`.trim()).join('; ') ||
      (typeof json.error === 'string' ? json.error : json.error?.message ?? '') ||
      json.messages?.map((m) => m.message ?? '').join('; ') ||
      '';
  } catch { /* non-JSON body */ }
  if (!detail) detail = bodyText.slice(0, 160);
  return sanitizeLlmError(`HTTP ${status}${detail ? `: ${detail}` : ''}`);
}

/** Extract generated text from the several shapes providers return. */
export function extractResponseText(json: unknown): string | null {
  if (!json || typeof json !== 'object') return null;
  const j = json as Record<string, any>;
  const candidates: unknown[] = [
    j.result?.response,
    j.response,
    j.result?.choices?.[0]?.message?.content,
    j.choices?.[0]?.message?.content,
    j.choices?.[0]?.text,
    j.result?.output_text,
    j.output_text,
    j.result?.result?.response,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c;
    // Some models return the JSON object already parsed.
    if (c && typeof c === 'object') return JSON.stringify(c);
  }
  return null;
}

function openAiCompatible(): LlmProvider | null {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const base = (process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = process.env.OPENAI_MODEL ?? 'gpt-4o-mini';
  const provider: LlmProvider = {
    name: `openai-compatible:${model}`,
    lastError: null,
    async complete(system, user, opts) {
      try {
        const res = await fetch(`${base}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
          body: JSON.stringify({
            model, temperature: opts?.temperature ?? 0.95,
            frequency_penalty: 0.6, presence_penalty: 0.6,
            max_tokens: opts?.maxTokens ?? 400,
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
          }),
          signal: AbortSignal.timeout(25_000),
        });
        const text = await res.text();
        if (!res.ok) {
          provider.lastError = errorMessage(res.status, text);
          return null;
        }
        let json: unknown;
        try { json = JSON.parse(text); } catch {
          provider.lastError = 'unparseable provider response body';
          return null;
        }
        const out = extractResponseText(json);
        provider.lastError = out ? null : 'empty completion in provider response';
        return out;
      } catch (err) {
        provider.lastError = sanitizeLlmError(`request failed: ${(err as Error).message}`);
        return null;
      }
    },
  };
  return provider;
}

/** Known-good Workers AI chat models, tried in order after the configured one. */
export const CLOUDFLARE_FALLBACK_MODELS = [
  '@cf/meta/llama-3.1-8b-instruct',
  '@cf/openai/gpt-oss-120b',
];

type FetchFn = typeof fetch;

export function createCloudflareProvider(
  account: string,
  token: string,
  configuredModel: string,
  fetchFn: FetchFn = fetch,
): LlmProvider {
  const chain = [configuredModel, ...CLOUDFLARE_FALLBACK_MODELS.filter((m) => m !== configuredModel)];
  // Remember the model that last succeeded; try it first next time so a
  // broken configured model costs one failed call per process, not per beat.
  let preferred = configuredModel;
  const provider: LlmProvider = {
    name: `cloudflare-workers-ai:${configuredModel}`,
    lastError: null,
    async complete(system, user, opts) {
      const order = [preferred, ...chain.filter((m) => m !== preferred)];
      const failures: string[] = [];
      for (const model of order) {
        try {
          const res = await fetchFn(
            `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`,
            {
              method: 'POST',
              headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
              body: JSON.stringify({
                messages: [
                  { role: 'system', content: system },
                  { role: 'user', content: user },
                ],
                max_tokens: opts?.maxTokens ?? 400,
                // Variety sampling: hotter + repetition penalty so the
                // small model stops circling the same words/topic.
                temperature: opts?.temperature ?? 0.95,
                top_p: 0.95,
                repetition_penalty: 1.15,
              }),
              signal: AbortSignal.timeout(25_000),
            },
          );
          const text = await res.text();
          if (!res.ok) {
            failures.push(`${model} → ${errorMessage(res.status, text)}`);
            // Auth/quota failures are account-wide: another model will not
            // fix them and trying would only burn more quota.
            if (res.status === 401 || res.status === 403 || res.status === 429) break;
            continue;
          }
          let json: unknown;
          try { json = JSON.parse(text); } catch {
            failures.push(`${model} → unparseable response body`);
            continue;
          }
          const out = extractResponseText(json);
          if (!out) {
            failures.push(`${model} → empty response`);
            continue;
          }
          preferred = model;
          provider.name = `cloudflare-workers-ai:${model}`;
          provider.lastError = failures.length
            ? sanitizeLlmError(`recovered via fallback; earlier: ${failures.join(' | ')}`)
            : null;
          return out;
        } catch (err) {
          failures.push(`${model} → request failed: ${(err as Error).message}`);
        }
      }
      provider.lastError = sanitizeLlmError(failures.join(' | ') || 'no model attempted');
      return null;
    },
  };
  return provider;
}

function cloudflareWorkersAi(): LlmProvider | null {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!account || !token) return null;
  // Continuous beats need a small, cheap model: the free tier is 10,000
  // neurons/day, and gpt-oss-120b costs several times more per beat than
  // llama-3.1-8b-instruct-fp8-fast. Override with CLOUDFLARE_MODEL; if the
  // configured model errors, the fallback chain above takes over and
  // /health reports what happened in lastLlmError.
  const model = process.env.CLOUDFLARE_MODEL ?? '@cf/meta/llama-3.1-8b-instruct-fp8-fast';
  return createCloudflareProvider(account, token, model);
}

// One provider instance per process so lastError / preferred-model state
// persists across beats (getProvider used to rebuild it every call).
let cached: LlmProvider | null = null;
export function getProvider(): LlmProvider {
  cached ??= openAiCompatible() ?? cloudflareWorkersAi() ?? mockProvider;
  return cached;
}
