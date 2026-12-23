// Goal formulas (code, not AI): Mifflin-St Jeor BMR × activity from steps, a 500 kcal deficit, macro split, walking maths.
import type { Macros } from './foods.ts';

type Body = { kg: number | null; heightCm: number | null; age: number | null; sex: 'male' | 'female' | null; goalKg: number | null; avgSteps: number | null };

const activity = (steps: number | null) => steps == null || steps < 5000 ? 1.2 : steps < 7500 ? 1.375 : steps < 10000 ? 1.55 : 1.725;

export function suggestCalories(p: Body): { kcal: number; why: string } | { missing: string[] } {
  const missing = [p.kg == null && 'weight', p.heightCm == null && 'height', p.age == null && 'date of birth', p.sex == null && 'sex'].filter(Boolean) as string[];
  if (missing.length) return { missing };
  const bmr = 10 * p.kg! + 6.25 * p.heightCm! - 5 * p.age! + (p.sex === 'male' ? 5 : -161);
  const burn = Math.round(bmr * activity(p.avgSteps));
  const losing = p.goalKg != null && p.kg! > p.goalKg;
  const floor = p.sex === 'male' ? 1500 : 1200;
  const kcal = Math.max(floor, Math.round(bmr * activity(p.avgSteps) - (losing ? 500 : 0)));
  const why = losing
    ? `Your body uses about ${burn.toLocaleString('en-IN')} kcal a day; eating ${(burn - kcal).toLocaleString('en-IN')} less loses about ${kcal === burn - 500 ? '0.5' : 'under 0.5'} kg a week.`
    : `Your body uses about ${burn.toLocaleString('en-IN')} kcal a day; you're at your goal, so this keeps you there.`;
  return { kcal, why };
}

/** `known`: the protein goal to keep while there's no weight to work it out from. */
export function macroGoals(kcal: number, goalKg: number | null, kg: number | null, known = 0) {
  const w = goalKg ?? kg, protein = w == null ? known : 1.6 * w, fat = (kcal * 0.25) / 9;
  return { protein: Math.round(protein), fat: Math.round(fat), carbs: Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4)) };
}

export const stepGoal = (avg: number | null) => Math.min(10000, Math.max(6000, Math.round((avg ?? 0) + 1000)));

/** How far over the day is, as kcal: the worst of calories, fat (×9) and carbs (×4). */
export function overBy(eaten: Macros, goal: Macros) {
  return Math.max(0, Math.round(eaten.kcal - goal.kcal), Math.round((eaten.fat - goal.fat) * 9), Math.round((eaten.carbs - goal.carbs) * 4));
}

/** Brisk walking burns about 0.5 kcal per kg per km; ~1,300 steps per km, ~100 steps a minute. */
export function walkFor(kcal: number, kg: number) {
  const steps = Math.round(((kcal / (0.5 * kg)) * 1300) / 100) * 100;
  return { steps, minutes: Math.round(steps / 100) };
}

type GoalRow = { kcal_goal: number; protein_goal: number; carbs_goal: number | null; fat_goal: number | null; goal_weight_kg: number | null };
/** Today's targets; carbs and fat fall back to the 25%-fat split until he saves them. */
export function dayGoal(p: GoalRow, kg: number | null): Macros {
  const auto = macroGoals(p.kcal_goal, p.goal_weight_kg, kg, p.protein_goal);
  return { kcal: p.kcal_goal, protein: p.protein_goal, carbs: p.carbs_goal ?? auto.carbs, fat: p.fat_goal ?? auto.fat };
}

type MacroRow = { kcal: number | null; protein: number | null; carbs: number | null; fat: number | null };
export const sumMacros = (rows: MacroRow[]): Macros => rows.reduce<Macros>((t, r) => ({ kcal: t.kcal + (r.kcal ?? 0), protein: t.protein + (r.protein ?? 0), carbs: t.carbs + (r.carbs ?? 0), fat: t.fat + (r.fat ?? 0) }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });
