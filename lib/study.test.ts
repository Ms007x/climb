import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finishDate, gradeMcq, parseGrade, parseQuiz, portion, quizWait, studyLock } from './study.ts';

const L = (id: string, camp: number, created_at: string, done = false) => ({ id, camp, created_at, done });

test('portion is the next N undone lessons, camp first then created order', () => {
  const ls = [L('c', 2, '2026-01-01'), L('b', 1, '2026-01-03'), L('a', 1, '2026-01-02'), L('x', 1, '2026-01-01', true)];
  assert.deepEqual(portion(ls, 2).map((l) => l.id), ['a', 'b']);
  assert.deepEqual(portion(ls, 5).map((l) => l.id), ['a', 'b', 'c']);
  assert.deepEqual(portion([L('x', 1, '2026-01-01', true)], 2), []);
  assert.deepEqual(portion(ls, 0), []);
});

test('portion breaks a created_at tie by id, so every caller picks the same lessons', () => {
  const t = '2026-01-01T00:00:00Z', ls = [L('c', 1, t), L('a', 1, t), L('b', 1, t)];
  assert.deepEqual(portion(ls, 2).map((l) => l.id), ['a', 'b']);
  assert.deepEqual(portion([...ls].reverse(), 2).map((l) => l.id), ['a', 'b']);
});

test('finish date counts study days from today', () => {
  assert.equal(finishDate(7, 2, '2026-12-18'), '2026-12-21');
  assert.equal(finishDate(1, 3, '2026-12-31'), '2026-12-31');
  assert.equal(finishDate(4, 1, '2026-12-30'), '2027-01-02');
  assert.equal(finishDate(0, 2, '2026-12-18'), null);
  assert.equal(finishDate(5, 0, '2026-12-18'), null);
});

const mcq = (q: string, answer = 1) => ({ q, options: ['a', 'b', 'c', 'd'], answer });
const good = [mcq('one'), mcq('two', 0), mcq('three', 3), mcq('four', 2), { q: 'explain', ideal: 'because' }];

test('parseQuiz accepts 4 multiple choice and 1 short answer, even inside prose', () => {
  const qs = parseQuiz('Here you go:\n```json\n' + JSON.stringify(good) + '\n```');
  assert.equal(qs?.length, 5);
  assert.equal(qs?.filter((q) => q.options).length, 4);
});

test('parseQuiz keeps a one-line why when the AI gives one', () => {
  const qs = parseQuiz(JSON.stringify([{ ...mcq('one'), why: 'Because b.' }, ...good.slice(1)]));
  assert.equal(qs?.[0].why, 'Because b.');
  assert.equal(qs?.[1].why, undefined);
});

test('parseQuiz reads a short answer that comes with an empty options list', () => {
  const qs = parseQuiz(JSON.stringify([...good.slice(0, 4), { q: 'explain', options: [], answer: 0, ideal: 'because' }]));
  assert.equal(qs?.[4].ideal, 'because');
  assert.equal(qs?.[4].options, undefined);
});

test('parseQuiz rejects malformed quizzes', () => {
  assert.equal(parseQuiz('no json'), null);
  assert.equal(parseQuiz(JSON.stringify([{ q: 'x', options: ['a', 'b', 'c'], answer: 0 }, ...good.slice(1)])), null);
  assert.equal(parseQuiz(JSON.stringify([mcq('x', 4), ...good.slice(1)])), null);
  assert.equal(parseQuiz(JSON.stringify([{ q: 'y', ideal: 'z' }, ...good.slice(1)])), null);
  assert.equal(parseQuiz(JSON.stringify(good.slice(0, 4))), null);
});

test('gradeMcq marks each multiple choice answer', () => {
  assert.deepEqual(gradeMcq(good, [1, 0, 0, 2, 'text']), [true, true, false, true]);
  assert.deepEqual(gradeMcq(good, ['1', null as unknown as number]), [false, false, false, false]);
});

test('study lock is on from the study time while a course is due', () => {
  const due = [{ title: 'OS' }];
  assert.deepEqual(studyLock({ min: 1140, from: 1140, due }), { locked: true, message: "Pass today's OS quiz" });
  assert.equal(studyLock({ min: 1139, from: 1140, due }).locked, false);
  assert.equal(studyLock({ min: 1439, from: null, due }).locked, false);
  assert.equal(studyLock({ min: 1439, from: 1140, due: [] }).locked, false);
});

test('quiz wait: 10 minutes between quizzes, 6 a day', () => {
  const now = Date.UTC(2026, 11, 18, 12);
  assert.equal(quizWait(null, 0, now), 0);
  assert.equal(quizWait(now - 4 * 6e4, 1, now), 6);
  assert.equal(quizWait(now - 11 * 6e4, 2, now), 0);
  assert.equal(quizWait(now - 60 * 6e4, 6, now), null);
});

test('parseGrade reads the verdict even when the AI breaks the JSON', () => {
  assert.deepEqual(parseGrade('{"correct": true, "why": "Right idea."}'), { correct: true, why: 'Right idea.' });
  assert.deepEqual(parseGrade('{"correct": false, "why": Misses the PCB entirely."}'), { correct: false, why: 'Misses the PCB entirely.' });
  assert.deepEqual(parseGrade('Sure! {"correct":true}'), { correct: true, why: '' });
  assert.equal(parseGrade('I think it is correct'), null);
  assert.equal(parseGrade(null), null);
});
