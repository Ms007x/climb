import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutRepeat } from './trainer.ts';

const a = 'Enti ra idi? You slept 6.3 h, under the strict 7 h minimum. Padukko ra.';
test('cuts a reply that starts over', () => assert.equal(cutRepeat(a + a), a));
test('cuts a restart after a line break, keeping the first copy whole', () => assert.equal(cutRepeat(a + '\n\n' + a.slice(0, 50)), a));
test('leaves a normal reply alone', () => assert.equal(cutRepeat(a + ' Repu chuddam.'), a + ' Repu chuddam.'));
test('a short phrase said twice is cut to once (harmless; doubled replies look the same)', () => assert.equal(cutRepeat('Padukko ra. Padukko ra.'), 'Padukko ra.'));
test('leaves short replies alone', () => assert.equal(cutRepeat('Yes. 1,800 steps.'), 'Yes. 1,800 steps.'));
test('cuts a second reply glued on with no space', () => assert.equal(cutRepeat(a + 'You are off to a rough start. Do better.'), a));
test('keeps decimals and normal sentence spacing', () => assert.equal(cutRepeat('Slept 6.3 h. Steps 3,200. Padukko ra. Repu chuddam. Lechi nadu tomorrow at 6.'), 'Slept 6.3 h. Steps 3,200. Padukko ra. Repu chuddam. Lechi nadu tomorrow at 6.'));
test('cuts a short reply printed twice', () => assert.equal(cutRepeat('4. Padukko ra.4. Padukko ra.'), '4. Padukko ra.'));
test('cuts a restart glued after a time', () => assert.equal(cutRepeat('1800 more steps to reach 6000. Excuses vaddu. Get them before 23:00.1800 more steps to reach your 6000 goal. Get them before 23:00.'), '1800 more steps to reach 6000. Excuses vaddu. Get them before 23:00.'));
test('keeps a time or decimal at the end of a sentence', () => assert.equal(cutRepeat('Sleep at 23:00. You slept 6.1 h.'), 'Sleep at 23:00. You slept 6.1 h.'));
test('cuts a second reply after a divider line', () => assert.equal(cutRepeat('No. Eat the planned roti and paneer.\n\n- - -\n\nEnti ra idi? You skipped Meal 2.'), 'No. Eat the planned roti and paneer.'));
test('keeps normal bullet lists', () => assert.equal(cutRepeat('Do these:\n- Walk 1,800 steps\n- Pay the bill'), 'Do these:\n- Walk 1,800 steps\n- Pay the bill'));
