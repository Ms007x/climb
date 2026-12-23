// Rules the coach's replies must pass before they're shown, and the tone for this chat. Pure, so it runs under `node --test`.
// Small free models say "logged" or "removed" without doing it, invent past numbers, and lean on the same catchphrase.
import type { Msg, Problem } from './harness.ts';

/** What really happened for this question: tools used, what was saved, and every fact the model was given. */
export type Done = { used: string[]; did: string[]; source: string };

const QUESTION = /^(how|what|which|when|where|why|who|did|do|does|is|was|are|were|show|tell)\b/i;
const ASKS = /\?|^(how|what|which|when|where|why|who|did|do|does|am|is|are|was|were|show|tell|list|compare)\b|\b(ela|entha|enni|emi|edi|enti|eppudu)\b/i;
// Past days only: today, this month's money and what to do tomorrow are answered from the facts.
const PAST = /\b(yesterday|ago|(last|past|previous) (\d+ |few )?(days?|nights?|weeks?|months?)|(this|ee) week|(last|on) (mon|tues|wednes|thurs|fri|satur|sun)day|ninna|monna)\b/i;
// A model's private notes, or talk about its tools, sent as if it were the reply.
const LEAK = /\b(the user (says|said|is|asks|asked|wants)|draft(ing)? (reply|response)|check (word count|constraints)|word count|system prompt|instructions? says?|let's check the rules|(a|any|the|no) tools? (to|for|that))\b/i;
const TASKS = /\b(pending|overdue|open tasks|(all|my) (open )?tasks|to-?do)\b/i;
const SAVE = /^(please |pls |can you |could you |hey |ok |and )*(remind|add|log|save|note|remember|set)\b|\bremind me\b|\bgurt?h?u (chey|pett)\w*|\b(spent|paid|bought|saved)\b.*\d|\d.*\b(spent|paid|bought|saved)\b/i;
const CHANGE = /\b(change|move|shift|reschedule|postpone|update|edit|lower|raise|extend|set)\b.*\b(it|that|this|reminder|task|goals?|bedtime|target|limit|budget|time|expense|amount)\b|\bmake (it|that|this|my|step|the)\b.*\d|\b(mark|tick)\b.*\b(done|off|complete)|\b(fix|correct) (it|that|this)\b|\bmarchu\b/i;
const REMOVE = /\b(delete|remove|cancel|forget|undo)\b|\btee?i?s[ei]y\w*/i;
const DENIES = /\b(not|don[’']t|haven[’']t|nothing|no such|couldn|didn|wasn|won[’']t|can[’']t|cannot|unable)/i;
const CLAIMS = /\b(saved|logged|added|noted|recorded|remembered|set|removed|deleted|cancelled|changed|moved|updated)\b/i;

// The trainer's fixed phrases. Real questions end in "?" too, so these are taken out before looking for one.
const PHRASES = ['Enti ra idi', 'Lechi nadu', 'Excuses vaddu', 'Inka entha sepu', 'Super ra', 'Padukko ra', 'Phone pakkana pettu', 'Repu chuddam', 'Chala bagundi', 'Ardham ayyinda'];
const phrase = (p: string) => new RegExp(`(?<=^|[.!?:]\\s+|\\n)${p}[.!?]+[ \\t]*`, 'gi'); // only where it's a sentence of its own

/** They asked for something to be done and it wasn't: the reply must say so, ask back, or send them to the app. */
function hidesNoAction(reply: string) {
  const sentences = PHRASES.reduce((s, p) => s.replace(phrase(p), ''), reply).split(/(?<=[.!?])\s+/), asks = (x: string) => x.trim().endsWith('?');
  const said = sentences.filter((x) => !asks(x)).join(' ');
  return !DENIES.test(said) && (CLAIMS.test(said) || (!sentences.some(asks) && !/\b(yourself|in the app)\b/i.test(said)));
}

const nutrition = (s: string) => [...s.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(?:kcal|calories|g(?:rams)?(?: of)? protein)/gi)].map((m) => Math.round(+m[1].replace(/,/g, '')));

