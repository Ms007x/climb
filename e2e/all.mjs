// Uses every screen and control in Climb. Fails on any wrong result or browser error.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:3000';
const OUT = new URL('./shots/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const errors = [], fails = [];
const browser = await chromium.launch({ executablePath: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.setDefaultTimeout(8000);
page.on('dialog', (d) => d.accept());
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !(offline && /fetch|ERR_|WebSocket/.test(m.text())) && !/503 \(Service Unavailable\)/.test(m.text()) && !(offline && /409 \(Conflict\)/.test(m.text())) && errors.push('console: ' + m.text()));
let offline = false;

const step = async (name, fn) => {
  try { await fn(); console.log('ok   ', name); }
  catch (e) { fails.push(name); console.log('FAIL ', name, '\n      ', e.message.split('\n')[0]); await page.screenshot({ path: OUT + 'fail-' + name.replace(/\W+/g, '-') + '.png' }).catch(() => {}); }
};
const go = async (p) => { await page.goto(BASE + p); await page.waitForTimeout(400); };
const see = (t, o) => page.getByText(t, o).first().waitFor();
const gone = (t, o) => page.getByText(t, o).first().waitFor({ state: 'detached' });
const btn = (n, o) => page.getByRole('button', { name: n, ...o });
const toastUndo = async () => { await btn('Undo', { exact: true }).click(); await see('Undone'); };
const add = async (text, kind) => {
  await btn('Add something').click();
  await page.getByLabel('Type it the way you’d say it').fill(text);
  await btn('Save ' + kind).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
};

await step('sign up', async () => {
  await go('/');
  await page.waitForURL(/\/login\/?$/);
  await btn(/create an account/i).click();
  await page.getByLabel('Email').fill(`all${Date.now()}@example.com`);
  await page.getByLabel('Password').fill('rope-up-123');
  await btn('Create account').click();
  await see(/climbed in/);
});

await step('learn: add course', async () => {
  await go('/learn');
  await page.getByPlaceholder(/New course/).fill('Operating Systems');
  await btn('Add', { exact: true }).click();
  await see('Operating Systems', { exact: true });
});

await step('course: lessons, camps, undo', async () => {
  await page.getByRole('link', { name: /Operating Systems/ }).click();
  await page.getByPlaceholder('Add a lesson here').fill('Processes');
  await btn('Add', { exact: true }).click();
  await see('Processes');
  await btn('Mark done: Processes').click();
  await see('1 of 1 lessons', { exact: false });
  await btn('Add a camp').click();
  await page.getByPlaceholder('Add a lesson here').fill('Scheduling');
  await btn('Add', { exact: true }).click();
  await see('Scheduling');
  await btn('Delete Scheduling').click();
  await gone('Scheduling', { exact: true });
  await toastUndo();
  await see('Scheduling');
  // Edit a lesson: rename it and move it back to base camp.
  await btn('Edit Scheduling').click();
  await page.getByRole('dialog').getByLabel('Lesson').fill('CPU scheduling');
  await page.getByRole('dialog').getByLabel('Camp').selectOption('1');
  await btn('Save lesson').click(); await see('Lesson saved');
  await page.getByRole('button', { name: 'Camp 1' }).click({ force: true }); await see('CPU scheduling'); // force: the climber on the current camp is animated
  // Rename the course, then Undo puts the old name back.
  await btn('Rename').click();
  await page.getByLabel('Course name').fill('OS deep dive');
  await btn('Save name').click(); await page.getByRole('heading', { name: 'OS deep dive' }).waitFor();
  await toastUndo(); await page.getByRole('heading', { name: 'Operating Systems' }).waitFor();
  // Add a link for this course (no https typed), then remove it.
  await page.getByPlaceholder(/Paste a link/).fill('youtube.com/watch?v=os101');
  await btn('Add link').click(); await see('Link added');
  await page.getByRole('link', { name: 'youtube.com' }).waitFor();
  await btn('Remove youtube.com').click(); await gone('youtube.com', { exact: true });
});

await step('library: add, filter, search, done, delete', async () => {
  await go('/library');
  await btn('Add', { exact: true }).click();
  await page.getByLabel('Title').fill('OS lecture 1');
  await page.getByLabel('Link (optional)').fill('youtube.com/watch?v=x');
  await page.getByRole('combobox', { name: /^Type/ }).selectOption('Video');
  await page.getByLabel('Course').selectOption({ label: 'Operating Systems' });
  await page.getByLabel('Camp (optional)').fill('1');
  await btn('Save', { exact: true }).click();
  await see('OS lecture 1');
  await btn('Articles').click(); await gone('OS lecture 1');
  await btn('Videos').click(); await see('OS lecture 1');
  await page.getByLabel('Search resources').fill('nothing-like-this'); await see('Nothing matches');
  await page.getByLabel('Search resources').fill('lecture'); await see('OS lecture 1');
  await btn(/Mark as done: OS lecture 1/).click(); await btn(/Mark as to do: OS lecture 1/).waitFor();
  await go('/course?id=' + 'x'); await see('That course is gone');
  await go('/library');
  // Edit: rename it and change its type; Delete lives in the edit sheet, with Undo.
  await btn('Edit OS lecture 1').click();
  await page.getByRole('dialog').getByLabel('Title').fill('OS lecture one');
  await page.getByRole('dialog').getByLabel('Type').selectOption('Notes');
  await btn('Save', { exact: true }).click(); await see('OS lecture one');
  await btn('Notes').click(); await see('OS lecture one');
  await btn('Edit OS lecture one').click(); await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await gone('OS lecture one'); await toastUndo(); await see('OS lecture one');
});

await step('quick add: all seven kinds', async () => {
  await go('/savings');
  await btn('New goal').click();
  await page.getByLabel('What for').fill('New laptop');
  await page.getByLabel(/Target/).fill('800');
  await btn('Add goal').click();
  await see('New laptop');
  await go('/');
  await add('study operating systems 45m', 'study');
  await add('submit report tomorrow 5pm', 'task');
  await add('call mom', 'task');
  await add('reading 11pm-11:30pm', 'block');
  await add('lunch 12.50', 'expense');
  await add('dinner pizza 800 kcal 30g protein', 'meal');
  await add('2 glasses water', 'water');
  await add('save 20 laptop', 'saving');
  await see('45 m', { exact: true }).catch(() => see(/45 m/));
});

await step('today: tick and edit a task', async () => {
  await go('/');
  await btn('Edit Call mom').click();
  await page.getByLabel('Task', { exact: true }).fill('Call mom back');
  await btn('Save task').click();
  await see('Task saved');
  await btn('Mark done: Call mom back').click();
  await gone('Call mom back');
});

await step('tasks: views, edit, delete + undo', async () => {
  await go('/tasks');
  await btn('Done', { exact: true }).click(); await see('Call mom back');
  await btn('Someday').click();
  await btn('Coming up').click(); await see('Submit report');
  await btn('Edit Submit report').click();
  await page.getByLabel('Reminder').selectOption({ label: '1 day before' });
  await btn('Save task').click(); await see('Task saved');
  await btn('Delete Submit report').click(); await gone('Submit report');
  await toastUndo(); await see('Submit report');
});

await step('plan: weeks, picked day block, edit, remove + undo', async () => {
  await go('/plan');
  for (let i = 0; i < 6; i++) await btn('Previous week').click();
  for (let i = 0; i < 6; i++) await btn('Next week').click();
  const days = page.getByRole('group', { name: 'Hours blocked per day' }).getByRole('button');
  const today = (new Date().getDay() + 6) % 7, other = today === 6 ? 5 : today + 1;
  await days.nth(other).click();
  await btn('Add block').click();
  await page.getByLabel('Type it the way you’d say it').fill('gym 6-7');
  await btn('Save block').click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await see('18:00 to 19:00');
  await btn('Edit Gym').click();
  await page.getByLabel('To').fill('19:30');
  await btn('Save block').click(); await see('18:00 to 19:30');
  await btn('Remove Gym').click(); await gone('18:00 to 19:30');
  await toastUndo(); await see('18:00 to 19:30');
  await days.nth(today).click(); await see('Reading');
});

await step('focus: start, pause, resume, finish', async () => {
  await go('/focus');
  await page.getByLabel('Course').selectOption({ label: 'Operating Systems' });
  await page.getByLabel('What are you working on?').fill('Deadlocks');
  await btn('Start climbing').click();
  await page.waitForTimeout(1200);
  await btn('Take a breather').click();
  await btn('Back on the wall').click();
  await btn(/Finish and log 1 min/).click();
  await see('+1 m. Nice climb.');
  await btn('Start climbing').click(); await page.waitForTimeout(300);
  await btn('Discard').click(); await btn('Start climbing').waitFor();
});

await step('learn: recent sessions delete + undo', async () => {
  await go('/learn');
  await see('Deadlocks');
  await btn(/Delete Deadlocks/).click(); await gone('Deadlocks');
  await toastUndo(); await see('Deadlocks');
});

await step('money: budget, delete + undo', async () => {
  await go('/money');
  await page.locator('li', { hasText: /^Food/ }).getByRole('button').first().click();
  await page.getByLabel('Monthly budget for Food').fill('300');
  await page.getByLabel('Monthly budget for Food').press('Enter');
  await see('Budget updated');
  await see(/left for/);
  await btn('Delete Lunch').click(); await gone('Lunch', { exact: true });
  await toastUndo(); await see('Lunch', { exact: true });
});

await step('savings: deposits, undo, remove', async () => {
  await go('/savings');
  await btn(/to the month only/).click(); await toastUndo();
  // New accounts are in rupees, where one tap puts away ₹500.
  await btn(/Add ₹500 to New laptop/).click(); await see('₹520 of ₹800');
  await btn(/Remove ₹500 deposit/).first().click(); await see('₹20 of ₹800');
});

await step('fuel: plan, meal slots, extras, water', async () => {
  await go('/fuel');
  await see('Today’s plan'); await see('Meal 1', { exact: true }); await see('Meal 2', { exact: true });
  await see(/pizza · 800 kcal/); // a quick-added meal counts as extra
  await see('2 of 8');
  await btn('Add a glass').click(); await see('3 of 8');
  await btn('Remove one').click(); await see('2 of 8');
  await btn('Remove one').click(); await see('1 of 8');
  // Slow saves: a second tap on Remove one must not take the day below zero.
  await page.route('**/rest/v1/water**', async (r) => { await new Promise((ok) => setTimeout(ok, 500)); await r.continue(); });
  await btn('Remove one').click(); await btn('Remove one').click(); await see('0 of 8'); await page.waitForTimeout(1200);
  await page.unroute('**/rest/v1/water**');
  await btn('Add a glass').click(); await see('1 of 8'); await btn('Add a glass').click(); await see('2 of 8');
  await btn(/type the numbers yourself/).click(); await page.getByRole('dialog').waitFor();
  await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
});


await step('settings: goals with decimals, currency', async () => {
  await go('/settings');
  await page.getByLabel('Study minutes a day').fill('45.6');
  await page.getByLabel('Glasses of water a day').fill('0');
  if (await page.getByLabel('Glasses of water a day').evaluate((el) => el.checkValidity())) throw new Error('a water goal of 0 should be refused');
  await page.getByLabel('Glasses of water a day').fill('8');
  await page.getByLabel('Currency').selectOption('₹');
  await btn('Save goals').click(); await see('Goals saved');
  await go('/'); await see('of 46 min'); await see(/₹/);
  await go('/savings'); await btn(/\+₹500 to the month only/).waitFor();
});

await step('repeat: tick a daily task rolls it forward, untick takes it back', async () => {
  await go('/');
  await add('water plants every day 8pm', 'task');
  await go('/tasks'); await btn('Coming up').click().catch(() => {});
  await btn('Today', { exact: true }).click();
  const row = page.locator('li', { hasText: 'Water plants' });
  // After 8 pm the first one is tomorrow, so it starts in Coming up instead of Today.
  const start = (await row.count()) ? 'Today' : 'Coming up';
  if (start === 'Coming up') await btn('Coming up').click();
  await see(/every day/);
  await btn('Mark done: Water plants').first().click();
  await btn('Coming up').click(); await see('Water plants');   // the next one, made by the database
  await btn('Done', { exact: true }).click();
  await btn('Mark not done: Water plants').click();
  await btn('Coming up').click(); await page.waitForTimeout(800);
  await btn(start, { exact: true }).click(); await see('Water plants');
  const n = await row.count();
  if (n !== 1) throw new Error(`expected 1 Water plants in ${start} after untick, found ${n} (next one not removed?)`);
});

await step('edit an expense and a goal', async () => {
  await go('/money');
  await btn('Edit Lunch').click();
  await page.getByLabel('Amount').fill('15');
  await page.getByRole('dialog').getByLabel('Category').selectOption('Fun');
  await btn('Save expense').click(); await see('Expense saved');
  await see('Fun, ', { exact: false });
  await go('/savings');
  await btn('Edit New laptop').click();
  await page.getByLabel('What for').fill('Gaming laptop');
  await page.getByLabel('Target').fill('1000');
  await btn('Save goal').click(); await see('Gaming laptop'); await see(/of ₹1,000/);
});

await step('coach: page, starters, clear message without a key', async () => {
  await go('/money'); await page.getByRole('link', { name: 'Ask the coach' }).click();
  await see('Ask me anything');
  await btn('How can I save more this month?').click();
  // With a key the coach answers for real; without one it explains how to set it up.
  await btn('Ask', { exact: true }).waitFor({ timeout: 60000 });
  await page.locator('ol li').nth(1).filter({ hasText: /\w{3}/ }).waitFor();
  await page.waitForTimeout(800); // the last scroll is smooth
  const hidden = await page.evaluate(() => [...document.querySelectorAll('ol[aria-live] > li')].at(-1).getBoundingClientRect().bottom - document.querySelector('#coach-q').form.getBoundingClientRect().top);
  if (hidden > 0) throw new Error(`the newest reply is ${Math.round(hidden)} px behind the input bar`);
  await page.getByRole('textbox', { name: 'Ask the coach' }).fill('and investing?'); await btn('Ask', { exact: true }).waitFor();
  // The chat is still there after leaving; Clear chat empties it, and Undo brings it back.
  await go('/money'); await go('/coach'); await see('How can I save more this month?');
  await btn('Clear chat').click(); await see('Ask me anything');
  await toastUndo(); await see('How can I save more this month?');
  await btn('Clear chat').click(); await see('Ask me anything');
});

await step('coach: undo what he saved, once, also after a reload', async () => {
  await go('/'); await add('chai 41', 'expense'); await add('chai 41', 'expense');
  const [res] = await Promise.all([page.waitForResponse((r) => r.url().includes('/rest/v1/expenses') && r.request().method() === 'GET' && r.ok()), go('/money')]);
  const chais = () => page.getByRole('button', { name: 'Edit Chai' });
  await chais().nth(1).waitFor();
  const id = (await res.json()).filter((x) => x.what === 'Chai').at(-1).id;
  // A scripted reply, so no AI is used; the row it names is real. The first message is how older chats were saved.
  await page.route('**/api/coach', (r) => r.fulfill({ contentType: 'text/plain; charset=utf-8', body: 'Logged.\u001e' + JSON.stringify({ by: 'Test', switched: [], did: [{ text: 'Expense added: Chai, ₹41 (Food)', table: 'expenses', id }, 'Remembered: likes chai'] }) }));
  await page.evaluate(() => localStorage.setItem('climb:coach', JSON.stringify([{ role: 'user', content: 'old one' }, { role: 'assistant', content: 'Done.', did: ['Task added: Old style'] }])));
  await go('/coach'); await see('✓ Task added: Old style');
  await page.getByRole('textbox', { name: 'Ask the coach' }).fill('chai 41'); await btn('Ask', { exact: true }).click();
  const undo = btn(/^Undo: Expense added: Chai/);
  await undo.waitFor(); await page.reload(); await undo.waitFor();
  if ((await btn(/^Undo: /).count()) !== 1) throw new Error('Undo is only for rows the coach added');
  await undo.dblclick(); await see('Expense removed'); await undo.waitFor({ state: 'detached' });
  await toastUndo(); await undo.waitFor(); // put back, so it can be undone again
  await undo.click(); await undo.waitFor({ state: 'detached' });
  await page.reload(); await see('✓ Expense added: Chai'); await page.waitForTimeout(300);
  if (await undo.count()) throw new Error('Undo was offered again after a reload');
  await go('/money'); await chais().first().waitFor();
  if ((await chais().count()) !== 1) throw new Error('expected exactly one Chai left, found ' + (await chais().count()));
  await page.unroute('**/api/coach');
  await go('/coach'); await btn('Clear chat').click();
});

await step('edit everything: session, meal, deposit, camps', async () => {
  await go('/learn'); await btn(/^Edit Deadlocks/).click();
  await page.getByRole('dialog').getByLabel('Minutes').fill('50');
  await btn('Save session').click(); await see('Session saved'); await see('50 m', { exact: true });
  await go('/fuel'); await btn(/^Edit extra/).first().click();
  await page.getByRole('dialog').getByLabel('Calories').fill('650');
  await page.getByRole('dialog').getByLabel('What you ate').fill('dal rice');
  await btn('Save meal').click(); await see('Meal saved'); await see(/dal rice · 650 kcal/);
  await go('/savings'); await btn('Other amount', { exact: true }).click();
  await page.getByRole('dialog').getByLabel(/^Amount/).fill('1234.5');
  await btn('Put away', { exact: true }).click(); await see(/Put away ₹1,234\.5/);
  await btn(/Edit ₹1,234\.50 deposit/).click();
  await page.getByRole('dialog').getByLabel(/^Amount/).fill('1000');
  await btn('Save deposit').click(); await see('Deposit saved');
  await go('/learn'); await page.getByRole('link', { name: /Operating Systems/ }).click();
  await btn('Add a camp').click(); await see('Camp added');
  const camps = () => page.locator('svg g[role=button]').count(), n = await camps();
  await page.reload(); await page.getByText('Add a camp').waitFor();
  if ((await camps()) !== n) throw new Error('the empty camp vanished on reload');
  await btn('Remove empty camp').click(); await see('Empty camp removed');
});

await step('offline write is saved and synced later', async () => {
  await go('/');
  offline = true; await ctx.setOffline(true);
  await add('offline errand', 'task');
  await see('Saved on this device');
  await ctx.setOffline(false); offline = false;
  await see(/Synced 1 offline change/);
  await go('/tasks'); await btn('Someday').click(); await see('Offline errand');
});

await step('offline: changes survive a reload, and a sync cut short repeats nothing', async () => {
  await go('/fuel'); const glasses = async () => +(await page.getByText(/^\d+ of 8$/).first().innerText()).split(' ')[0], had = await glasses();
  await go('/savings'); await page.evaluate(() => navigator.serviceWorker.ready); await go('/fuel'); await go('/savings');
  offline = true; await ctx.setOffline(true);
  await btn('New goal').click(); await page.getByLabel('What for').fill('Cycle'); await page.getByLabel(/^Target/).fill('900'); await btn('Add goal').click();
  await btn('Add ₹500 to Cycle').click(); await see('₹500 of ₹900');
  await btn('Edit Cycle').click(); await page.getByRole('dialog').getByLabel('Target').fill('1200'); await btn('Save goal').click(); await see('₹500 of ₹1,200');
  await page.reload(); await see('₹500 of ₹1,200'); // still there with no connection
  await page.goto(BASE + '/fuel'); for (let i = 0; i < 3; i++) { await btn('Add a glass').click(); await page.waitForFunction((n) => JSON.parse(localStorage.getItem('climb:queue')).length === n, 4 + i); }
  // Back online with slow answers, and closed half-way: what already arrived must not be sent as new rows.
  await page.route('**/rest/v1/**', async (r) => { if (r.request().method() === 'GET') return r.continue(); const res = await r.fetch(); await new Promise((ok) => setTimeout(ok, 400)); await r.fulfill({ response: res }).catch(() => {}); });
  await ctx.setOffline(false); await page.waitForTimeout(1500); await page.reload(); await page.waitForTimeout(400); await page.reload();
  await page.waitForFunction(() => !localStorage.getItem('climb:queue'), null, { timeout: 20000 });
  offline = false; await page.unroute('**/rest/v1/**');
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('climb:rows:')).forEach((k) => localStorage.removeItem(k)));
  await go('/fuel'); await see(`${had + 3} of 8`); await go('/savings'); await see('₹500 of ₹1,200');
});

