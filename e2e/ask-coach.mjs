// Chats with the coach as a made-up user with two weeks of data. Local database only; needs the app on :3000 (or BASE).
// Run: node --env-file=.env.local e2e/ask-coach.mjs <command>
// new <persona> | ask <persona> "message" | clear <persona> (new chat, same account) | truth <persona>
import { createClient } from '@supabase/supabase-js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
const E = process.env, [cmd, who, text] = process.argv.slice(2);
if (!/127\.0\.0\.1|localhost/.test(E.NEXT_PUBLIC_SUPABASE_URL)) throw new Error('local database only');
if (!/^[a-z]+$/.test(who ?? '')) throw new Error('persona: lower-case letters only');
const file = join(tmpdir(), `climb-qa-${who}.json`), opt = { auth: { persistSession: false } };
const svc = createClient(E.NEXT_PUBLIC_SUPABASE_URL, E.SUPABASE_SERVICE_ROLE_KEY, opt);
const must = (r) => { if (r.error) throw r.error; return r.data; };
const now = Date.now(), H = 36e5, D = 24 * H, day = (n) => new Date(now + 5.5 * H - n * D).toISOString().slice(0, 10);
const at = (n, hm) => new Date(Date.parse(`${day(n)}T${hm}:00Z`) - 5.5 * H).toISOString();
if (cmd === 'new') {
  const c = createClient(E.NEXT_PUBLIC_SUPABASE_URL, E.NEXT_PUBLIC_SUPABASE_ANON_KEY, opt), email = `qa-${who}-${now}@example.com`;
  const id = must(await c.auth.signUp({ email, password: 'rope-up-123' })).user.id;
  must(await svc.from('profiles').update({ currency: '₹', time_zone: 'Asia/Kolkata', monthly_income: 60000, saving_target: 10000, step_goal: 8000 }).eq('id', id));
  const own = (rows) => rows.map((r) => ({ user_id: id, ...r }));
  must(await svc.from('health_days').insert(own([9100, 4200, 11240, 3800, 6050, 8200, 5100, 2900, 7000, 6400, 10100, 4800, 5600, 7300].map((steps, i) => ({ day: day(i + 1), steps, sleep_min: [400, 290, 430, 380, 465, 350, 410, 300, 420, 445, 390, 360, 480, 405][i] })))));
  must(await svc.from('expenses').insert(own([['Swiggy biryani', 420, 'Food', 2], ['Swiggy dosa', 180, 'Food', 5], ['Petrol', 900, 'Transport', 4], ['Netflix', 649, 'Fun', 8], ['Rent', 15000, 'Bills', 18], ['Groceries', 2350, 'Food', 9], ['Swiggy pizza', 560, 'Food', 13]].map(([what, amount, category, n]) => ({ what, amount, category, spent_at: at(n, '13:00') })))));
  must(await svc.from('tasks').insert(own([{ title: 'Submit tax form', due_at: at(-5, '15:00') }, { title: 'Call the dentist', due_at: at(-1, '11:00') }, { title: 'Return library book', due_at: at(3, '18:00') }, { title: 'Pay phone bill', due_at: at(4, '18:00'), done_at: at(4, '12:00') }].map((t) => ({ done_at: null, ...t })))));
  must(await svc.from('study_sessions').insert(own([[1, 45], [2, 30], [4, 90], [8, 60]].map(([n, minutes]) => ({ minutes, topic: 'Operating Systems', started_at: at(n, '20:00') })))));
  must(await svc.from('weights').insert(own([[12, 82.4], [6, 81.9], [1, 81.3]].map(([n, kg]) => ({ kg, at: at(n, '07:00') })))));
  const cid = must(await svc.from('courses').insert({ user_id: id, title: 'Operating Systems' }).select('id'))[0].id;
  must(await svc.from('lessons').insert(own([['Processes', true], ['Threads', true], ['Scheduling', false], ['Deadlocks', false]].map(([title, done]) => ({ course_id: cid, title, done })))));
  must(await svc.from('foods').insert(own([{ name: 'Roti', kcal_100: 297, protein_100: 9.8, piece_g: 40 }, { name: 'Paneer', kcal_100: 296, protein_100: 18 }, { name: 'Boiled egg', kcal_100: 155, protein_100: 13, piece_g: 50 }])));
  writeFileSync(file, JSON.stringify({ email, id, msgs: [] })); console.log('created', email);
} else {
  const u = JSON.parse(readFileSync(file, 'utf8'));
  if (cmd === 'clear') { u.msgs = []; writeFileSync(file, JSON.stringify(u)); console.log('new chat'); }
  else if (cmd === 'ask') {
    const c = createClient(E.NEXT_PUBLIC_SUPABASE_URL, E.NEXT_PUBLIC_SUPABASE_ANON_KEY, opt), token = must(await c.auth.signInWithPassword({ email: u.email, password: 'rope-up-123' })).session.access_token;
    u.msgs.push({ role: 'user', content: text }); const t = Date.now();
    const res = await fetch((E.BASE || 'http://localhost:3000') + '/api/coach', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify({ messages: u.msgs.slice(-9).map((m) => ({ ...m, did: m.did?.map((d) => d.text ?? d) })), tzOffset: -330 }), signal: AbortSignal.timeout(110000) });
    const [reply, meta] = (await res.text()).split('\u001e');
    if (res.ok && reply.trim()) u.msgs.push({ role: 'assistant', content: reply, did: JSON.parse(meta ?? '{}').did }); else u.msgs.pop();
    writeFileSync(file, JSON.stringify(u));
    console.log(`HTTP ${res.status} ${((Date.now() - t) / 1000).toFixed(1)}s\nREPLY: ${reply}\nSERVER NOTE: ${meta ?? 'none'}`);
  } else if (cmd === 'truth') {
    const q = (t, cols, order) => svc.from(t).select(cols).eq('user_id', u.id).order(order).then(must);
    const o = { now_ist: new Date(now + 5.5 * H).toISOString().slice(0, 16), health_days: await q('health_days', 'day,steps,sleep_min', 'day'), expenses: await q('expenses', 'what,amount,category,spent_at', 'spent_at'), tasks: await q('tasks', 'title,due_at,remind_at,done_at', 'due_at'), study: await q('study_sessions', 'minutes,started_at', 'started_at'), weights: await q('weights', 'kg,at', 'at'), lessons: await q('lessons', 'title,done', 'created_at'), foods: await q('foods', 'name,kcal_100,protein_100,piece_g', 'name'), meals: await q('meals', 'kind,status,eaten_at', 'eaten_at'), memory: await q('ai_notes', 'key,body', 'key'), failed_ai_tries: (await q('coach_runs', 'attempts', 'at')).flatMap((r) => r.attempts).filter((a) => !a.ok).map((a) => `${a.provider}: ${a.status ?? ''} ${a.reason?.slice(0, 90)}`) };
    for (const [k, v] of Object.entries(o)) console.log(k + ':', Array.isArray(v) ? '\n  ' + v.map((x) => JSON.stringify(x)).join('\n  ') : v);
    console.log('(timestamps are UTC; IST is +5:30)');
  }
}
