// The coach's harness: the model asks for tools, we run them, it answers from what came back, and the answer is checked
// before it's shown. The free providers are tried in order; what was looked up or saved carries over when one fails.
import { rest, resting, type Attempt, type Provider } from './ai.ts';
import { cutRepeat } from './trainer.ts';

export type Msg = { role: 'user' | 'assistant'; content: string };
export type Tool = { name: string; description: string; parameters: Record<string, unknown> };
/** text goes back to the model; did is what the app shows as really done (writes only). row is what was added, so the app can offer Undo. */
export type ToolResult = { text: string; did?: string; row?: { table: SavedTable; id: string } };
export type SavedTable = 'expenses' | 'tasks' | 'savings_deposits';
/** One "✓" line under a reply. Older saved chats, and saves that aren't a new row, are plain text. */
export type Did = string | { text: string; table: SavedTable; id: string; undone?: boolean };
const didText = (d: Did) => (typeof d === 'string' ? d : d.text);
/** What's wrong with a reply: fix goes to the model; note is shown instead of the reply if no model gets it right. */
export type Problem = { fix: string; note: string };
type Call = { id: string; type: 'function'; function: { name: string; arguments: string } };

// Marks the end of the reply text; after it comes a JSON line: which AI answered, and what was saved.
export const META = '\u001e';
const ROUNDS = 4; // tool rounds per question; the reply after the last one gets no tools
const MAX_CALLS = 8;

type Options = {
  providers: Provider[]; system: string; messages: Msg[]; tools: Tool[];
  run: (name: string, args: Record<string, unknown>) => Promise<ToolResult>;
  check?: (reply: string, done: { used: string[]; did: string[]; results: string }) => Problem | null;
  polish?: (reply: string) => string;
  log: (attempts: Attempt[], answeredBy: string | null) => unknown;
  stallMs?: number;
};