await step('offline: an expired sign-in, a server that is down and a new day lose nothing', async () => {
  const waiting = () => page.evaluate(() => JSON.parse(localStorage.getItem('climb:queue') ?? '[]').length);
  const expire = () => page.evaluate(() => { const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x)), s = JSON.parse(localStorage.getItem(k)); s.expires_at = 1; localStorage.setItem(k, JSON.stringify(s)); });
  await go('/tasks'); offline = true; await ctx.setOffline(true);
  await add('kept errand', 'task'); await expire();
  await page.reload(); await page.getByText(/^Kept errand$/i).or(btn('Someday')).first().waitFor({ timeout: 6000 }); // opens, no 25 s wait and no login screen
  if ((await waiting()) !== 1) throw new Error('the change was dropped');
  await page.route('**/rest/v1/**', (r) => r.fulfill({ status: 503, body: 'Service Unavailable' })); await ctx.setOffline(false);
  for (let i = 0; i < 6; i++) { await add('during outage ' + i, 'task'); await page.waitForTimeout(150); }
  if ((await waiting()) !== 7) throw new Error((await waiting()) + ' waiting, expected 7');
  await page.unroute('**/rest/v1/**'); await add('after outage', 'task');
  await page.waitForFunction(() => !localStorage.getItem('climb:queue'), null, { timeout: 20000 });
  // Saved, but the answer never arrives: kept, sent again, and never called a failure.
  let lostOne = false; const said = []; await page.exposeFunction('climbSaid', (t) => said.push(t)); await page.evaluate(() => addEventListener('climb:toast', (e) => climbSaid(e.detail.msg)));
  await page.route('**/rest/v1/tasks**', async (r) => { if (lostOne || r.request().method() !== 'POST') return r.continue(); lostOne = true; await r.fetch(); await r.abort(); });
  await add('reply lost', 'task'); await page.unroute('**/rest/v1/tasks**'); await add('next one', 'task');
  await page.waitForFunction(() => !localStorage.getItem('climb:queue'), null, { timeout: 20000 });
  offline = false; await page.reload(); await btn('Someday').click();
  if ((await page.getByRole('button', { name: /^Edit (Kept errand|During outage \d|After outage|Reply lost|Next one)/ }).count()) !== 10) throw new Error('not all 10 were saved, once each');
  if (said.some((t) => /couldn/.test(t))) throw new Error('a saved change was called a failure: ' + said.join(' | '));
});

