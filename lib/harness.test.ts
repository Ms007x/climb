import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resting, type Attempt, type Provider } from './ai.ts';
import { agentStream, META, type Problem, type ToolResult } from './harness.ts';

// A fake AI provider: answers each request with the next scripted reply and keeps what it was sent.
type Script = { status?: number; deltas?: object[]; cut?: boolean; hang?: boolean };
const servers: Server[] = [];
afterEach(() => { for (const s of servers.splice(0)) { s.closeAllConnections(); s.close(); } resting.clear(); });
async function fake(name: string, script: Script[]) {
  const seen: any[] = [];
  const srv = createServer((req, res) => {
    let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
      seen.push(JSON.parse(b));
      const s = script[seen.length - 1] ?? { status: 500 };
      if (s.hang) return;
      if (s.status) { res.writeHead(s.status); res.end('refused'); return; }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      for (const d of s.deltas ?? []) res.write('data: ' + JSON.stringify({ choices: [{ delta: d }] }) + '\n\n');
      if (!s.cut) res.write('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n');
      res.end();
    });
  });
  servers.push(srv);
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  return { p: { name, key: 'k', url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, model: 'm' } as Provider, seen };
}
const say = (content: string): Script => ({ deltas: [{ content }] });
const call = (name: string, args: object | string, id = 'c1', extra = {}) => ({ tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) }, ...extra }] });
const TOOLS = ['look', 'save'].map((name) => ({ name, description: name, parameters: { type: 'object', properties: {} } }));

async function ask(providers: Provider[], run: (n: string, a: Record<string, unknown>) => Promise<ToolResult> = async () => ({ text: 'ok' }), stallMs = 2000, check?: (r: string, d: { did: string[] }) => Problem | null) {
  let logged: Attempt[] = [];
  const s = agentStream({ providers, system: 'SYS', messages: [{ role: 'user', content: 'hi' }], tools: TOOLS, run, stallMs, check, log: (a) => { logged = a; } });
  const [text, meta] = (await new Response(s).text()).split(META);
  return { text, meta: JSON.parse(meta), logged };
}

test('a plain answer needs one request', async () => {
  const a = await fake('A', [say('You slept 6 hours.')]);
  const r = await ask([a.p]);
  assert.equal(r.text, 'You slept 6 hours.');
  assert.deepEqual(r.meta, { by: 'A', switched: [], did: [] });
  assert.equal(a.seen.length, 1);
});

test('runs a tool that arrives in pieces, sends the result back, and reports the save', async () => {
  const a = await fake('Gemini', [
    { deltas: [call('save', '{"title":', 'c9', { extra_content: { google: { thought_signature: 'sig' } } }), { tool_calls: [{ index: 0, function: { arguments: '"Rent"}' } }] }] },
    say('Saved. Excuses vaddu.'),
  ]);
  const ran: unknown[] = [];
  const r = await ask([a.p], async (n, x) => { ran.push([n, x]); return { text: 'Saved: Rent', did: 'Task added: Rent' }; });
  assert.deepEqual(ran, [['save', { title: 'Rent' }]]);
  assert.equal(r.text, 'Saved. Excuses vaddu.');
  assert.deepEqual(r.meta.did, ['Task added: Rent']);
  const [asked, result] = a.seen[1].messages.slice(-2);
  assert.equal(asked.tool_calls[0].extra_content.google.thought_signature, 'sig'); // Gemini refuses the next turn without it
  assert.deepEqual(result, { role: 'tool', tool_call_id: 'c9', content: 'Saved: Rent' });
});

test('a new row travels with its line, so the app can offer Undo; the reply check still sees plain text', async () => {
  const a = await fake('A', [{ deltas: [call('save', {})] }, say('Logged.')]);
  const row = { table: 'expenses', id: 'e1' } as const, seen: unknown[] = [];
  const r = await ask([a.p], async () => ({ text: 'Saved', did: 'Expense added: tea', row }), 2000, (_, d) => { seen.push(...d.did); return null; });
  assert.deepEqual(r.meta.did, [{ text: 'Expense added: tea', ...row }]);
  assert.deepEqual(seen, ['Expense added: tea']);
});

