import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adopt, applied, countsAgainst, dated, gist, nameOf, olderCopy, verdict, withIds, type Pending, type Row } from './offline.ts';

const u = (path: string) => new URL('http://db/rest/v1/' + path);
const op = (method: string, path: string, body?: unknown): Pending => ({ method, url: u(path).toString(), body });
const run = (rows: Row[], ...ops: Pending[]) => ops.reduce((r, o) => applied(r, o), rows);

test('new rows get their own id, except where the table has another key', () => {
  const row = withIds(u('water'), { glasses: 1 }) as Row;
  assert.match(row.id as string, /^[0-9a-f-]{36}$/);
  assert.deepEqual(withIds(u('water'), { id: 'mine', glasses: 1 }), { id: 'mine', glasses: 1 });
  assert.deepEqual(withIds(u('budgets'), { category: 'Food' }), { category: 'Food' });
  const url = u('lessons?columns=%22title%22'); // a list names its columns in the address: id must be among them
  assert.ok((withIds(url, [{ title: 'a' }, { title: 'b' }]) as Row[]).every((r) => r.id));
  assert.equal(url.searchParams.get('columns'), '"title","id"');
});
test('changes queued by an older version get an owner and an id, so a lost answer repeats nothing', () => {
  const p = adopt(op('POST', 'expenses', { what: 'chai' }), 'me');
  assert.equal(p.user, 'me'); assert.match((p.body as Row).id as string, /^[0-9a-f-]{36}$/);
  assert.deepEqual(adopt(p, 'someone else'), p);
  assert.deepEqual(adopt(op('PATCH', 'tasks?id=eq.1', { title: 'x' }), 'me'), { ...op('PATCH', 'tasks?id=eq.1', { title: 'x' }), user: 'me' });
});
test('offline rows are dated when they were made, unless they say when', () => {
  assert.deepEqual(dated(u('expenses'), { what: 'chai' }, 'NOW'), { spent_at: 'NOW', what: 'chai' });
  assert.deepEqual(dated(u('study_sessions'), { started_at: 'then' }, 'NOW'), { started_at: 'then' });
  assert.deepEqual(dated(u('blocks'), { title: 'x' }, 'NOW'), { title: 'x' });
});
test('two taps on Save are the same write, two different ones are not', () => {
  assert.equal(gist({ id: 'a', kg: 80, at: '1' }), gist({ id: 'b', kg: 80, at: '2' }));
  assert.notEqual(gist({ id: 'a', kg: 80 }), gist({ id: 'b', kg: 81 }));
});
test('a goal made, topped up, edited and deleted offline', () => {
  const add = op('POST', 'savings_goals', { id: 'g', name: 'Cycle', target: 900 }), edit = op('PATCH', 'savings_goals?id=eq.g', { target: 1200 });
  assert.deepEqual(run([], add, edit), [{ id: 'g', name: 'Cycle', target: 1200 }]);
  assert.deepEqual(run([{ id: 'x' }], add, op('DELETE', 'savings_goals?id=eq.g')), [{ id: 'x' }]);
  assert.equal(run([{ id: 'g', name: 'Cycle' }], add).length, 1, 'already synced: not shown twice');
});
test('budgets go by category; a write that names no row touches none', () => {
  assert.deepEqual(run([{ category: 'Food', monthly: 1 }], op('POST', 'budgets', { category: 'Food', monthly: 2 })), [{ category: 'Food', monthly: 2 }]);
  assert.deepEqual(run([{ category: 'Food' }, { category: 'Fun' }], op('DELETE', 'budgets?category=eq.Food')), [{ category: 'Fun' }]);
  assert.equal(run([{ id: 'a' }], op('DELETE', 'tasks')).length, 1);
  assert.deepEqual(run([{ id: 'a' }, { id: 'b' }], op('PATCH', 'tasks?id=in.(a)', { done: 1 })), [{ id: 'a', done: 1 }, { id: 'b' }]);
});
test('a list keeps its order and leaves out what is before its start', () => {
  const view = { since: '2026-12-01T00:00:00.000Z', sinceCol: 'at', order: 'at' };
  const rows = [{ id: '1', at: '2026-12-02T00:00:00+00:00' }, { id: '3', at: '2026-12-09T00:00:00+00:00' }];
  assert.deepEqual(applied(rows, op('POST', 'weights', { id: '2', at: '2026-12-05T00:00:00.000Z' }), view).map((r) => r.id), ['1', '2', '3']);
  assert.equal(applied(rows, op('POST', 'weights', { id: '0', at: '2026-11-05T00:00:00.000Z' }), view).length, 2);
});
test('what an answer means', () => {
  assert.equal(verdict(201, ''), 'sent');
  assert.equal(verdict(503, ''), 'later'); assert.equal(verdict(401, ''), 'later');
  const dup = (c: string) => JSON.stringify({ code: '23505', details: null, hint: null, message: `duplicate key value violates unique constraint "${c}"` }); // word for word from the server
  for (const c of ['expenses_pkey', 'savings_deposits_pkey', 'tasks_id_user', 'courses_id_user_id_key']) assert.equal(verdict(409, dup(c)), 'sent', c); // the first try got through
  for (const c of ['foods_user_id_name_key', 'foods_name_idx', 'budgets_pkey', 'day_plans_pkey']) assert.equal(verdict(409, dup(c)), 'refused', c);
  assert.equal(verdict(409, '{"code":"23503","details":"Key (goal_id)=(1) is not present"}'), 'refused');
  assert.equal(verdict(204, '', '*/0'), 'refused'); assert.equal(verdict(204, '', '0-0/1'), 'sent'); assert.equal(verdict(204, '', null), 'sent');
  assert.equal(nameOf(op('POST', 'expenses', { what: 'Chai' })), 'Chai');
});
test('an expense moved to last month leaves this month’s list', () => {
  const view = { since: '2026-12-01T00:00:00.000Z', sinceCol: 'spent_at' };
  assert.equal(applied([{ id: '1', spent_at: '2026-12-05T00:00:00Z' }], op('PATCH', 'expenses?id=eq.1', { spent_at: '2026-11-20T00:00:00Z' }), view).length, 0);
});
test('only the database refusing the write itself counts against it, not a server that is down', () => {
  assert.ok(countsAgainst(500, '{"code":"XX000","message":"boom"}'));
  for (const [s, b] of [[503, 'Service Unavailable'], [503, '{"code":"PGRST000"}'], [500, '<html>'], [429, '']] as const) assert.ok(!countsAgainst(s, b));
  assert.equal(nameOf(op('POST', 'savings_deposits', { amount: 5 })), 'a saving');
});
test('a new day offline starts from the newest older copy of the same list', () => {
  const k = (table: string, since: string, order = 'eaten_at') => [table, since, 'eaten_at', order, ''].join('|');
  const keys = [k('meals', '2026-12-20'), k('meals', '2026-12-22'), k('meals', '2026-12-25'), k('meals', '2026-12-23', 'kcal'), k('water', '2026-12-23'), 'tasks||||'];
  assert.equal(olderCopy(k('meals', '2026-12-24'), keys), keys[1]);
  assert.equal(olderCopy(k('meals', '2026-12-19'), keys), null);
  assert.equal(olderCopy('tasks||||', keys), null);
});
