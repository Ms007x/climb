'use client';
import { useEffect, useRef, useState } from 'react';
import { supabase, toast } from '@/lib/db';
import { ClimberHead } from '@/components/Climber';
import { PageHead, btnCls } from '@/components/ui';

type Msg = { role: 'user' | 'assistant'; content: string; via?: string }; // via: which AI answered, shown under the reply
const META = '\u001e'; // the server ends each reply with this, then a JSON note on who answered

// The chat survives leaving the page (and the app). Signing out clears it (lib/db clearCache).
const KEY = 'climb:coach';
const saved = (): Msg[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };

const STARTERS = ['How did I do today?', 'Who are you?', 'How can I save more this month?', 'Where should I invest my savings?'];

export default function Coach() {
  const [msgs, setMsgs] = useState<Msg[]>(saved);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  // Braces matter: newer browsers return a Promise from scrollIntoView, and React would call it as a cleanup.
  // Instant while a reply streams in: a smooth scroll restarted on every word judders on iPhone.
  useEffect(() => { end.current?.scrollIntoView({ behavior: busy ? 'auto' : 'smooth', block: 'end' }); }, [msgs]); // eslint-disable-line react-hooks/exhaustive-deps -- scroll on new text only
  // Save only finished turns, so a reply cut off by leaving mid-answer isn't kept half-written.
  useEffect(() => { if (!busy) try { msgs.length ? localStorage.setItem(KEY, JSON.stringify(msgs.slice(-40))) : localStorage.removeItem(KEY); } catch {} }, [msgs, busy]);

  async function ask(q: string) {
    q = q.trim();
    if (!q || busy) return;
    const convo: Msg[] = [...msgs, { role: 'user', content: q }];
    setMsgs([...convo, { role: 'assistant', content: '' }]);
    setText(''); setBusy(true);
    // Some models add **bold** despite the prompt; the chat shows plain text.
  const put = (content: string) => setMsgs([...convo, { role: 'assistant', content: content.replace(/\*\*/g, '') }]);
    try {
      const { data } = await supabase.auth.getSession();
      const res = await fetch('/api/coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session?.access_token },
        // Last 4 exchanges plus the question: an odd count, so it starts with the user (the server requires that), and fewer tokens.
        body: JSON.stringify({ messages: convo.slice(-9).map(({ role, content }) => ({ role, content })), tzOffset: new Date().getTimezoneOffset() }),
      });
      if (!res.ok || !res.body) { put(await res.text() || 'The coach couldn’t answer. Try again.'); return; }
      const reader = res.body.getReader(), dec = new TextDecoder();
      let out = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        out += dec.decode(value, { stream: true });
        put(out.split(META)[0]);
      }
      const [reply, meta] = out.split(META);
      if (meta) try {
        const { by, switched } = JSON.parse(meta) as { by: string | null; switched: string[] };
        const via = by && (switched.length ? `${switched.join(', ')} couldn’t answer, so ${by} did` : `Answered by ${by}`);
        if (via) setMsgs([...convo, { role: 'assistant', content: reply.replace(/\*\*/g, ''), via }]);
      } catch { /* note missing or cut: the reply still shows */ }
      out = reply;
      if (!out.trim()) put('The coach went quiet. Try asking again.');
    } catch {
      put(navigator.onLine ? 'The coach couldn’t be reached. Try again.' : 'The coach needs a connection. Try again when you’re back online.');
    } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col">
      <PageHead back="/money" title="Coach" sub="Your AI training instructor. Strict, and roasts you in Tinglish when you slip. Ask about your day, food, tasks or money."
        right={msgs.length > 0 && !busy ? <button onClick={() => { const was = msgs; setMsgs([]); toast('Chat cleared', () => { setMsgs(was); toast('Undone'); }); }} className="press min-h-11 flex-none rounded-full border-[1.5px] border-line px-4 text-sm font-bold">Clear chat</button> : undefined} />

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
          <li key={i} className="fade max-w-[85%] self-end rounded-2xl rounded-br-sm bg-granite px-4 py-2.5 text-[15px] text-snow">{m.content}</li>
        ) : (
          <li key={i} className="fade flex max-w-[92%] items-start gap-2.5">
            <span className="mt-1 flex-none"><ClimberHead size={28} /></span>
            <p className="rounded-2xl rounded-tl-sm bg-card px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap">
              {m.content || <span className="breathe inline-block text-ink3">Thinking it over…</span>}
              {m.via && <span className="mt-1.5 block text-xs text-ink3">{m.via}</span>}
            </p>
          </li>
        ))}
      </ol>
      <div ref={end} />

      <form onSubmit={(e) => { e.preventDefault(); ask(text); }}
        className="sticky bottom-[calc(84px+env(safe-area-inset-bottom))] z-20 -mx-5 mt-5 flex gap-2 bg-snow px-5 py-2 shadow-[0_40px_0_0_var(--color-snow)] md:bottom-4 md:mx-0 md:px-0 md:shadow-none">
        <label htmlFor="coach-q" className="sr-only">Ask the coach</label>
        <input id="coach-q" value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} autoComplete="off"
          placeholder="Ask your trainer anything" className="h-12 min-w-0 flex-1 rounded-full border-[1.5px] border-line bg-card px-4" />
        <button disabled={busy || !text.trim()} className={btnCls + ' flex-none'}>{busy ? 'Thinking…' : 'Ask'}</button>
      </form>
      <p className="mt-1 text-center text-xs text-ink3">General guidance, not personal financial advice.</p>
    </div>
  );
}
