'use client';
import { openEdit } from '@/components/Edit';
import { useState } from 'react';
import { webLink } from '@/lib/parse';
import { act, supabase, toast, useRows, type Course, type Resource } from '@/lib/db';
import { Chips, Empty, Field, Loading, PageHead, btnCls, inputCls } from '@/components/ui';

const TYPES = ['All', 'Video', 'Article', 'Notes', 'Code'] as const;
const ICON: Record<Resource['kind'], string> = {
  Video: 'M4 6h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM18 10l4-2v8l-4-2',
  Article: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7',
  Notes: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
  Code: 'M8 8l-4 4 4 4M16 8l4 4-4 4M13 6l-2 12',
};

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

export default function Library() {
  const items = useRows<Resource>('resources', { order: 'created_at' });
  const courses = useRows<Course>('courses', { order: 'created_at' });
  const [type, setType] = useState<(typeof TYPES)[number]>('All');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ title: '', url: '', kind: 'Article' as Resource['kind'], course_id: '', camp: '' });
  if (!items || !courses) return <Loading />;

  const name = (id: string | null) => courses.find((c) => c.id === id)?.title;
  const ql = q.trim().toLowerCase();
  const list = items.filter((r) => (type === 'All' || r.kind === type) && (!ql || `${r.title} ${r.url ?? ''} ${name(r.course_id) ?? ''}`.toLowerCase().includes(ql)));
  const todo = items.filter((r) => !r.done).length;
  const nextUp = list.find((r) => !r.done);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const url = form.url.trim() && webLink(form.url);
    if (url === null) return toast('That doesn’t look like a link.');
    const ok = await act(supabase.from('resources').insert({
      title: form.title.trim(), url: url || null, kind: form.kind, course_id: form.course_id || null, camp: form.course_id && form.camp ? +form.camp : null, // a camp only means something inside a course
    }), 'Saved to Library');
    if (ok) { setForm({ ...form, title: '', url: '' }); setAdding(false); }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHead back="/learn" title="Library" sub={`${items.length} saved. ${todo} still to go through.`}
        right={<button onClick={() => setAdding(!adding)} aria-expanded={adding} className={btnCls + ' !min-h-11'}>{adding ? 'Close' : 'Add'}</button>} />

      {adding && (
        <form onSubmit={add} className="fade mt-4 grid gap-3 rounded-3xl bg-card p-4">
          <Field label="Title"><input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputCls} /></Field>
          <Field label="Link (optional)"><input inputMode="url" autoCapitalize="off" autoCorrect="off" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://" className={inputCls} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type">
              <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Resource['kind'] })} className={inputCls}>
                {TYPES.slice(1).map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="Course">
              <select value={form.course_id} onChange={(e) => setForm({ ...form, course_id: e.target.value })} className={inputCls}>
                <option value="">None</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            </Field>
          </div>
          {form.course_id && <Field label="Camp (optional)"><input type="number" min={1} max={50} inputMode="numeric" value={form.camp} onChange={(e) => setForm({ ...form, camp: e.target.value })} className={inputCls} /></Field>}
          <button className={btnCls} disabled={!form.title.trim()}>Save</button>
        </form>
      )}

      <label htmlFor="lib-q" className="sr-only">Search resources</label>
      <input id="lib-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search links, videos, notes" className={inputCls + ' mt-4 !rounded-full'} />
      <div className="mt-3"><Chips options={TYPES} value={type} onChange={setType} label="Filter by type" names={{ Video: 'Videos', Article: 'Articles' }} /></div>

      {list.length === 0 ? <Empty>{items.length ? 'Nothing matches. Try another word.' : 'Save the videos, articles and notes you study from.'}</Empty> : (
        <ul className="mt-3">
          {list.map((r) => (
            <li key={r.id} data-lamp={r === nextUp ? '' : undefined} data-say={r.done ? `${r.title} is done. Keep it for revision.` : `${r.title} is still to go through. ${r.kind === 'Video' ? 'Watch it' : 'Read it'} in your next focus session.`} className="flex min-h-16 items-center gap-3 border-t border-rule">
              <span className={`flex size-10 flex-none items-center justify-center rounded-xl ${r.done ? 'bg-sky' : 'bg-summit-soft'}`}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--color-granite)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICON[r.kind]} /></svg>
              </span>
              <div className="min-w-0 flex-1 py-2">
                {r.url ? <a href={r.url} target="_blank" rel="noreferrer" className={`-my-2 block truncate py-2 font-bold ${r.done ? 'text-ink3' : ''}`}>{r.title}</a> : <b className={`block truncate ${r.done ? 'text-ink3' : ''}`}>{r.title}</b>}
                <span className="block truncate text-[13px] text-ink3">{[name(r.course_id), name(r.course_id) && r.camp && `camp ${r.camp}`, r.url && host(r.url)].filter(Boolean).join(', ') || r.kind}</span>
              </div>
              <button onClick={() => act(supabase.from('resources').update({ done: !r.done }).eq('id', r.id))} aria-pressed={r.done} aria-label={`${r.done ? 'Mark as to do' : 'Mark as done'}: ${r.title}`}
                className={`press min-h-11 flex-none rounded-full border-[1.5px] px-3.5 text-[13px] font-bold ${r.done ? 'border-granite bg-granite text-snow' : 'border-line'}`}>{r.done ? 'Done' : 'To do'}</button>
              <button onClick={() => openEdit({ resource: r })} aria-label={`Edit ${r.title}`} className="min-h-11 flex-none px-2.5 text-sm text-ink3 underline">Edit</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
