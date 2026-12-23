'use client';
import { useEffect, useRef, useState } from 'react';
import { supabase, takeBack, toast } from '@/lib/db';
import { api } from '@/lib/native';
import type { Did } from '@/lib/harness'; // types only: the harness itself stays on the server
import { ClimberHead } from '@/components/Climber';
import { PageHead, btnCls } from '@/components/ui';

type Msg = { role: 'user' | 'assistant'; content: string; via?: string; did?: Did[]; err?: boolean }; // via: which AI answered; did: what was really saved. Both shown under the reply
const CUT = 'You left before this answer arrived. If you asked for something to be saved, check it’s there before asking again.';
const META = '\u001e'; // the server ends each reply with this, then a JSON note on who answered

// The chat survives leaving the page (and the app). Signing out clears it (lib/db clearCache).
const KEY = 'climb:coach';
const saved = (): Msg[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };

// Mark a saved row as undone (or back again) in every message that lists it.
const marked = (msgs: Msg[], id: string, undone: boolean) => msgs.map((m) => (m.did ? { ...m, did: m.did.map((d) => (typeof d !== 'string' && d.id === id ? { ...d, undone } : d)) } : m));

const STARTERS = ['How did I do today?', 'Who are you?', 'How can I save more this month?', 'How was my last week?'];

