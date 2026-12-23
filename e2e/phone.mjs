// Real iPhone Safari in the simulator, driven through safaridriver. Import it from a small script:
//   import { phone } from './phone.mjs'; const p = await phone(); await p.signIn(email, 'rope-up-123'); await p.go('/money'); await p.shot('/tmp/money.png'); await p.close();
// The simulator drops typed keys, so fill() sets the value the way React sees it. One session at a time.
import { execFileSync, spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const PORT = 4455, wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function phone({ base = process.env.BASE || 'http://localhost:3000', device = 'iPhone 17' } = {}) {
  const list = Object.values(JSON.parse(execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '-j'])).devices).flat();
  const d = list.find((x) => x.name === device);
  if (!d) throw new Error(`no ${device} simulator`);
  if (d.state !== 'Booted') { execFileSync('xcrun', ['simctl', 'boot', d.udid]); execFileSync('xcrun', ['simctl', 'bootstatus', d.udid]); }
  const driver = spawn('safaridriver', ['-p', String(PORT)], { stdio: 'ignore' });
  await wait(1000);
  const call = async (method, path, body) => {
    const r = await (await fetch(`http://localhost:${PORT}${path}`, { method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })).json();
    if (r.value?.error) throw new Error(r.value.error + ': ' + r.value.message);
    return r.value;
  };
  let id;
  try { ({ sessionId: id } = await call('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'Safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceUDID': d.udid } } })); }
  catch (e) { driver.kill(); throw e; }
  const s = '/session/' + id;
  const js = (script, ...args) => call('POST', s + '/execute/sync', { script, args });
  const el = (xpath) => call('POST', s + '/element', { using: 'xpath', value: xpath });
  const until = async (f, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(300)) { const v = await f().catch(() => 0); if (v) return v; } throw new Error('timed out'); };
  const p = {
    js, until, wait,
    go: async (path) => { await call('POST', s + '/url', { url: base + path }); await until(() => js('return document.readyState === "complete" && document.body.innerText.length > 40')); await wait(1200); },
    press: async (xpath) => js('arguments[0].click()', await el(xpath)),
    fill: async (xpath, text) => js('const i=arguments[0];Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i),"value").set.call(i,arguments[1]);i.dispatchEvent(new Event("input",{bubbles:true}))', await el(xpath), text),
    shot: async (file) => writeFileSync(file, Buffer.from(await call('GET', s + '/screenshot'), 'base64')),
    signIn: async (email, password) => {
      await p.go('/login'); await wait(2000); // hydration
      await p.fill('//input[@type="email"]', email); await p.fill('//input[@type="password"]', password); await p.press('//form//button[1]');
      await until(async () => !(await js('return location.pathname')).includes('login'));
    },
    close: async () => { await call('DELETE', s).catch(() => {}); driver.kill(); },
  };
  return p;
}
