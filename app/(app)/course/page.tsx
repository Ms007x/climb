'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { act, deleteLesson, supabase, toast, useRows, type Course, type Lesson, type Resource } from '@/lib/db';
import { Card, Empty, Loading, PageHead, Tick, btnCls, btnGhost, inputCls } from '@/components/ui';
import { ClimberHead } from '@/components/Climber';
import { openEdit } from '@/components/Edit';
import { webLink } from '@/lib/parse';
import { StudyCard, useStudyStatus } from '@/components/Study';

export default function CoursePath() {
  const id = useSearchParams().get('id') ?? '';
  const router = useRouter();
  const courses = useRows<Course>('courses');
  const lessons = useRows<Lesson>('lessons', { order: 'created_at' });
  const resources = useRows<Resource>('resources', { order: 'created_at' });
  const [picked, setPicked] = useState<number | null>(null);
  const [status, reloadStatus] = useStudyStatus();
  const [title, setTitle] = useState('');
  const [link, setLink] = useState({ url: '', title: '' });
  if (!courses || !lessons || !resources) return <Loading />;
  const course = courses.find((c) => c.id === id);
  if (!course) return <Empty>That course is gone. <Link href="/learn" className="font-bold underline">Back to Learn</Link></Empty>;

  const ls = lessons.filter((l) => l.course_id === id);
  const camps = Math.max(course.camps ?? 1, ...ls.map((l) => l.camp)); // saved count, or more if lessons sit higher
  const campDone = (c: number) => { const x = ls.filter((l) => l.camp === c); return x.length > 0 && x.every((l) => l.done); };
  const current = Array.from({ length: camps }, (_, i) => i + 1).find((c) => !campDone(c)) ?? camps;
  const camp = picked && picked <= camps ? picked : current; // a picked camp can vanish when its last lesson moves
  const inCamp = ls.filter((l) => l.camp === camp);
  // This camp's links, then the ones for the whole course (no camp). One saved to a camp that doesn't exist (yet) shows everywhere, so it isn't lost.
  const pack = resources.filter((r) => r.course_id === id && (r.camp === camp || r.camp == null || r.camp > camps)).sort((a, b) => (a.camp == null ? 1 : 0) - (b.camp == null ? 1 : 0));
  const done = ls.filter((l) => l.done).length;
  const nextLesson = inCamp.find((l) => !l.done);

  // Trail from base (bottom) to summit (top), zig-zagging.
  const H = Math.max(220, camps * 70), pts = Array.from({ length: camps }, (_, i) => ({ x: i % 2 ? 250 : 80, y: H - 30 - (i * (H - 60)) / Math.max(camps - 1, 1) }));
  if (camps === 1) pts[0] = { x: 165, y: H / 2 };

  async function addLesson(e: React.FormEvent) {
    e.preventDefault();
    if (title.trim() && (await act(supabase.from('lessons').insert({ course_id: id, camp, title: title.trim() })))) setTitle('');
  }
  const setCamps = (n: number, done: string) => act(supabase.from('courses').update({ camps: n }).eq('id', id), done,
    () => supabase.from('courses').update({ camps: course!.camps }).eq('id', id));
  async function addLink(e: React.FormEvent) {
    e.preventDefault();
    const url = webLink(link.url);
    if (!url) return toast('That doesn’t look like a link.');
    const host = new URL(url).hostname.replace(/^www\./, '');
    const kind = /youtube|youtu\.be|vimeo/i.test(host) ? 'Video' : /github|gitlab|codepen|replit/i.test(host) ? 'Code' : 'Article';
    if (await act(supabase.from('resources').insert({ title: link.title.trim() || host, url, kind, course_id: id, camp }), 'Link added')) setLink({ url: '', title: '' });
  }
  async function remove() {
    if (!confirm(`Delete ${course!.title} and its lessons? Study minutes stay.`)) return;
    // Remember what the delete takes with it (lessons) or unlinks (sessions, resources), so Undo can put it all back.
    const c = course!, kept = ls, res = resources!.filter((r) => r.course_id === id).map((r) => r.id);
    const ses = !navigator.onLine ? [] : ((await supabase.from('study_sessions').select('id').eq('course_id', id)).data ?? []).map((x) => x.id);
    // The course comes back with its daily plan off until its lessons are in: hand-ticked lessons would be refused otherwise.
    const rest = async () => {
      const steps = [() => kept.length && supabase.from('lessons').insert(kept),
        () => c.per_day > 0 && supabase.from('courses').update({ per_day: c.per_day }).eq('id', c.id),
        () => res.length && supabase.from('resources').update({ course_id: c.id }).in('id', res),
        () => ses.length && supabase.from('study_sessions').update({ course_id: c.id }).in('id', ses)];
      for (const step of steps) { const q = step(); if (q && !(await act(q))) return; }
    };
    if (await act(supabase.from('courses').delete().eq('id', id), 'Course deleted', () => supabase.from('courses').insert({ ...c, per_day: 0 }), rest)) router.replace('/learn');
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHead back="/learn" title={course.title} sub={`${done} of ${ls.length} lessons. Camp ${current} of ${camps}.`}
        right={<button onClick={() => openEdit({ course })} className={btnGhost + ' !min-h-11 flex-none !px-4 text-sm'}>Rename</button>} />
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <svg viewBox={`0 -24 330 ${H + 32}`} role="group" aria-label="Camps on this course" className="block w-full rounded-3xl bg-sky">
          {pts.slice(1).map((p, i) => (
            <path key={i} d={`M${pts[i].x} ${pts[i].y} L${p.x} ${p.y}`} stroke={i + 1 < current ? 'var(--color-granite)' : 'var(--color-ridge)'} strokeWidth="3" strokeDasharray={i + 1 < current ? undefined : '2 7'} strokeLinecap="round" />
          ))}
          {pts.map((p, i) => {
            const c = i + 1, isDone = campDone(c), sel = c === camp;
            return (
              <g key={c} role="button" tabIndex={0} aria-label={`Camp ${c}${isDone ? ', cleared' : ''}`} aria-pressed={sel} className="cursor-pointer outline-none"
                onClick={() => setPicked(c)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setPicked(c)}>
                <circle cx={p.x} cy={p.y} r="26" fill="transparent" />
                <path d={`M${p.x - 18} ${p.y + 12} L${p.x} ${p.y - 16} L${p.x + 18} ${p.y + 12}Z`} fill={isDone ? 'var(--color-granite)' : sel ? 'var(--color-summit)' : 'var(--color-snow)'} stroke="var(--color-granite)" strokeWidth="2" strokeLinejoin="round" />
                {sel && <circle cx={p.x} cy={p.y + 4} r="30" fill="none" stroke="var(--color-summit)" strokeWidth="2" strokeDasharray="3 4" />}
                <text x={p.x + (i % 2 ? -34 : 34)} y={p.y + 6} textAnchor={i % 2 ? 'end' : 'start'} fontSize="15" fontWeight="700" fill="var(--color-granite)">{c === camps && camps > 1 ? 'Summit' : c === 1 ? 'Base' : 'Camp ' + c}</text>
                {c === current && <g transform={`translate(${p.x - 12} ${p.y - 50})`}><g className="breathe"><circle cx="12" cy="14" r="9" fill="var(--color-skin)" /><path d="M3 13 A9 9 0 0 1 21 13 Z" fill="#46527A" /><circle cx="12" cy="3.5" r="2.6" fill="var(--color-summit)" /><circle cx="9" cy="15.5" r="1.2" fill="#141B2D" /><circle cx="15" cy="15.5" r="1.2" fill="#141B2D" /></g></g>}
              </g>
            );
          })}
        </svg>

        <div>
          <StudyCard course={course} lessons={ls} status={status} reload={reloadStatus} />
          <Card className="mt-3" label={`Camp ${camp}`}>
            <div className="flex items-center justify-between"><b className="text-[17px]">{camp === 1 ? 'Base camp' : camp === camps && camps > 1 ? 'Summit' : 'Camp ' + camp}</b>
              {camp === current && <span className="flex items-center gap-1 text-sm text-ink2"><ClimberHead size={18} />You’re here</span>}</div>
            {inCamp.length === 0 ? <Empty>No lessons at this camp yet.</Empty> : (
              <ul className="mt-1">
                {inCamp.map((l) => (
                  <li key={l.id} data-lamp={l === nextLesson ? '' : undefined}
                    data-say={l.done ? `${l.title} is done. Revise it in a few days so it sticks.` : l === nextLesson ? `${l.title} is next. Finish it and you're closer to ${camp === camps ? 'the summit' : 'camp ' + (camp + 1)}.` : `${l.title} comes after ${nextLesson?.title ?? 'this'}.`}
                    className="flex items-center gap-1 border-b border-sky last:border-0">
                    <Tick done={l.done} label={`${l.done ? 'Mark not done' : 'Mark done'}: ${l.title}`} onClick={() => (course.per_day > 0 && !l.done ? toast('Lessons on a daily plan finish by passing the quiz.') : act(supabase.from('lessons').update({ done: !l.done }).eq('id', l.id)))} />
                    <button onClick={() => openEdit({ lesson: l, camps })} aria-label={`Edit ${l.title}`} className={`min-h-11 min-w-0 flex-1 text-left ${l.done ? 'text-ink3 line-through' : ''}`}>{l.title}</button>
                    <button onClick={() => deleteLesson(l)} aria-label={`Delete ${l.title}`} className="min-h-11 px-2 text-sm text-ink3 underline">Delete</button>
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={addLesson} className="mt-3 flex gap-2">
              <label htmlFor="lesson" className="sr-only">New lesson at this camp</label>
              <input id="lesson" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a lesson here" className={inputCls} />
              <button className={btnCls + ' flex-none'} disabled={!title.trim()}>Add</button>
            </form>
          </Card>

          <Card className="mt-3" label="Links for this course">
            <div className="flex items-center justify-between"><b>Links</b><Link href="/library" className="inline-flex min-h-11 items-center text-sm font-bold underline">Library</Link></div>
            {pack.length === 0 ? <p className="mt-2 text-sm text-ink2">No links yet. Paste a video, article or repo below.</p> : (
              <ul className="mt-1">{pack.map((r) => (
                <li key={r.id} className="flex min-h-11 items-center gap-2 border-b border-sky last:border-0">
                  {r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate py-2.5 font-bold underline">{r.title}</a> : <span className="min-w-0 flex-1 truncate">{r.title}</span>}
                  <span className="flex-none text-sm text-ink2">{r.camp == null ? 'Whole course' : r.kind}{r.done ? ', done' : ''}</span>
                  <button onClick={() => act(supabase.from('resources').delete().eq('id', r.id), 'Link removed', () => supabase.from('resources').insert(r))} aria-label={`Remove ${r.title}`} className="min-h-11 flex-none px-1 text-sm text-ink3 underline">Remove</button>
                </li>))}</ul>
            )}
            <form onSubmit={addLink} className="mt-3 grid gap-2">
              <label htmlFor="link-url" className="sr-only">Link</label>
              <input id="link-url" inputMode="url" autoCapitalize="none" autoCorrect="off" value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })} placeholder="Paste a link (https://…)" className={inputCls} />
              <div className="flex gap-2">
                <label htmlFor="link-title" className="sr-only">Name (optional)</label>
                <input id="link-title" value={link.title} onChange={(e) => setLink({ ...link, title: e.target.value })} placeholder="Name (optional)" maxLength={500} className={inputCls} />
                <button className={btnCls + ' flex-none'} disabled={!link.url.trim()}>Add link</button>
              </div>
              <p className="text-[13px] text-ink2">Saved to camp {camp}, and to your Library.</p>
            </form>
          </Card>

          <div className="mt-3 flex flex-wrap gap-2">
            {camps < 50 && <button onClick={async () => { if (await setCamps(camps + 1, 'Camp added')) setPicked(camps + 1); }} className={btnGhost}>Add a camp</button>}
            {camps > 1 && !ls.some((l) => l.camp === camps) && !resources!.some((r) => r.course_id === id && r.camp === camps) &&
              <button onClick={() => setCamps(camps - 1, 'Empty camp removed')} className={btnGhost + ' !border-line text-ink2'}>Remove empty camp</button>}
            <button onClick={remove} className={btnGhost + ' !border-line text-ink2'}>Delete course</button>
          </div>
        </div>
      </div>
    </div>
  );
}