export function checkReply(question: string, reply: string, done: Done): Problem | null {
  const q = question.trim(), removing = REMOVE.test(q), acting = !QUESTION.test(q) && (removing || SAVE.test(q) || CHANGE.test(q));
  if (LEAK.test(reply)) return { fix: 'Check failed: that was your own notes or talk about tools, not a reply. If they asked for something you have a tool for, call it. Then send only the words meant for them.', note: 'I couldn’t put a proper answer together just now. Try again in a minute.' };
  if (acting && !(removing ? done.did.some((d) => /removed|forgotten/i.test(d)) : done.did.length) && hidesNoAction(reply)
    && !(done.used.length && /\balready\b/i.test(reply))) // "you already have it" is true only when a tool said so
    return { fix: 'Check failed: they asked you to do something and no tool did it. Call the right tool now. If there is no tool for it or it was refused, say plainly that it is not done, or ask for what is missing.', note: `I couldn’t do that just now. Nothing was ${removing ? 'removed' : 'saved or changed'}. Try again in a minute.` };
  if (!acting && ASKS.test(q)) {
    if (TASKS.test(q) && !done.used.includes('get_tasks')) return { fix: 'Check failed: look at their full task list with get_tasks, then answer from it.', note: 'I couldn’t get your full task list just now. It’s in Tasks, or try again in a minute.' };
    if (PAST.test(q) && !LOW.test(q) && !done.used.length) return { fix: `Check failed: this is about past days and you did not look it up. Look up only what this needs, then answer it from the result: "${q.slice(0, 300)}"`, note: 'I couldn’t check your logged data for that just now. Try again in a minute.' };
  }
  if (done.used.includes('get_foods') || done.used.includes('meal_total')) {
    const known = new Set([...(done.source + ' ' + q).matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => Math.round(+m[0].replace(/,/g, ''))));
    if (nutrition(reply).some((n) => !known.has(n))) return { fix: 'Check failed: a calorie or protein figure in your reply is not from the tools. Work out the meal with meal_total and use its numbers exactly.', note: 'I couldn’t work out the numbers for that meal just now. Try again in a minute.' };
  }
  return null;
}

/** "Is it saved?" is a question about an earlier save, not a request for another one. */
export const onlyAsking = (q: string) => /\?/.test(q) && /\b(is|was|did|has|have|are|were)\b.{0,60}\b(saved|added|logged|set|changed|removed)\b|\bor not\b/i.test(q);
export const wantsChange = (q: string) => CHANGE.test(q.replace(/\bset\b/gi, '')) && !/\bremind me\b|^\s*add\b/i.test(q); // "set a reminder" is a new one

/** Allergies, injuries and illness: only forgotten when they name it themselves. */
export const HEALTH = /\b(allerg\w*|intoleran\w*|injur\w*|sprain\w*|twist\w*|fractur\w*|surgery|asthma\w*|diabet\w*|medic\w*|tablets?|doctor|pregnan\w*|condition|disease|epilep\w*|heart|blood pressure|bp)\b/i;

const LOW = /\b(tired|exhausted|sick|ill|fever|unwell|injur\w*|hurts?|sprain\w*|twisted|swollen|sad|depress\w*|stress\w*|overwhelm\w*|anxious|lonely|failure|hopeless|worthless|crying|alasip\w*|jwaram|noppi|badha\w*)\b/i;
/** They said they're low in one of their last three messages, so the trainer stays soft. */
export const isLow = (messages: Msg[]) => messages.filter((m) => m.role === 'user').slice(-3).some((m) => LOW.test(m.content));

/** Takes out catchphrases used in the last two replies, and all of them while someone is low. */
export function polish(reply: string, messages: Msg[]) {
  const recent = messages.filter((m) => m.role === 'assistant').slice(-2).map((m) => m.content.toLowerCase()).join(' '), low = isLow(messages);
  const out = PHRASES.filter((p) => low || recent.includes(p.toLowerCase())).reduce((s, p) => s.replace(phrase(p), ''), reply).trim();
  return out || reply;
}