export default function Coach() {
  const [msgs, setMsgs] = useState<Msg[]>(saved);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  // To the very end of the page: the input bar comes after the last message, so the reply always lands above it.
  // (scrollIntoView left it behind the bar on iPhone.) Instant while waiting; smooth scrolling judders there.
  const last = msgs.at(-1);
  useEffect(() => { if (msgs.length) window.scrollTo({ top: document.documentElement.scrollHeight, behavior: busy ? 'auto' : 'smooth' }); }, [msgs.length, last?.content, last?.did?.length, last?.via]); // eslint-disable-line react-hooks/exhaustive-deps -- scroll on new text only, not when a line is undone
  // Save only finished turns, so a reply cut off by leaving mid-answer isn't kept half-written.
  useEffect(() => { if (!busy) try { msgs.length ? localStorage.setItem(KEY, JSON.stringify(msgs.slice(-40))) : localStorage.removeItem(KEY); } catch {} }, [msgs, busy]);

  // One tap at a time per row. The mark goes to the saved chat too, so it holds when they have already left this page.
  const undoing = useRef(new Set<string>());
  async function undo(d: Exclude<Did, string>) {
    if (undoing.current.has(d.id)) return;
    undoing.current.add(d.id);
    try {
      await takeBack(d.table, d.id, (gone) => {
        try { localStorage.setItem(KEY, JSON.stringify(marked(saved(), d.id, gone))); } catch {}
        setMsgs((ms) => marked(ms, d.id, gone));
      });
    } finally { undoing.current.delete(d.id); }
  }

  async function ask(q: string) {
    q = q.trim();
    if (!q || busy) return;
    const heard = msgs.filter((m, i) => !m.err && !msgs[i + 1]?.err); // error messages, and the questions they answer, aren't part of the talk
    const convo: Msg[] = [...msgs, { role: 'user', content: q }];
    setMsgs([...convo, { role: 'assistant', content: '' }]);
    setText(''); setBusy(true);
    // Closing the app now must not lose the question: what they asked for may already be saved.
    try { localStorage.setItem(KEY, JSON.stringify([...convo, { role: 'assistant', content: CUT, err: true }].slice(-40))); } catch {}
    // Some models add **bold** despite the prompt; the chat shows plain text.
    // Only the last message changes: an Undo tapped while the coach is thinking must not be overwritten.
    const put = (content: string, more: Partial<Msg> = {}) => setMsgs((ms) => [...ms.slice(0, -1), { role: 'assistant', content: content.replace(/\*\*/g, ''), ...more }]);
    try {
      const { data } = await supabase.auth.getSession();
      const res = await api('/api/coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session?.access_token },
        // Last 4 exchanges plus the question: an odd count, so it starts with the user (the server requires that), and fewer tokens.
        body: JSON.stringify({ messages: [...heard, convo.at(-1)!].slice(-9).map(({ role, content, did }) => ({ role, content, did: did?.map((d) => (typeof d === 'string' ? d : d.text + (d.undone ? ' (they undid this: it is no longer saved)' : ''))) })), tzOffset: new Date().getTimezoneOffset() }),
      });
      if (!res.ok || !res.body) { const why = (await res.text()).trim(); put(why && !why.startsWith('<') ? why : 'The coach couldn’t answer. Try again.', { err: true }); return; }
      const reader = res.body.getReader(), dec = new TextDecoder();
      let out = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        out += dec.decode(value, { stream: true });
        if (!out.trimStart().startsWith('<')) put(out.split(META)[0]);
      }
      const [reply, meta] = out.split(META);
      if (!meta && reply.trim().startsWith('<')) { put('The coach couldn’t answer. Try again.', { err: true }); return; } // a Wi-Fi login page, not him
      if (meta) try {
        const { by, switched, did } = JSON.parse(meta) as { by: string | null; switched: string[]; did: Did[] };
        const via = by && (switched.length ? `${switched.join(', ')} couldn’t answer, so ${by} did` : `Answered by ${by}`);
        if (via || did.length) put(reply, { ...(via && { via }), did });
        else put(reply, { err: true }); // nobody answered: this is the app's own message
      } catch { /* note missing or cut: the reply still shows */ }
      out = reply;
      if (!out.trim()) put('The coach went quiet. Try asking again.', { err: true });
    } catch {
      put(navigator.onLine ? 'The coach couldn’t be reached. Try again.' : 'The coach needs a connection. Try again when you’re back online.', { err: true });
    } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col">
      <PageHead back="/money" title="Coach" sub="Your AI training instructor. Strict, and roasts you in Tinglish when you slip. Ask about any day, or tell him to add a task or an expense."
        right={msgs.length > 0 && !busy ? <button onClick={() => { const was = msgs; setMsgs([]); toast('Chat cleared', () => { setMsgs((ms) => [...was, ...ms]); toast('Undone'); }); }} className="press min-h-11 flex-none rounded-full border-[1.5px] border-line px-4 text-sm font-bold">Clear chat</button> : undefined} />

      {msgs.length === 0 && (
        <div className="mt-5">
          <div className="flex items-end gap-3">
            <ClimberHead size={40} />
            <p className="rounded-2xl rounded-bl-sm bg-card px-4 py-3 text-[15px]">Nee numbers anni chusa. Ask me anything, or start with one of these.</p>
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {STARTERS.map((s) => <button key={s} onClick={() => ask(s)} className="press min-h-12 rounded-2xl border-[1.5px] border-line bg-card px-4 py-2 text-left text-[15px] font-bold">{s}</button>)}
          </div>
        </div>
      )}

      <ol aria-live="polite" className="mt-5 flex flex-col gap-3">
        {msgs.map((m, i) => m.role === 'user' ? (
          <li key={i} className="fade max-w-[85%] self-end [overflow-wrap:anywhere] rounded-2xl rounded-br-sm bg-granite px-4 py-2.5 text-[15px] text-snow">{m.content}</li>
        ) : (
          <li key={i} className="fade flex max-w-[92%] items-start gap-2.5">
            <span className="mt-1 flex-none"><ClimberHead size={28} /></span>
            <p className="min-w-0 rounded-2xl rounded-tl-sm bg-card [overflow-wrap:anywhere] px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap">
              {m.content || <span className="breathe inline-block text-ink3">Thinking it over…</span>}
              {m.did?.map((d, j) => typeof d === 'string' ? <span key={j} className="mt-1.5 block text-sm font-bold">✓ {d}</span> : (
                <span key={j} className="mt-1.5 flex items-center justify-between gap-3 text-sm font-bold">
                  <span className={`min-w-0 break-words ${d.undone ? 'text-ink3 line-through' : ''}`}>✓ {d.text}</span>
                  {d.undone ? <span className="flex-none font-normal text-ink3">Undone</span>
                    : <button onClick={() => undo(d)} aria-label={`Undo: ${d.text}`} className="press min-h-11 flex-none px-2 text-ink2 underline">Undo</button>}
                </span>
              ))}
              {m.via && <span className="mt-1.5 block text-xs text-ink3">{m.via}</span>}
            </p>
          </li>
        ))}
      </ol>

      <form onSubmit={(e) => { e.preventDefault(); ask(text); }}
        className="sticky bottom-[calc(55px+max(10px,env(safe-area-inset-bottom)))] z-20 -mx-5 mt-5 flex gap-2 bg-snow px-5 py-2 md:bottom-4 md:mx-0 md:px-0">
        <label htmlFor="coach-q" className="sr-only">Ask the coach</label>
        <input id="coach-q" value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} autoComplete="off"
          placeholder="Ask your trainer anything" className="h-12 min-w-0 flex-1 rounded-full border-[1.5px] border-line bg-card px-4" />
        <button disabled={busy || !text.trim()} className={btnCls + ' flex-none'}>{busy ? 'Thinking…' : 'Ask'}</button>
      </form>
    </div>
  );
}
