import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOOPS, isTyping, poseFor } from './coachPose.ts';

const at = (path: string, o: Partial<Parameters<typeof poseFor>[0]> = {}) => poseFor({ path, busy: 0, typing: false, page: null, ...o });

test('thinking beats typing beats the page', () => {
  assert.equal(at('/fuel', { busy: 1, typing: true, page: 'eat' }), 'think');
  assert.equal(at('/fuel', { typing: true, page: 'eat' }), 'notes');
  assert.equal(at('/fuel', { page: 'eat' }), 'eat');
});

test('a negative or zero busy count is not thinking', () => assert.equal(at('/', { busy: -1 }), 'summit'));

test('each screen has its own pose', () => {
  assert.deepEqual(['/', '/fuel', '/learn', '/course', '/library', '/focus', '/money', '/savings', '/plan', '/tasks', '/settings', '/insights'].map((p) => at(p)),
    ['summit', 'sip', 'read', 'read', 'read', 'read', 'coin', 'coin', 'tick', 'tick', 'idle', 'idle']);
});

test('an unknown page pose falls back to the screen', () => assert.equal(at('/money', { page: 'dance' }), 'coin'));

test('only text boxes count as typing', () => {
  assert.equal(isTyping({ tagName: 'TEXTAREA' }), true);
  assert.equal(isTyping({ tagName: 'INPUT', type: 'text' }), true);
  assert.equal(isTyping({ tagName: 'INPUT', type: 'number' }), true);
  assert.equal(isTyping({ tagName: 'INPUT', type: 'checkbox' }), false);
  assert.equal(isTyping({ tagName: 'INPUT', type: 'radio' }), false);
  assert.equal(isTyping({ tagName: 'SELECT' }), false);
  assert.equal(isTyping({ tagName: 'BUTTON' }), false);
  assert.equal(isTyping(null), false);
});

test('thinking, notes, deep work and jogging keep going; screen loops settle', () => {
  for (const p of ['think', 'notes', 'deep', 'jog'] as const) assert.equal(LOOPS.includes(p), false);
  for (const p of ['summit', 'eat', 'sip', 'read', 'pencil', 'coin', 'tick'] as const) assert.equal(LOOPS.includes(p), true);
});
