import { cutRepeat } from './trainer.ts';

// Free AI providers, tried in order. Shared by the coach (streaming) and the small AI features (one short reply).
export type Provider = { name: string; key?: string; url: string; model: string; models?: string[]; lean?: Record<string, unknown> };

// Tried in this order; only those with a key are used. A provider that hits its limit rests (see `resting`).
// shortcut: free model names change; override any default with the *_MODEL variable when one is retired.
// `lean` keeps reasoning models from spending tokens thinking (sent by `ask` and by the coach).
const env = process.env;
export const PROVIDERS: Provider[] = [
  // NVIDIA (build.nvidia.com): with thinking off, a meal guess is ~90 tokens in under a second. GLM on the free tier queues for minutes, so Nemotron is the default.
  { name: 'NVIDIA', key: env.NVIDIA_API_KEY, url: 'https://integrate.api.nvidia.com/v1', model: env.NVIDIA_MODEL || 'nvidia/nemotron-3.5-super-vl-120b-a12b', lean: { chat_template_kwargs: { enable_thinking: false } } },
  { name: 'Groq', key: env.AI_API_KEY, url: env.AI_BASE_URL || 'https://api.groq.com/openai/v1', model: env.AI_MODEL || 'openai/gpt-oss-120b', lean: { reasoning_effort: 'low' } },
  { name: 'Gemini', key: env.GEMINI_API_KEY, url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: env.GEMINI_MODEL || 'gemini-3.5-flash-lite', lean: { reasoning_effort: 'low' } },
  // OpenRouter tries these free models in turn on its side (its `models` routing), so one busy model isn't a failure.
  { name: 'OpenRouter', key: env.AI_FALLBACK_API_KEY, url: env.AI_FALLBACK_BASE_URL || 'https://openrouter.ai/api/v1', model: env.AI_FALLBACK_MODEL || 'nvidia/nemotron-3.5-super-vl:free',
    models: env.AI_FALLBACK_MODEL ? undefined : ['nvidia/nemotron-3.5-super-vl:free', 'nvidia/nemotron-3-ultra-550b-a55b:free', 'google/gemma-4-31b-it:free'],
    lean: { reasoning: { effort: 'low', exclude: true } } },
  // Mistral's API needs a plan switched on in its console (the free "Experiment" one works); until then it answers 402 and rests.
  { name: 'Mistral', key: env.MISTRAL_API_KEY, url: 'https://api.mistral.ai/v1', model: env.MISTRAL_MODEL || 'mistral-small-latest' },
].filter((p) => p.key);

// Providers that just refused (limit hit, key rejected) are skipped until this time, so every request
// doesn't first wait on one that is out. shortcut: in memory, resets on restart; fine for one server.
export const resting = new Map<string, number>();

/** Rest a provider after a refusal: Retry-After (or a minute) for limits, an hour for a bad key, no plan or a retired model. */
export function rest(p: Provider, res: Response) {
  if (res.status === 429) resting.set(p.name, Date.now() + (Number(res.headers.get('retry-after')) || 60) * 1000);
  if ([401, 402, 403, 404].includes(res.status)) resting.set(p.name, Date.now() + 36e5);
}

/** One provider's try, kept in the AI log. */
export type Attempt = { provider: string; model: string; ok: boolean; status?: number; reason?: string; chars: number; ms: number; handoff?: boolean; feature?: string; tokens?: number };

/** One short, non-streamed reply from the first provider that gives one. `max` caps the reply's tokens. */
export async function ask(system: string, user: string, max: number, feature: string) {
  const attempts: Attempt[] = [];
  for (const p of PROVIDERS) {
    if ((resting.get(p.name) ?? 0) > Date.now()) continue;
    const t0 = Date.now(), a: Attempt = { provider: p.name, model: p.model, ok: false, chars: 0, ms: 0, feature };
    attempts.push(a);
    try {
      const res = await fetch(p.url + '/chat/completions', {
        method: 'POST', signal: AbortSignal.timeout(25_000),
        headers: { Authorization: 'Bearer ' + p.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: p.model, ...(p.models && { models: p.models }), ...p.lean, max_tokens: max, temperature: 0.3,
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
      });
      a.status = res.status;
      if (!res.ok) { a.reason = (await res.text().catch(() => '')).slice(0, 200); rest(p, res); continue; }
      const j = await res.json();
      const text = cutRepeat(String(j?.choices?.[0]?.message?.content ?? '').trim());
      a.chars = text.length; a.tokens = j?.usage?.total_tokens;
      if (!text) { a.reason = 'empty reply'; continue; }
      a.ok = true;
      return { text, by: p.name, attempts };
    } catch (err) {
      a.reason = (err as Error).name === 'TimeoutError' ? 'timed out' : 'connection dropped';
    } finally { a.ms = Date.now() - t0; }
  }
  return { text: null, by: null, attempts };
}

/** One photo question to Gemini (the provider here that reads images on its free tier). Same logging as ask(). */
export async function askVision(system: string, text: string, image: string, max: number, feature: string) {
  const p = PROVIDERS.find((x) => x.name === 'Gemini');
  if (!p) return { text: null, attempts: [] as Attempt[] };
  const t0 = Date.now(), a: Attempt = { provider: p.name, model: p.model, ok: false, chars: 0, ms: 0, feature };
  try {
    const res = await fetch(p.url + '/chat/completions', {
      method: 'POST', signal: AbortSignal.timeout(30_000),
      headers: { Authorization: 'Bearer ' + p.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: p.model, ...p.lean, max_tokens: max, temperature: 0.2, messages: [
        { role: 'system', content: system },
        { role: 'user', content: [{ type: 'text', text }, { type: 'image_url', image_url: { url: image } }] },
      ] }),
    });
    a.status = res.status;
    if (!res.ok) { a.reason = (await res.text().catch(() => '')).slice(0, 200); return { text: null, attempts: [a] }; }
    const j = await res.json();
    const out = String(j?.choices?.[0]?.message?.content ?? '').trim();
    a.chars = out.length; a.tokens = j?.usage?.total_tokens; a.ok = !!out;
    if (!out) a.reason = 'empty reply';
    return { text: out || null, attempts: [a] };
  } catch (err) {
    a.reason = (err as Error).name === 'TimeoutError' ? 'timed out' : 'connection dropped';
    return { text: null, attempts: [a] };
  } finally { a.ms = Date.now() - t0; }
}