export function agentStream({ providers, system, messages, tools, run, check, polish = (r) => r, log, stallMs = 12_000 }: Options) {
  const ac = new AbortController(), enc = new TextEncoder();
  const specs = tools.map((t) => ({ type: 'function', function: t }));
  return new ReadableStream<Uint8Array>({
    async start(ctrl) {
      const say = (t: string) => ctrl.enqueue(enc.encode(t));
      const attempts: Attempt[] = [], did: Did[] = [];
      const results = new Map<string, string>(); // each call and its result, so nothing is looked up or saved twice
      let answer = '', failedNote = '', answeredBy: string | null = null, lastStatus = 0, rounds = 0;

      const runCall = async (c: Call) => {
        let args: unknown;
        try { args = JSON.parse(c.function.arguments || '{}'); } catch { return 'Error: the arguments were not valid JSON.'; }
        if (!args || typeof args !== 'object' || Array.isArray(args)) return 'Error: the arguments must be an object.';
        const name = c.function.name, key = name + ' ' + JSON.stringify(Object.entries(args).sort(([a], [b]) => (a < b ? -1 : 1)));
        if (results.has(key)) return results.get(key)!;
        if (!tools.some((t) => t.name === name)) return `Error: there is no tool called ${name}.`;
        if (results.size >= MAX_CALLS) return 'Error: no more tool calls for this question. Answer with what you have.';
        const r = await run(name, args as Record<string, unknown>).catch((err) => { console.error('coach tool failed', name, err); return { text: 'Error: that didn’t work. Tell them you couldn’t do it.' } as ToolResult; });
        results.set(key, r.text);
        if (r.did) did.push(r.row ? { text: r.did, ...r.row } : r.did);
        return r.text;
      };

      for (const p of providers) {
        if ((resting.get(p.name) ?? 0) > Date.now()) { attempts.push({ provider: p.name, model: p.model, ok: false, reason: 'resting after a limit', chars: 0, ms: 0 }); continue; }
        const handoff = results.size > 0;
        // Tool messages differ between providers (Gemini signs its own), so a new provider gets earlier results as plain text.
        const known = results.size ? '\n\nThese tool calls already ran, for their latest message. Don’t repeat them. Answer from the results, and tell them anything saved here went through:\n' + [...results].map(([k, v]) => `${k} -> ${v}`).join('\n') : '';
        const convo: unknown[] = [{ role: 'system', content: system + known }, ...messages];
        let useTools = tools.length > 0, ranTools = false, corrected = false;

        for (;;) {
          const t0 = Date.now();
          let out = '';
          const a: Attempt = { provider: p.name, model: p.model, ok: false, chars: 0, ms: 0, ...(handoff && { handoff }) };
          attempts.push(a);
          // A free model can sit in a queue for minutes: give up on it if nothing comes within 12 s, and the next one answers.
          const stall = new AbortController(), timer = setTimeout(() => stall.abort(), stallMs);
          const calls: Call[] = [];
          let finished = false, retry = false;
          try {
            const res = await fetch(p.url + '/chat/completions', {
              method: 'POST', signal: AbortSignal.any([ac.signal, stall.signal]),
              headers: { Authorization: 'Bearer ' + p.key, 'Content-Type': 'application/json' },
              body: JSON.stringify({ model: p.model, ...(p.models && { models: p.models }), ...p.lean, stream: true, ...(p.name !== 'Mistral' && { stream_options: { include_usage: true } }), max_tokens: 4000,
                ...(useTools && { tools: specs, tool_choice: rounds < ROUNDS ? 'auto' : 'none' }), messages: convo }),
            });
            a.status = lastStatus = res.status;
            if (!res.ok || !res.body) {
              a.reason = (await res.text().catch(() => '')).slice(0, 200) || 'no reply';
              // Refused with tools (unsupported, or a malformed call): the same model can still answer without them.
              if (useTools && !ranTools && [400, 404, 422].includes(res.status)) { useTools = false; retry = true; }
              else rest(p, res); // out of quota or key refused: skip it for a while
            } else {
              const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
              let buf = '', repeated = false;
              for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                const lines = (buf + value).split('\n');
                buf = lines.pop()!;
                for (const l of lines) {
                  if (l.trim() === 'data: [DONE]') { finished = true; continue; }
                  if (!l.startsWith('data: ')) continue;
                  try {
                    const j = JSON.parse(l.slice(6)), c = j.choices?.[0];
                    if (j.usage?.total_tokens) a.tokens = j.usage.total_tokens; // the last chunk reports the request's tokens
                    for (const [i, d] of (c?.delta?.tool_calls ?? []).entries()) {
                      clearTimeout(timer);
                      // A call can arrive in pieces that share an index. Extra fields are kept: Gemini needs its signature back.
                      const { index, function: f, ...extra } = d, at = index ?? calls.length + i, was = calls[at];
                      calls[at] = { ...was, ...extra, id: d.id || was?.id || `call_${rounds}_${at}`, type: 'function',
                        function: { name: was?.function.name || f?.name || '', arguments: (was?.function.arguments ?? '') + (f?.arguments ?? '') } };
                    }
                    if (c?.delta?.content && !repeated) {
                      clearTimeout(timer);
                      out += c.delta.content;
                      const cut = cutRepeat(out);
                      if (cut !== out) { out = cut; repeated = true; }
                    }
                    if (c?.finish_reason) finished = true;
                  } catch { /* keep-alive or partial line */ }
                }
                if (repeated) { finished = true; reader.cancel().catch(() => {}); break; }
              }
              if (!finished) a.reason = 'stream ended early';
            }
          } catch (err) {
            a.reason = ac.signal.aborted ? 'reader left' : stall.signal.aborted ? 'no reply in time' : 'connection dropped';
            if (!ac.signal.aborted && !stall.signal.aborted) console.error('coach: provider dropped', p.name, (err as Error).message);
            finished = false;
          } finally { clearTimeout(timer); a.chars = out.length; a.ms = Date.now() - t0; }

          if (ac.signal.aborted) break;
          if (retry) continue;
          const asked = calls.filter(Boolean);
          if (finished && asked.length && rounds < ROUNDS) {
            a.ok = ranTools = true; rounds++;
            convo.push({ role: 'assistant', content: out || null, tool_calls: asked });
            for (const c of asked) convo.push({ role: 'tool', tool_call_id: c.id, content: await runCall(c) }); // in order: a save may depend on the one before
            if (ac.signal.aborted) break;
            continue;
          }
          if (finished && !out.trim()) a.reason = 'empty reply';
          else if (finished) {
            const problem = check?.(out, { used: [...results.keys()].map((k) => k.split(' ')[0]), did: did.map(didText), results: [...results.values()].join('\n') });
            if (!problem) { a.ok = true; answer = polish(out); answeredBy = p.name; break; }
            a.reason = 'failed the check: ' + problem.note;
            failedNote = problem.note;
            if (useTools && !corrected && rounds < ROUNDS) { // one chance to put it right, then the next provider tries
              corrected = true;
              convo.push({ role: 'assistant', content: out }, { role: 'user', content: problem.fix });
              continue;
            }
          }
          break;
        }
        if (answeredBy || ac.signal.aborted) break;
      }

      if (answeredBy) say(answer);
      else if (!ac.signal.aborted) {
        console.error('coach: every provider failed', attempts);
        // No model passed the check: say so plainly rather than show a reply that may be false. Anything saved is still listed below it.
        say(failedNote || `The coach couldn’t answer: ${lastStatus === 429 ? 'the free limits are used up for now, try again in a minute' : lastStatus === 401 ? 'the API key was rejected' : 'no AI service is reachable right now'}.`);
      }
      // Which AI answered, any switch on the way, and what was saved, for the app to show under the reply.
      const switched = [...new Set(attempts.filter((x) => !x.ok && x.reason !== 'resting after a limit').map((x) => x.provider))].filter((n) => n !== answeredBy);
      if (!ac.signal.aborted) { say(META + JSON.stringify({ by: answeredBy, switched, did })); ctrl.close(); }
      await log(attempts, answeredBy);
    },
    cancel() { ac.abort(); },
  });
}
