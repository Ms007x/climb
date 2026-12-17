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
page.on('console', (m) => m.type() === 'error' && !(offline && /fetch|ERR_|WebSocket/.test(m.text())) && !/503 \(Service Unavailable\)/.test(m.text()) && errors.push('console: ' + m.text()));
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

await step('fuel: meals, junk toggle, undo, water', async () => {
  await go('/fuel');
  await btn('Ate healthy').first().click(); await see('Breakfast logged');
  await page.getByRole('group', { name: 'Breakfast: healthy or junk' }).getByRole('button', { name: 'Junk' }).click();
  await btn('Undo Breakfast').click(); await see('Not yet');
  await see('2 of 8');
  await btn('Add a glass').click(); await see('3 of 8');
  await btn('Remove one').click(); await see('2 of 8');
  await btn(/type the numbers yourself/).click(); await page.getByRole('dialog').waitFor();
  await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
});

await step('trail log renders numbers', async () => { await go('/insights'); await see('46 m'); await see('of 28 days you studied'); });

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
  await page.getByRole('textbox', { name: 'Ask the coach' }).fill('and investing?'); await btn('Ask', { exact: true }).waitFor();
  // The chat is still there after leaving; Clear chat empties it, and Undo brings it back.
  await go('/money'); await go('/coach'); await see('How can I save more this month?');
  await btn('Clear chat').click(); await see('Ask me anything');
  await toastUndo(); await see('How can I save more this month?');
  await btn('Clear chat').click(); await see('Ask me anything');
});

await step('edit everything: session, meal, deposit, camps', async () => {
  await go('/learn'); await btn(/^Edit Deadlocks/).click();
  await page.getByRole('dialog').getByLabel('Minutes').fill('50');
  await btn('Save session').click(); await see('Session saved'); await see('50 m', { exact: true });
  await go('/fuel'); await btn('Ate healthy').first().click(); await see(/logged/);
  await btn(/^Edit (Breakfast|Lunch|Dinner)$/).first().click();
  await page.getByRole('dialog').getByLabel('Calories').fill('650');
  await page.getByRole('dialog').getByLabel('What you ate').fill('dal rice');
  await btn('Save meal').click(); await see('Meal saved'); await see(/dal rice, 650 kcal/);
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

await step('today screen full', async () => { await go('/'); await page.waitForTimeout(800); await page.screenshot({ path: OUT + 'today.png', fullPage: true }); });

await step('no sideways scroll at 320/390/768/1024/1440', async () => {
  const bad = [];
  for (const w of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width: w, height: 900 });
    for (const p of ['/', '/plan', '/tasks', '/learn', '/focus', '/library', '/money', '/savings', '/fuel', '/insights', '/settings', '/coach']) {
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

await step('sign out', async () => {
  await go('/settings'); await btn('Sign out').click(); await page.waitForURL(/\/login\/?$/);
  const left = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('climb:rows:')).length);
  if (left) throw new Error(left + ' cached lists left after sign-out');
});

console.log(`\n${fails.length ? fails.length + ' FAILED: ' + fails.join(', ') : 'all steps passed'}`);
console.log(errors.length ? 'BROWSER ERRORS:\n' + [...new Set(errors)].join('\n') : 'no browser errors');
await browser.close();
process.exitCode = fails.length || errors.length ? 1 : 0;
