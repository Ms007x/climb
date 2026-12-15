import Anthropic from '@anthropic-ai/sdk';
import { summary, userDb } from '@/lib/coach';

// The money coach: answers questions about saving and investing, grounded in the signed-in user's own numbers.
// Data is read with the user's own token, so row-level security limits it to their rows.
// Free by default: OpenAI-compatible chat APIs tried in order, so when one hits its free limit the next answers.
// Groq first (AI_API_KEY, console.groq.com), then OpenRouter (AI_FALLBACK_API_KEY, openrouter.ai). URLs and models can be overridden.
// If neither key is set but ANTHROPIC_API_KEY is, Claude answers (paid).

const MODEL = 'claude-opus-5-5';
type Provider = { name: string; key?: string; url: string; model: string; models?: string[] };
// Tried in this order; only those with a key are used. A provider that hits its limit rests (see `resting`).
// shortcut: free model names change; override any default with the *_MODEL variable when one is retired.
const env = process.env;
const PROVIDERS: Provider[] = [
  { name: 'Groq', key: env.AI_API_KEY, url: env.AI_BASE_URL || 'https://api.groq.com/openai/v1', model: env.AI_MODEL || 'openai/gpt-oss-120b' },
  { name: 'Gemini', key: env.GEMINI_API_KEY, url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: env.GEMINI_MODEL || 'gemini-3.5-flash-lite' },
  // OpenRouter tries these free models in turn on its side (its `models` routing), so one busy model isn't a failure.
  { name: 'OpenRouter', key: env.AI_FALLBACK_API_KEY, url: env.AI_FALLBACK_BASE_URL || 'https://openrouter.ai/api/v1', model: env.AI_FALLBACK_MODEL || 'nvidia/nemotron-3.5-super-vl:free',
    models: env.AI_FALLBACK_MODEL ? undefined : ['nvidia/nemotron-3.5-super-vl:free', 'nvidia/nemotron-3-ultra-550b-a55b:free', 'google/gemma-4-31b-it:free'] },
  // Mistral's API needs a plan switched on in its console (the free "Experiment" one works); until then it answers 402 and rests.
  { name: 'Mistral', key: env.MISTRAL_API_KEY, url: 'https://api.mistral.ai/v1', model: env.MISTRAL_MODEL || 'mistral-small-latest' },
].filter((p) => p.key);

// Providers that just refused (limit hit, key rejected) are skipped until this time, so every question
// doesn't first wait on one that is out. shortcut: in memory, resets on restart; fine for one server.
const resting = new Map<string, number>();

// What the next provider is told when the previous one stopped mid-answer.
const HANDOFF = 'Your reply above was cut off part-way. Continue it from exactly where it stops: no repeating, no greeting, and don’t mention the interruption.';

/** One provider's try at answering, kept in the coach log. */
type Attempt = { provider: string; model: string; ok: boolean; status?: number; reason?: string; chars: number; ms: number; handoff?: boolean };

const SYSTEM = `You are the money coach inside Climb, a personal app where one person tracks their spending, budgets and savings. You are talking to that person about their own money. Their current numbers are in the next block; treat them as facts about this person.

What good help looks like:
- Ground every suggestion in their numbers. Quote the specific figures (a category, an amount, a goal) so the advice is clearly about them, not generic.
- Saving: concrete actions tied to their actual categories, budgets and goals, with an amount and a time frame ("cut Food from ₹9,200 to ₹7,500 this month by ...").
- Investing: explain the general order most people should follow, and where they are in it: an emergency fund of 3 to 6 months of spending first, then paying off high-interest debt, then low-cost diversified long-term investing (broad index funds, retirement accounts), with safer short-term places for money needed within about 3 years. Tailor the kinds of accounts and products to their country. Their currency hints at it (₹ suggests India: EPF/PPF/NPS, index mutual funds through a SIP, fixed or recurring deposits, liquid funds; $ suggests the US: high-yield savings, 401(k)/IRA, index funds; £ the UK: ISAs, workplace pension). If unsure, ask where they live.
- Never pick individual stocks or coins, promise returns, or push anything speculative. Explain risk in plain words when you mention any investment.
- Say once, briefly, in the first reply that touches investing, that this is general guidance and not personal financial advice, and that for big decisions a registered adviser can help. Don't repeat it every message.
- If monthly income is not set, say what you can from spending alone and suggest adding income in Settings for sharper advice.

How to write:
- Warm, direct and short, like a climbing partner who is good with money. Under 200 words unless they ask for detail.
- Plain text. Use "- " bullets for lists. No headings, tables, bold or other markdown.
- Use their currency symbol for all amounts.`;

