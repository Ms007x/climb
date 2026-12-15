// Screenshots of every screen at iPhone size, filled with a realistic week of data, plus one
// overview image. Also fails on browser errors or sideways scrolling.
// Usage: node e2e/screens.mjs   (app on :3000, local Supabase running)
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { mkdirSync, readFileSync } from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:3000';
const OUT = new URL('./shots/screens/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const env = Object.fromEntries(readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));

// A user with a believable week: ₹, studying, tasks, money, food.
const email = `screens${Date.now()}@example.com`, password = 'rope-up-123';
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
const { data: su, error } = await db.auth.signUp({ email, password });
if (error) throw error;
const uid = su.user.id;
const now = new Date(), at = (dayOff, h, m = 0) => { const d = new Date(now); d.setDate(d.getDate() + dayOff); d.setHours(h, m, 0, 0); return d.toISOString(); };
const must = async (q) => { const { data, error } = await q; if (error) throw new Error(error.message); return data; };

await must(db.from('profiles').update({ currency: '₹', monthly_income: 60000, saving_target: 10000, daily_goal_min: 90 }).eq('id', uid));
const [os, dsa] = await must(db.from('courses').insert([{ title: 'Operating Systems' }, { title: 'Data Structures' }]).select());
await must(db.from('lessons').insert([
  { course_id: os.id, camp: 1, title: 'Processes', done: true }, { course_id: os.id, camp: 1, title: 'Threads', done: true },
  { course_id: os.id, camp: 2, title: 'Scheduling', done: true }, { course_id: os.id, camp: 2, title: 'Deadlocks', done: false },
  { course_id: os.id, camp: 3, title: 'Virtual memory', done: false }, { course_id: dsa.id, camp: 1, title: 'Arrays', done: true }, { course_id: dsa.id, camp: 1, title: 'Linked lists', done: false },
]));
await must(db.from('resources').insert([
  { course_id: os.id, camp: 2, title: 'CPU scheduling lecture', kind: 'Video', url: 'https://example.com/sched', done: false },
  { course_id: dsa.id, title: 'Big-O cheat sheet', kind: 'Notes', done: true },
]));
const sessions = [];
for (let d = -12; d <= 0; d++) if (d % 4 !== 3) sessions.push({ course_id: d % 2 ? os.id : dsa.id, topic: d % 2 ? 'Operating Systems' : 'Data Structures', minutes: 30 + ((d * 17) % 50 + 50) % 50, started_at: at(d, 7, 30) });
await must(db.from('study_sessions').insert(sessions));
await must(db.from('tasks').insert([
  { title: 'Submit OS assignment', area: 'Study', due_at: at(0, 18) },
  { title: 'Pay electricity bill', area: 'Money', due_at: at(-1, 12) },
  { title: 'Gym', area: 'Health', due_at: at(1, 7), repeat: 'daily' },
  { title: 'Call mom', area: 'Life' },
  { title: 'Revise deadlocks', area: 'Study', due_at: at(3, 20) },
  { title: 'Book train tickets', area: 'Life', due_at: at(0, 9), done_at: at(0, 9, 30) },
]));
await must(db.from('blocks').insert([
  { title: 'Deep work: OS', starts_at: at(0, 9), ends_at: at(0, 11) },
  { title: 'Gym', starts_at: at(0, 18), ends_at: at(0, 19) },
  { title: 'Reading', starts_at: at(1, 21), ends_at: at(1, 22) },
]));
await must(db.from('expenses').insert([
  { what: 'Rent', amount: 18000, category: 'Bills', spent_at: at(-10, 10) },
  { what: 'Groceries', amount: 2400, category: 'Food', spent_at: at(-3, 19) },
  { what: 'Swiggy', amount: 420, category: 'Food', spent_at: at(-1, 21) },
  { what: 'Metro card', amount: 500, category: 'Transport', spent_at: at(-2, 8) },
  { what: 'Movie', amount: 350, category: 'Fun', spent_at: at(-4, 20) },
  { what: 'Udemy course', amount: 499, category: 'Study', spent_at: at(0, 10) },
]));
await must(db.from('budgets').insert([{ category: 'Food', monthly: 8000 }, { category: 'Fun', monthly: 2000 }, { category: 'Transport', monthly: 1500 }]));
const [fund] = await must(db.from('savings_goals').insert([{ name: 'Emergency fund', target: 150000, due_date: '2027-12-31' }, { name: 'New laptop', target: 70000 }]).select());
await must(db.from('savings_deposits').insert([{ goal_id: fund.id, amount: 25000, created_at: at(-20, 10) }, { goal_id: fund.id, amount: 5000, created_at: at(-2, 10) }]));
await must(db.from('meals').insert([
  { kind: 'Breakfast', healthy: true, kcal: 420, protein: 22, note: 'poha, eggs', eaten_at: at(0, 8) },
  { kind: 'Lunch', healthy: true, kcal: 650, protein: 30, note: 'dal rice, salad', eaten_at: at(0, 13) },
]));
await must(db.from('water').insert([{ glasses: 3, logged_at: at(0, 9) }, { glasses: 2, logged_at: at(0, 14) }]));

// Browser: sign in, visit every screen.
const browser = await chromium.launch({ executablePath: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push('page error: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/503|WebSocket/.test(m.text()) && problems.push('console: ' + m.text()));
await page.goto(BASE + '/login');
await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password);
await page.getByRole('button', { name: 'Sign in' }).click();
await page.getByText(/climbed in/).first().waitFor();

const screens = [['today', '/'], ['plan', '/plan'], ['tasks', '/tasks'], ['learn', '/learn'], ['course', `/course?id=${os.id}`],
  ['focus', '/focus'], ['library', '/library'], ['money', '/money'], ['savings', '/savings'], ['coach', '/coach'],
  ['fuel', '/fuel'], ['trail-log', '/insights'], ['settings', '/settings']];
for (const [name, path] of screens) {
  await page.goto(BASE + path); await page.waitForLoadState('networkidle'); await page.waitForTimeout(700);
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  if (sideways) problems.push(`${name}: scrolls sideways`);
  await page.screenshot({ path: `${OUT}${name}.png`, fullPage: true });
  console.log('shot ', name);
}
// Quick-add sheet and an edit sheet, since they are screens people use every day.
await page.goto(BASE + '/'); await page.getByRole('button', { name: 'Add something' }).click();
await page.getByLabel('Type it the way you’d say it').fill('submit report tomorrow 5pm');
await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}quick-add.png` }); console.log('shot  quick-add');

// One overview image: every screen side by side, top part only.
const names = [...screens.map(([n]) => n), 'quick-add'];
const tiles = names.map((n) => `<figure><img src="data:image/png;base64,${readFileSync(OUT + n + '.png').toString('base64')}"><figcaption>${n}</figcaption></figure>`).join('');
const sheet = await ctx.newPage();
await sheet.setViewportSize({ width: 1400, height: 900 });
await sheet.setContent(`<style>body{margin:16px;font:600 15px system-ui;background:#ddd}main{display:grid;grid-template-columns:repeat(7,1fr);gap:14px}
  figure{margin:0}img{width:100%;height:340px;object-fit:cover;object-position:top;border-radius:12px;background:#fff}figcaption{text-align:center;padding:4px}</style><main>${tiles}</main>`);
await sheet.waitForTimeout(800);
await sheet.screenshot({ path: `${OUT}overview.png`, fullPage: true });
await browser.close();

console.log(problems.length ? '\nPROBLEMS:\n' + problems.join('\n') : '\nno browser errors, nothing scrolls sideways');
console.log('screenshots in', OUT);
process.exit(problems.length ? 1 : 0);