test('a save is never repeated when the provider fails after it', async () => {
  const a = await fake('A', [{ deltas: [call('save', { t: 1 })] }, { status: 429 }]);
  const b = await fake('B', [{ deltas: [call('save', { t: 1 })] }, say('Done.')]);
  let n = 0;
  const r = await ask([a.p, b.p], async () => { n++; return { text: 'Saved', did: 'Saved it' }; });
  assert.equal(n, 1);
  assert.match(b.seen[0].messages[0].content, /These tool calls already ran[\s\S]*Saved/);
  assert.deepEqual(r.meta, { by: 'B', switched: ['A'], did: ['Saved it'] });
});

test('a reply cut off part-way is never shown; the next provider answers in full', async () => {
  const a = await fake('A', [{ deltas: [{ content: 'Walk 1,800 ' }], cut: true }]);
  const b = await fake('B', [say('Walk 1,800 more steps.')]);
  const r = await ask([a.p, b.p]);
  assert.equal(r.text, 'Walk 1,800 more steps.');
  assert.equal(r.meta.by, 'B');
});

const claims = (r: string, d: { did: string[] }) => (/logged/i.test(r) && !d.did.length ? { fix: 'FIX', note: 'Nothing was saved.' } : null);
test('a false "logged" is corrected before it is shown', async () => {
  const a = await fake('A', [say('Logged!'), { deltas: [call('save', {})] }, say('Logged now.')]);
  const r = await ask([a.p], async () => ({ text: 'Saved', did: 'Expense added' }), 2000, claims);
  assert.equal(r.text, 'Logged now.');
  assert.equal(a.seen[1].messages.at(-1).content, 'FIX');
  assert.deepEqual(r.meta, { by: 'A', switched: [], did: ['Expense added'] });
});
test('a model that keeps claiming it gets replaced, or the user gets a plain message instead', async () => {
  const lies = () => fake('A', [say('Logged!'), say('Logged!')]);
  const b = await fake('B', [say('I could not save it.')]);
  assert.equal((await ask([(await lies()).p, b.p], undefined, 2000, claims)).text, 'I could not save it.');
  const r = await ask([(await lies()).p], undefined, 2000, claims);
  assert.equal(r.text, 'Nothing was saved.');
  assert.equal(r.meta.by, null);
});

test('stops looking things up after four rounds and answers', async () => {
  const a = await fake('A', [1, 2, 3, 4].map((i): Script => ({ deltas: [call('look', { i })] })).concat(say('Enough.')));
  const r = await ask([a.p]);
  assert.equal(r.text, 'Enough.');
  assert.equal(a.seen[4].tool_choice, 'none');
});

test('bad arguments, unknown tools and a failing tool go back to the model as errors', async () => {
  const a = await fake('A', [{ deltas: [call('look', '{oops')] }, { deltas: [call('drop_table', {})] }, { deltas: [call('look', {})] }, say('Couldn’t do it.')]);
  const r = await ask([a.p], async () => { throw new Error('db down'); });
  assert.deepEqual(a.seen[3].messages.filter((m: any) => m.role === 'tool').map((m: any) => m.content.slice(0, 6)), ['Error:', 'Error:', 'Error:']);
  assert.equal(r.text, 'Couldn’t do it.');
  assert.deepEqual(r.meta.did, []);
});

test('a model that refuses tools is asked again without them', async () => {
  const a = await fake('A', [{ status: 400 }, say('Hello.')]);
  const r = await ask([a.p]);
  assert.equal(r.text, 'Hello.');
  assert.equal(a.seen[1].tools, undefined);
  assert.deepEqual(r.meta.switched, []);
});

test('words from before a lookup are dropped', async () => {
  const a = await fake('A', [{ deltas: [{ content: 'Let me check.' }, call('look', {})] }, say('You averaged 6.2 h.')]);
  assert.equal((await ask([a.p])).text, 'You averaged 6.2 h.');
});

test('a stalled provider is skipped, and a clear message shows when all fail', async () => {
  const a = await fake('A', [{ hang: true }]), b = await fake('B', [say('Here.')]);
  assert.equal((await ask([a.p, b.p], undefined, 100)).text, 'Here.');
  const c = await fake('C', [{ status: 429 }]);
  const r = await ask([c.p]);
  assert.match(r.text, /free limits are used up/);
  assert.equal(r.meta.by, null);
});