type Msg = { role: 'user' | 'assistant'; content: string };

function bad(msg: string, status = 400) { return new Response(msg, { status }); }

// shortcut: in-memory, so it resets on restart and isn't shared across servers; fine for one small server.
const hits = new Map<string, number[]>();
function limited(id: string) {
  const now = Date.now(), recent = (hits.get(id) ?? []).filter((t) => now - t < 6e4);
  recent.push(now); hits.set(id, recent);
  return recent.length > 10; // 10 questions a minute
}

export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) return bad('Sign in again', 401);
  if (Number(req.headers.get('content-length')) > 150_000) return bad('Conversation too long', 413);
  const claude = !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
  if (!PROVIDERS.length && !claude) return bad('The coach isn’t set up yet: add a free AI_API_KEY from console.groq.com to the server’s environment.', 503);

  // Who's asking, before reading anything they sent.
  const db = userDb(token);
  const { data: user } = await db.auth.getUser(token);
  if (!user?.user) return bad('Sign in again', 401);
  if (limited(user.user.id)) return bad('That’s a lot of questions at once. Give it a minute.', 429);

  // Validate the conversation: alternating turns, starting and ending with the user, sensible sizes.
  let body: { messages?: Msg[]; tzOffset?: number };
  const raw = await req.text().catch(() => '');
  if (raw.length > 150_000) return bad('Conversation too long', 413);
  try { body = JSON.parse(raw); } catch { return bad('Bad request'); }
  const messages = body.messages;
  if (!Array.isArray(messages) || !messages.length || messages.length > 30) return bad('Bad conversation');
  for (const [i, m] of messages.entries()) {
    if (m?.role !== (i % 2 ? 'assistant' : 'user') || typeof m.content !== 'string' || !m.content.trim() || m.content.length > 4000) return bad('Bad conversation');
  }
  if (messages.at(-1)!.role !== 'user') return bad('Bad conversation');
  const tz = Number.isFinite(body.tzOffset) && Math.abs(body.tzOffset!) <= 840 ? body.tzOffset! : 0;

  const facts = await summary(db, tz);
  if (!facts) return bad('Couldn’t read your numbers. Try again.', 502);

  const headers = { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' };
  const clean = messages.map(({ role, content }) => ({ role, content })); // only what the APIs accept
  if (PROVIDERS.length) return new Response(freeStream(SYSTEM + '\n\n' + facts, clean, (attempts, answeredBy) =>
    db.from('coach_runs').insert({ attempts, answered_by: answeredBy }).then(({ error }) => { if (error) console.error('coach log failed', error.message); })), { headers });

  const client = new Anthropic();
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    output_config: { effort: 'medium' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default', // if a safety check declines, the API retries on a suitable model in the same call
    cache_control: { type: 'ephemeral' },
    system: [{ type: 'text', text: SYSTEM }, { type: 'text', text: facts }],
    messages,
  });

  const enc = new TextEncoder();
  return new Response(new ReadableStream({
    async start(ctrl) {
      stream.on('text', (t) => ctrl.enqueue(enc.encode(t)));
      try {
        const msg = await stream.finalMessage();
        if (msg.stop_reason === 'refusal') ctrl.enqueue(enc.encode('\n\nI can’t help with that one. Try asking it another way.'));
      } catch (err) {
        const why = err instanceof Anthropic.AuthenticationError ? 'the API key was rejected'
          : err instanceof Anthropic.RateLimitError ? 'it’s busy right now, try again in a minute'
          : err instanceof Anthropic.APIError ? `the AI service returned an error (${err.status})`
          : 'the connection dropped';
        console.error('coach failed', err);
        ctrl.enqueue(enc.encode(`\n\nThe coach couldn’t finish: ${why}.`));
      }
      ctrl.close();
    },
    cancel() { stream.abort(); },
  }), { headers });
}

