/**
 * LLM provider abstraction. Thinking/speaking is LLM-driven when a provider is
 * configured; everything else (economy, needs, learning bookkeeping) is
 * deterministic code, so tokens are spent only on thoughts and speech.
 * With no keys the app runs in mock mode and demos fully offline.
 */
export interface LlmProvider {
  name: string;
  complete(system: string, user: string): Promise<string | null>;
}

const mockProvider: LlmProvider = {
  name: 'mock',
  async complete() { return null; }, // simulation falls back to template dialogue
};

function openAiCompatible(): LlmProvider | null {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const base = (process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = process.env.OPENAI_MODEL ?? 'gpt-4o-mini';
  return {
    name: `openai-compatible:${model}`,
    async complete(system, user) {
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model, temperature: 0.95, max_tokens: 500,
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        }),
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      return json.choices?.[0]?.message?.content ?? null;
    },
  };
}

function cloudflareWorkersAi(): LlmProvider | null {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!account || !token) return null;
  // Per-minute living beats need a small, cheap model: the free tier is
  // 10,000 neurons/day, and gpt-oss-120b costs several times more per beat
  // than llama-3.1-8b-instruct-fp8-fast (~4,119 in / 34,868 out neurons per
  // 1M tokens). Override with CLOUDFLARE_MODEL for a bigger brain.
  const model = process.env.CLOUDFLARE_MODEL ?? '@cf/meta/llama-3.1-8b-instruct-fp8-fast';
  return {
    name: `cloudflare-workers-ai:${model}`,
    async complete(system, user) {
      const res = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify({
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
            max_tokens: 500,
            temperature: 0.95,
          }),
          signal: AbortSignal.timeout(25_000),
        },
      );
      if (!res.ok) return null;
      const json = (await res.json()) as { result?: { response?: string } };
      return json.result?.response ?? null;
    },
  };
}

export function getProvider(): LlmProvider {
  return openAiCompatible() ?? cloudflareWorkersAi() ?? mockProvider;
}
