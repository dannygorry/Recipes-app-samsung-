// The week meal plan: any number of recipes on each day. Saved as one key, day ('2026-12-14') -> recipe ids in the
// order they were added. Days more than four weeks old are dropped when the plan loads.

function storage(): typeof import('@react-native-async-storage/async-storage').default {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when needed, on purpose
  return require('@react-native-async-storage/async-storage').default;
}

export type MealPlan = Record<string, string[]>;

const KEY = 'mealplan:v1';
const KEEP_DAYS = 28;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

// The day a date falls on, in the phone's own time zone.
export function dayKey(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

export function dateOf(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// The seven days of the week `weeksAhead` weeks from the one `today` is in, Monday first.
export function weekDays(today: Date, weeksAhead = 0): string[] {
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) =>
    dayKey(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + weeksAhead * 7 + i)),
  );
}

// A recipe is on a day at most once.
export function addToDay(plan: MealPlan, day: string, recipeId: string): MealPlan {
  const ids = plan[day] ?? [];
  return ids.includes(recipeId) ? plan : { ...plan, [day]: [...ids, recipeId] };
}

export function removeFromDay(plan: MealPlan, day: string, recipeId: string): MealPlan {
  const ids = (plan[day] ?? []).filter((id) => id !== recipeId);
  const next = { ...plan };
  if (ids.length) next[day] = ids;
  else delete next[day];
  return next;
}

// Takes a deleted recipe off every day.
export function removeRecipe(plan: MealPlan, recipeId: string): MealPlan {
  return Object.keys(plan).reduce((p, day) => removeFromDay(p, day, recipeId), plan);
}

// Every recipe planned on these days, each once, in the order they come.
export function recipesOn(plan: MealPlan, days: string[]): string[] {
  return [...new Set(days.flatMap((d) => plan[d] ?? []))];
}

// A plan read from storage or a backup: anything that isn't a day with a list of ids is left out.
export function readPlan(data: unknown): MealPlan {
  const plan: MealPlan = {};
  if (!data || typeof data !== 'object' || Array.isArray(data)) return plan;
  for (const [day, ids] of Object.entries(data)) {
    if (!DAY_KEY.test(day) || !Array.isArray(ids)) continue;
    const kept = [...new Set(ids.filter((id): id is string => typeof id === 'string'))];
    if (kept.length) plan[day] = kept;
  }
  return plan;
}

// Drops days more than four weeks before `today`.
export function prunePlan(plan: MealPlan, today: Date): MealPlan {
  const oldest = dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - KEEP_DAYS));
  return Object.fromEntries(Object.entries(plan).filter(([day]) => day >= oldest));
}

// Adds what `extra` plans that `plan` doesn't have yet. Nothing already planned is moved or removed.
export function mergePlans(plan: MealPlan, extra: MealPlan): MealPlan {
  let next = plan;
  for (const [day, ids] of Object.entries(extra)) for (const id of ids) next = addToDay(next, day, id);
  return next;
}

// How many recipe-days `extra` would add to `plan`.
export function countNew(plan: MealPlan, extra: MealPlan): number {
  return Object.entries(extra).reduce((n, [day, ids]) => n + ids.filter((id) => !plan[day]?.includes(id)).length, 0);
}

// Throws if the saved plan can't be read, so the app doesn't save an empty plan over it.
export async function loadMealPlan(): Promise<MealPlan> {
  const raw = await storage().getItem(KEY);
  if (raw == null) return {};
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('The saved meal plan is damaged.');
  return prunePlan(readPlan(parsed), new Date());
}

export async function saveMealPlan(plan: MealPlan): Promise<void> {
  await storage().setItem(KEY, JSON.stringify(plan));
}
