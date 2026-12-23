import { test } from 'node:test';
import assert from 'node:assert/strict';
import { macroGoals, overBy, stepGoal, suggestCalories, walkFor } from './goals.ts';

const base = { kg: 80, heightCm: 175, age: 30, sex: 'male' as const, goalKg: 72, avgSteps: 7000 };
const kcal = (r: ReturnType<typeof suggestCalories>) => ('kcal' in r ? r.kcal : null);

test('Mifflin male, 7k steps, 500 deficit', () => assert.equal(kcal(suggestCalories(base)), 1905));
test('female uses -161 and her own floor', () => {
  assert.equal(kcal(suggestCalories({ ...base, sex: 'female', kg: 45, heightCm: 150, age: 60, goalKg: 40, avgSteps: null })), 1200);
});
test('male floor is 1500', () => assert.equal(kcal(suggestCalories({ ...base, kg: 50, heightCm: 150, age: 70, goalKg: 45, avgSteps: null })), 1500));
test('no deficit at or below goal weight', () => assert.equal(kcal(suggestCalories({ ...base, kg: 70 })), Math.round((10 * 70 + 6.25 * 175 - 150 + 5) * 1.375)));
test('missing inputs are named', () => assert.deepEqual(
  suggestCalories({ kg: 80, heightCm: null, age: null, sex: null, goalKg: 72, avgSteps: null }), { missing: ['height', 'date of birth', 'sex'] }));
test('a suggestion explains itself', () => { const r = suggestCalories(base); assert.ok('why' in r && /0\.5 kg a week/.test(r.why)); });
test('macros: protein 1.6×goal, fat 25%, carbs rest', () => assert.deepEqual(macroGoals(2000, 72, 80), { protein: 115, fat: 56, carbs: 260 }));
test('macros fall back to current weight', () => assert.equal(macroGoals(2000, null, 80).protein, 128));
test('without any weight the protein goal stays as it is, never zero', () => assert.deepEqual(macroGoals(2000, null, null, 90), { protein: 90, fat: 56, carbs: 285 }));
test('step goal avg+1000 within 6000..10000', () => {
  assert.equal(stepGoal(null), 6000); assert.equal(stepGoal(4000), 6000); assert.equal(stepGoal(7200), 8200); assert.equal(stepGoal(12000), 10000);
});
test('overBy picks the worst overage in kcal', () => assert.equal(overBy({ kcal: 1900, protein: 0, carbs: 200, fat: 80 }, { kcal: 2000, protein: 0, carbs: 260, fat: 56 }), 216));
test('overBy is 0 when within all goals', () => assert.equal(overBy({ kcal: 1000, protein: 50, carbs: 100, fat: 20 }, { kcal: 2000, protein: 100, carbs: 260, fat: 56 }), 0));
test('walkFor: 0.5 kcal/kg/km, 1300 steps/km, 100 steps/min', () => assert.deepEqual(walkFor(200, 80), { steps: 6500, minutes: 65 }));

import { dayGoal, sumMacros } from './goals.ts';
test('dayGoal uses saved macro goals', () => assert.deepEqual(dayGoal({ kcal_goal: 2000, protein_goal: 120, carbs_goal: 200, fat_goal: 60, goal_weight_kg: 72 }, 80), { kcal: 2000, protein: 120, carbs: 200, fat: 60 }));
test('dayGoal fills carbs and fat when never saved', () => assert.deepEqual(dayGoal({ kcal_goal: 2000, protein_goal: 90, carbs_goal: null, fat_goal: null, goal_weight_kg: 72 }, 80), { kcal: 2000, protein: 90, carbs: 260, fat: 56 }));
test('sumMacros adds meals, treating blanks as 0', () => assert.deepEqual(sumMacros([{ kcal: 500, protein: 20, carbs: 60, fat: 10 }, { kcal: 300, protein: null, carbs: null, fat: null }]), { kcal: 800, protein: 20, carbs: 60, fat: 10 }));
