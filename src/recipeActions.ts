// Things done to saved recipes: finding swaps and adding them to the shopping list.
import { shoppingItems, suggestSwaps, withEachAI, type Swap } from './ai';
import type { Book } from './import/pipeline';
import { scaleIngredient } from './scale';
import { getAIs } from './settings';
import { addFromRecipe, linesToAdd, parseLineLocally, type ParsedLine, type ShoppingEntry } from './shopping';

// Asks the AI for swaps for a recipe made before swaps existed, and keeps them.
export async function findSwaps(book: Book, id: string): Promise<Swap[]> {
  const r = book.get().find((x) => x.id === id)?.recipe;
  if (!r) return [];
  const swaps = await withEachAI(await getAIs(), (ai) => suggestSwaps(ai, r));
  book.set((prev) =>
    prev.map((x) =>
      // Only if the recipe wasn't remade in the meantime.
      x.id === id && x.recipe && x.recipe.ingredients.join('\n') === r.ingredients.join('\n')
        ? { ...x, recipe: { ...x.recipe, swaps } }
        : x,
    ),
  );
  return swaps;
}

// Adds a recipe's lines to the list. The AI gives each line a plain shopping name, so the same thing from different
// recipes adds up; without it (no key, no connection) the phone reads the amounts itself.
// `items` is read again after the AI answers, so changes made meanwhile are kept. Returns null if nothing was new.
export async function addToShopping(
  items: () => ShoppingEntry[],
  recipe: { id: string; title: string },
  lines: string[],
): Promise<{ items: ShoppingEntry[]; added: number } | null> {
  const fresh = linesToAdd(items(), recipe.id, lines);
  if (!fresh.length) return null;
  let parsed: ParsedLine[];
  try {
    const known = [...new Set(items().map((i) => i.name))];
    parsed = await withEachAI(await getAIs(), (ai) => shoppingItems(ai, fresh, known));
  } catch {
    parsed = fresh.map(parseLineLocally);
  }
  return addFromRecipe(items(), recipe, parsed);
}

// Adds every ingredient of several recipes (at the servings each is set to), one recipe after another.
// Lines a recipe already has on the list unticked aren't added again.
export async function addRecipesToShopping(
  book: Book,
  items: () => ShoppingEntry[],
  setItems: (items: ShoppingEntry[]) => void,
  recipeIds: string[],
): Promise<{ added: number; recipes: number }> {
  let added = 0;
  let recipes = 0;
  for (const id of recipeIds) {
    const r = book.get().find((x) => x.id === id);
    if (!r?.recipe) continue;
    const lines = r.recipe.ingredients.map((line) => scaleIngredient(line, r.scale ?? 1));
    const result = await addToShopping(items, { id, title: r.recipe.title }, lines);
    if (!result) continue;
    setItems(result.items);
    added += result.added;
    recipes++;
  }
  return { added, recipes };
}
