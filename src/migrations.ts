// Background clean-ups for recipes saved by older versions of the app: metric amounts, ingredients grouped into
// parts, and amounts in the steps. Each runs once per recipe; failures are tried again next time.
// Recipes changed by hand are marked metric and with step amounts, so these never rewrite them.
import { addAmountsToSteps, convertToMetric, findSections, withEachAI } from './ai';
import type { Book } from './import/pipeline';
import { getAIs } from './settings';
import { hasRepeatedIngredients } from './shopping';

// Recipes made before the app went metric are rewritten in g / ml / °C, recipes with repeated ingredients
// are grouped into parts, and amounts are added to older recipes' steps: once each, in the background.
let running = false;
export async function upgradeOldRecipes(book: Book): Promise<void> {
  if (running) return;
  running = true;
  try {
    const ais = await getAIs();
    if (!ais.length) return;
    const old = book.get().filter((r) => r.status === 'ready' && r.recipe && !r.metric);
    for (const r of old) {
      try {
        const converted = await withEachAI(ais, (ai) => convertToMetric(ai, r.recipe!));
        book.set((prev) =>
          prev.map((x) =>
            // Skip if it was remade meanwhile.
            x.id === r.id && x.recipe === r.recipe && x.status === 'ready'
              ? { ...x, metric: true, recipe: { ...x.recipe!, ...converted } }
              : x,
          ),
        );
      } catch {
        // Try again next time the app starts.
      }
    }
    // Recipes made before ingredients were grouped by part (sauce, coating...): only those with an
    // ingredient listed more than once, which is when it matters.
    const ungrouped = book.get().filter(
      (r) => r.status === 'ready' && r.recipe && !r.recipe.sections && hasRepeatedIngredients(r.recipe.ingredients),
    );
    for (const r of ungrouped) {
      try {
        const sections = await withEachAI(ais, (ai) => findSections(ai, r.recipe!));
        book.set((prev) =>
          prev.map((x) =>
            x.id === r.id && x.recipe && x.recipe.ingredients.join('\n') === r.recipe!.ingredients.join('\n')
              ? { ...x, recipe: { ...x.recipe, sections } }
              : x,
          ),
        );
      } catch {
        // Try again next time the app starts.
      }
    }
    // Recipes made before the steps said how much to use ("Add the milk" -> "Add 240 ml milk").
    // After the two passes above, so the amounts are metric and split by part.
    const noAmounts = book.get().filter((r) => r.status === 'ready' && r.recipe && r.metric && !r.stepAmounts);
    for (const { id } of noAmounts) {
      const r = book.get().find((x) => x.id === id);
      if (!r?.recipe || r.status !== 'ready') continue;
      try {
        const steps = await withEachAI(ais, (ai) => addAmountsToSteps(ai, r.recipe!));
        book.set((prev) =>
          prev.map((x) =>
            // Skip if it was remade meanwhile.
            x.id === id && x.recipe && x.recipe.steps.join('\n') === r.recipe!.steps.join('\n')
              ? { ...x, stepAmounts: true, recipe: { ...x.recipe, steps } }
              : x,
          ),
        );
      } catch {
        // Try again next time the app starts.
      }
    }
  } finally {
    running = false;
  }
}