await step('a double tap hits one row, and an edit to a deleted task says so', async () => {
  await go('/tasks'); await add('double one', 'task'); await add('double two', 'task'); await btn('Someday').click();
  const bins = page.getByRole('button', { name: /^Delete Double/ }); await bins.nth(1).waitFor();
  await bins.first().evaluate((el) => el.scrollIntoView({ block: 'center' })); await page.waitForTimeout(600); // the list may be long by now
  const box = await bins.first().boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.click(x, y); await page.waitForTimeout(250); await page.mouse.click(x, y); await page.waitForTimeout(700);
  if ((await bins.count()) !== 1) throw new Error((await bins.count()) + ' left, expected 1');
  // At the end of a long list the page also gets shorter and scrolls itself; three fast taps still take one row.
  for (let i = 0; i < 12; i++) await add('row ' + String.fromCharCode(97 + i), 'task');
  const rows = page.getByRole('button', { name: /^Delete / }); await page.waitForFunction(() => document.querySelectorAll('[aria-label^="Delete Row"]').length === 12);
  await page.evaluate(() => scrollTo(0, 1e6)); await page.waitForTimeout(700);
  // Undated tasks have no fixed order, so take a bin that is on screen (not one of the Doubles, used below).
  const spot = await page.evaluate(() => { const r = [...document.querySelectorAll('[aria-label^="Delete "]')].filter((e) => !/Double/.test(e.ariaLabel)).map((e) => e.getBoundingClientRect()).filter((q) => q.top > 250 && q.bottom < 640).at(-1); return [r.x + r.width / 2, r.y + r.height / 2]; });
  const had = await rows.count();
  for (let i = 0; i < 3; i++) { await page.mouse.click(...spot); await page.waitForTimeout(220); }
  await page.waitForTimeout(600); if ((await rows.count()) !== had - 1) throw new Error((await rows.count()) + ' rows left, expected ' + (had - 1));
  await btn(/^Edit Double/).click(); const other = await ctx.newPage(); await other.goto(BASE + '/tasks');
  await other.getByRole('button', { name: 'Someday' }).click(); await other.getByRole('button', { name: /^Delete Double/ }).click(); await other.getByText('Task deleted').waitFor(); await other.close();
  await page.getByRole('dialog').getByLabel('Task').fill('Too late'); await btn('Save task').click(); await see(/deleted somewhere else/); await page.getByRole('dialog').waitFor();
  await page.keyboard.press('Escape');
});

