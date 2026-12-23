import { summary, userDb } from '@/lib/coach';
import { dayFacts } from '@/lib/ai-facts';
import { admin } from '@/lib/push';
import { studyLines } from '@/lib/studyToday';
import { TRAINER } from '@/lib/trainer';
import { PROVIDERS } from '@/lib/ai';
import { agentStream, type Msg } from '@/lib/harness';
import { calendar, coachTools, memory, TOOLS } from '@/lib/coachTools';
import { checkReply, isLow, polish } from '@/lib/coachCheck';

// The coach: starts from the signed-in user's numbers for today, and looks up or saves the rest with tools (lib/coachTools).
// Data is read with the user's own token, so row-level security limits it to their rows.
// Free only: OpenAI-compatible chat APIs tried in order, so when one hits its free limit the next answers.
// Chat tries Gemini first: in the trainer eval it read the facts and the clock best. NVIDIA goes last: it skips its tools most often.
const rank = (name: string) => (name === 'Gemini' ? 0 : name === 'NVIDIA' ? 2 : 1);
const CHAT = [...PROVIDERS].sort((a, b) => rank(a.name) - rank(b.name));

const SYSTEM = TRAINER + `

You are chatting with them inside Climb, the app where they track their day (meals, steps, sleep, tasks, study) and their money. Their current numbers are in the next block; treat them as facts about this person. Use the facts to answer; don't recite them.

What good help looks like:
- Ground every suggestion in their numbers. Quote the specific figures (a category, an amount, a goal) so the advice is clearly about them, not generic.
- Saving: concrete actions tied to their actual categories, budgets and goals, with an amount and a time frame ("cut Food from ₹9,200 to ₹7,500 this month by ...").
- Investing: explain the general order most people should follow, and where they are in it: an emergency fund of 3 to 6 months of spending first, then paying off high-interest debt, then low-cost diversified long-term investing (broad index funds, retirement accounts), with safer short-term places for money needed within about 3 years. Tailor the kinds of accounts and products to their country. Their currency hints at it (₹ suggests India: EPF/PPF/NPS, index mutual funds through a SIP, fixed or recurring deposits, liquid funds; $ suggests the US: high-yield savings, 401(k)/IRA, index funds; £ the UK: ISAs, workplace pension). If unsure, ask where they live.
- Never pick individual stocks or coins, promise returns, or push anything speculative. Explain risk in plain words when you mention any investment.
- Say once, briefly, in the first reply that touches investing, that this is general guidance and not personal financial advice, and that for big decisions a registered adviser can help. Don't repeat it every message.
- If monthly income is not set, say what you can from spending alone and suggest adding income in Settings for sharper advice.

Your tools:
- The facts below cover today and this month's money. For anything else (past days, trends, later tasks, single expenses, foods, courses) look it up before you answer. Never guess a number and never say you can't see it without trying.
- Save something only when they ask for it. If the day or the amount is unclear, ask one short question instead. Take dates from the Dates line.
- Say something is saved only after the tool says "Saved" or "Remembered". If it returns an error, say plainly that it wasn't saved and why.
- When they share a lasting fact about themselves (an injury, an exam date, a food they hate), remember it. Use what you remember without announcing it.
- To change a task's time use change_task, never a second task. Task reminders ring on their phone at the task's time when notifications are on in Settings.
- You can't tick tasks, log meals or study, edit or delete expenses, or change goals, budgets, locks or bedtime. If they ask, say so and send them to the app. No favours.
- Don't mention tools or lookups. Just answer.

How to write:
- Under 80 words unless they ask for a plan or detail.
- Plain text. Use "- " bullets for lists. No headings, tables, bold or other markdown.
- Use their currency symbol for all amounts.`;

// Goes last, after the facts: the smaller free models follow what they read last.
const LAST = `

Before you answer:
- If their last message says they are tired, sick, injured, sad or stressed: be kind, in two to four sentences, with no numbers, targets, roast or Telugu. If it's a lasting injury or illness, remember it first. If they also ask for something, answer that too, honestly: a kind no is still a no.
- Otherwise answer only what they asked. Bring up another part of their day only if they asked how they are doing.`;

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
  // Free providers only: the app must never cost money.
  if (!PROVIDERS.length) return bad('The coach isn’t set up yet: add a free AI_API_KEY from console.groq.com to the server’s environment.', 503);

  // Who's asking, before reading anything they sent.
  const db = userDb(token);
  const { data: user } = await db.auth.getUser(token);
  if (!user?.user) return bad('Sign in again', 401);
  if (limited(user.user.id)) return bad('That’s a lot of questions at once. Give it a minute.', 429);

  // Validate the conversation: alternating turns, starting and ending with the user, sensible sizes.
  let body: { messages?: (Msg & { did?: unknown })[]; tzOffset?: number };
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

  const [money, today, known, profile] = await Promise.all([
    summary(db, tz), studyLines(admin(), user.user.id).then((s) => dayFacts(db, tz, s)).catch(() => null),
    memory(db).catch(() => ''), db.from('profiles').select('currency').single(), // no memory is better than no answer
  ]);
  if (!money) return bad('Couldn’t read your numbers. Try again.', 502);
  const question = messages.at(-1)!.content;
  // What earlier replies in this chat really saved, so "make it 8pm" or "is that saved?" isn't answered from their wording.
  const did = messages.flatMap((m) => (m.role === 'assistant' && Array.isArray(m.did) ? m.did : [])).filter((d): d is string => typeof d === 'string').slice(-20).map((d) => d.slice(0, 300));
  const chat = (did.length ? '\n\nDone earlier in this chat, already saved unless it says they undid it:\n' + did.map((d) => '- ' + d).join('\n') : '')
    + (isLow(messages) ? '\n\nThey have told you in this chat that they are having a hard time. Stay soft: no roast, no scolding, no Telugu phrases.' : '');
  const facts = money + '\n\nToday so far:\n' + (today ?? 'Nothing logged today yet.') + '\n' + calendar(tz) + known + chat + LAST;

  const headers = { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' };
  const clean = messages.map(({ role, content }) => ({ role, content })); // only what the APIs accept
  return new Response(agentStream({
    providers: CHAT, system: SYSTEM + '\n\n' + facts, messages: clean, tools: TOOLS, run: coachTools(db, tz, profile.data?.currency ?? '', question),
    check: (reply, { used, did, results }) => checkReply(question, reply, { used, did, source: facts + results }), polish: (reply) => polish(reply, clean),
    log: (attempts, answeredBy) => db.from('coach_runs').insert({ attempts, answered_by: answeredBy }).then(({ error }) => { if (error) console.error('coach log failed', error.message); }),
  }), { headers });
}
