// Food list maths: everything saved comes from his own per-100 g numbers × grams, never from an AI guess.
export type Food = { id: string; name: string; kcal_100: number; protein_100: number; carbs_100: number; fat_100: number; piece_g: number | null };
export type PlanItem = { food_id: string; name: string; grams: number };
export type Macros = { kcal: number; protein: number; carbs: number; fat: number };

export function gramsFor(food: Food, amount: number, unit: 'g' | 'pc') {
  return unit === 'pc' && food.piece_g ? Math.round(amount * food.piece_g) : Math.round(amount);
}

export function macrosOf(items: PlanItem[], foods: Food[]): Macros {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const it of items) {
    const f = foods.find((x) => x.id === it.food_id);
    if (!f) continue;
    const k = it.grams / 100;
    t.kcal += f.kcal_100 * k; t.protein += f.protein_100 * k; t.carbs += f.carbs_100 * k; t.fat += f.fat_100 * k;
  }
  return { kcal: Math.round(t.kcal), protein: Math.round(t.protein), carbs: Math.round(t.carbs), fat: Math.round(t.fat) };
}