await step('taps count while a page is still sliding in, and a double tap on + keeps the text box ready', async () => {
  for (const wait of [150, 250, 350]) {
    await go('/'); await page.waitForTimeout(600); const nav = page.getByRole('navigation').last();
    const spot = async (name) => { const b = await nav.getByRole('link', { name }).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const plan = await spot('Plan'), learn = await spot('Learn');
    await page.mouse.click(...plan); await page.waitForTimeout(wait); await page.mouse.click(...learn);
    await page.waitForURL('**/learn', { timeout: 3000 });
  }
  const b = await btn('Add something').boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.waitForTimeout(600); await page.mouse.click(x, y); await page.waitForTimeout(250); await page.mouse.click(x, y); await page.waitForTimeout(300);
  await page.keyboard.type('study maths 20m'); if ((await page.getByLabel('Type it the way you’d say it').inputValue()) !== 'study maths 20m') throw new Error('typing went nowhere');
  await page.keyboard.press('Escape');
});

await step('today screen full', async () => { await go('/'); await page.waitForTimeout(800); await page.screenshot({ path: OUT + 'today.png', fullPage: true }); });

await step('no sideways scroll at 320/390/768/1024/1440', async () => {
  const bad = [];
  for (const w of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width: w, height: 900 });
    for (const p of ['/', '/plan', '/tasks', '/learn', '/focus', '/library', '/money', '/savings', '/fuel', '/settings', '/coach']) {
      await go(p);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (over > 0) bad.push(`${p}@${w}+${over}`);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  if (bad.length) throw new Error(bad.join(' '));
});

await step('offline reload shows saved data', async () => {
  await go('/tasks'); await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(800);
  offline = true; await ctx.setOffline(true);
  await page.reload(); await btn('Coming up').click(); await see('Submit report'); await see(/Offline\./);
  await ctx.setOffline(false); offline = false; await page.waitForTimeout(500);
});

await step('someone else signing in on another tab never gets, or sends, the first person’s changes', async () => {
  await go('/money'); const url = { u: await page.evaluate(() => localStorage.getItem('climb:user')) };
  let rest; await page.route('**/rest/v1/**', (r) => { rest ??= r.request().url().replace(/\/v1\/.*/, '/v1/expenses'); r.continue(); }); await page.reload(); await page.waitForTimeout(800); await page.unroute('**/rest/v1/**');
  const sent = []; let release; const held = new Promise((ok) => { release = ok; });
  await page.route('**/rest/v1/expenses**', async (r) => { if (r.request().method() !== 'POST') return r.continue(); sent.push(r.request().postDataJSON().what); await held; await r.fulfill({ status: 201, body: '' }); });
  // The first person's change hangs on its way; meanwhile the second person has signed in, with two of their own waiting.
  await page.evaluate(({ rest, u }) => { const p = (user, what) => ({ user, method: 'POST', url: rest, body: { id: crypto.randomUUID(), what, amount: 1, category: 'Other' } }); localStorage.setItem('climb:queue', JSON.stringify([p('other', 'B1'), p(u, 'A1'), p(u, 'A2'), p('other', 'B2')])); dispatchEvent(new Event('online')); }, { rest, u: url.u });
  for (let i = 0; i < 30 && !sent.length; i++) await page.waitForTimeout(100);
  await page.evaluate(() => localStorage.setItem('climb:user', 'other')); release(); await page.waitForTimeout(1200);
  const left = await page.evaluate(() => JSON.parse(localStorage.getItem('climb:queue') ?? '[]').map((p) => p.body.what).join());
  await page.unroute('**/rest/v1/expenses**'); await page.evaluate((u) => { localStorage.setItem('climb:user', u); localStorage.removeItem('climb:queue'); }, url.u); await page.reload();
  if (sent.join() !== 'A1' || left !== 'B1,A2,B2') throw new Error(`sent ${sent}, left ${left}`);
});

await step('sign out', async () => {
  // One change can't be sent (saved by an older version, so without an owner): it stays for this person and never reaches the next.
  await go('/settings'); await page.route('**/rest/v1/**', (r) => r.fulfill({ status: 503, body: 'Service Unavailable' }));
  const rest = page.waitForRequest(/\/rest\/v1\//); await page.reload(); const url = (await rest).url().replace(/\/v1\/.*/, '/v1/expenses');
  await page.evaluate((u) => localStorage.setItem('climb:queue', JSON.stringify([{ method: 'POST', url: u, body: { id: crypto.randomUUID(), what: 'Private thing', amount: 41, category: 'Other' } }])), url);
  await page.reload();
  await btn('Sign out').click(); await page.waitForURL(/\/login\/?$/); await page.unroute('**/rest/v1/**');
  const left = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('climb:rows:')).length);
  if (left) throw new Error(left + ' cached lists left after sign-out');
  await btn(/Create an account/).click(); await page.getByLabel('Email').fill(`e2e-next-${Date.now()}@example.com`); await page.getByLabel('Password').fill('rope-up-123'); await btn('Create account').click();
  await page.waitForURL(BASE + '/'); await go('/money'); await page.waitForTimeout(1500);
  if (await page.getByText('Private thing').count()) throw new Error('the next person sees it');
  const kept = await page.evaluate(() => [JSON.parse(localStorage.getItem('climb:queue') ?? '[]'), localStorage.getItem('climb:user')]);
  if (kept[0].length !== 1 || !kept[0][0].user || kept[0][0].user === kept[1]) throw new Error('not kept for its owner: ' + JSON.stringify(kept));
});

console.log(`\n${fails.length ? fails.length + ' FAILED: ' + fails.join(', ') : 'all steps passed'}`);
console.log(errors.length ? 'BROWSER ERRORS:\n' + [...new Set(errors)].join('\n') : 'no browser errors');
await browser.close();
process.exitCode = fails.length || errors.length ? 1 : 0;
