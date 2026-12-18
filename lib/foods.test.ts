import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gramsFor, macrosOf } from './foods.ts';

const rice = { id: 'r', name: 'Rice', kcal_100: 130, protein_100: 2.7, carbs_100: 28, fat_100: 0.3, piece_g: null };
const roti = { id: 't', name: 'Roti', kcal_100: 297, protein_100: 9.6, carbs_100: 55, fat_100: 3.7, piece_g: 40 };

test('macros scale by grams', () => assert.deepEqual(macrosOf([{ food_id: 'r', name: 'Rice', grams: 150 }], [rice]), { kcal: 195, protein: 4, carbs: 42, fat: 0 }));
test('pieces convert with piece_g', () => assert.equal(gramsFor(roti, 3, 'pc'), 120));
test('grams stay grams', () => assert.equal(gramsFor(rice, 150, 'g'), 150));
test('unknown food counts as zero', () => assert.equal(macrosOf([{ food_id: 'x', name: '?', grams: 100 }], [rice]).kcal, 0));

import { samePlan } from './foods.ts';
const plan = [{ food_id: 'r', name: 'Rice', grams: 150 }, { food_id: 't', name: 'Roti', grams: 120 }];
test('same items, same grams is the plan', () => assert.equal(samePlan([...plan].reverse(), plan), true));
test('within 10% grams still counts', () => assert.equal(samePlan([{ ...plan[0], grams: 162 }, plan[1]], plan), true));
test('15% more is off plan', () => assert.equal(samePlan([{ ...plan[0], grams: 173 }, plan[1]], plan), false));
test('an extra item is off plan', () => assert.equal(samePlan([...plan, { food_id: 'x', name: 'Sweet', grams: 50 }], plan), false));
test('a missing item is off plan', () => assert.equal(samePlan([plan[0]], plan), false));
test('no plan means off plan', () => assert.equal(samePlan(plan, []), false));