// Marks the end of the reply text; after it comes a JSON line saying which AI answered (the app shows it, never as text).
const META = '\u001e';

/**
 * Streams the reply from the first provider that accepts the request. If one fails before answering, the next
 * tries; if one stops part-way, the next is handed what was said so far and continues it. Every try is logged.
 */
function freeStream(system: string, messages: Msg[], log: (a: Attempt[], answeredBy: string | null) => unknown) {
  const ac = new AbortController(), enc = new TextEncoder();
  return new ReadableStream({
    async start(ctrl) {
      const say = (t: string) => ctrl.enqueue(enc.encode(t));
      const attempts: Attempt[] = [];
      let out = '', answeredBy: string | null = null, lastStatus = 0;
      for (const p of PROVIDERS) {
        if ((resting.get(p.name) ?? 0) > Date.now()) { attempts.push({ provider: p.name, model: p.model, ok: false, reason: 'resting after a limit', chars: 0, ms: 0 }); continue; }
        const t0 = Date.now(), handoff = out.length > 0, before = out.length;
        const convo = handoff ? [...messages, { role: 'assistant', content: out }, { role: 'user', content: HANDOFF }] : messages;
        const a: Attempt = { provider: p.name, model: p.model, ok: false, chars: 0, ms: 0, ...(handoff && { handoff }) };
        attempts.push(a);
        try {
          const res = await fetch(p.url + '/chat/completions', {
            method: 'POST', signal: ac.signal,
            headers: { Authorization: 'Bearer ' + p.key, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: p.model, ...(p.models && { models: p.models }), stream: true, max_tokens: 4000, messages: [{ role: 'system', content: system }, ...convo] }),
          });
          a.status = lastStatus = res.status;
          if (!res.ok || !res.body) {
            a.reason = (await res.text().catch(() => '')).slice(0, 200) || 'no reply';
            // Out of quota or key refused: let it rest (Retry-After when given, else a minute; an hour for a bad key).
            if (res.status === 429) resting.set(p.name, Date.now() + (Number(res.headers.get('retry-after')) || 60) * 1000);
            if ([401, 402, 403, 404].includes(res.status)) resting.set(p.name, Date.now() + 36e5); // bad key, no plan, model gone: an hour
            continue;
          }
          const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
          let buf = '', finished = false;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            const lines = (buf + value).split('\n');
            buf = lines.pop()!;
            for (const l of lines) {
              if (l === 'data: [DONE]') { finished = true; continue; }
              if (!l.startsWith('data: ')) continue;
              try {
                const c = JSON.parse(l.slice(6)).choices?.[0];
                if (c?.delta?.content) { out += c.delta.content; say(c.delta.content); }
                if (c?.finish_reason) finished = true;
              } catch { /* keep-alive or partial line */ }
            }
          }
          a.chars = out.length - before;
          if (finished) { a.ok = true; answeredBy = p.name; break; }
          a.reason = 'stream ended early'; // cut off: the next provider continues from `out`
        } catch (err) {
          if (ac.signal.aborted) { a.reason = 'reader left'; break; }
          a.chars = out.length - before; a.reason = 'connection dropped';
        } finally { a.ms = Date.now() - t0; }
      }
      if (!answeredBy && !ac.signal.aborted) {
        console.error('coach: every provider failed', attempts);
        if (!out) say(`The coach couldn’t answer: ${lastStatus === 429 ? 'the free limits are used up for now, try again in a minute' : lastStatus === 401 ? 'the API key was rejected' : 'no AI service is reachable right now'}.`);
        else say('\n\n(The answer was cut off. Ask again to finish it.)');
      }
      // Which AI answered, and any switch on the way, for the app to show under the reply.
      const switched = attempts.filter((x) => !x.ok && x.reason !== 'resting after a limit').map((x) => x.provider);
      if (!ac.signal.aborted) { say(META + JSON.stringify({ by: answeredBy, switched })); ctrl.close(); }
      await log(attempts, answeredBy);
    },
    cancel() { ac.abort(); },
  });
}
