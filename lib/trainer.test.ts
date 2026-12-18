import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutRepeat } from './trainer.ts';

const a = 'Enti ra idi? You slept 6.3 h, under the strict 7 h minimum. Padukko ra.';
test('cuts a reply that starts over', () => assert.equal(cutRepeat(a + a), a));
test('cuts a restart after a line break, keeping the first copy whole', () => assert.equal(cutRepeat(a + '\n\n' + a.slice(0, 50)), a));
test('leaves a normal reply alone', () => assert.equal(cutRepeat(a + ' Repu chuddam.'), a + ' Repu chuddam.'));
test('leaves short replies alone', () => assert.equal(cutRepeat('Padukko ra. Padukko ra.'), 'Padukko ra. Padukko ra.'));
test('cuts a second reply glued on with no space', () => assert.equal(cutRepeat(a + 'You are off to a rough start. Do better.'), a));
test('keeps decimals and normal sentence spacing', () => assert.equal(cutRepeat('Slept 6.3 h. Steps 3,200. Padukko ra. Repu chuddam. Lechi nadu tomorrow at 6.'), 'Slept 6.3 h. Steps 3,200. Padukko ra. Repu chuddam. Lechi nadu tomorrow at 6.'));
