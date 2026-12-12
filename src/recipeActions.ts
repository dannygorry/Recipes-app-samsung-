// Things done to a saved recipe from its page: finding swaps and adding it to the shopping list.
import { shoppingItems, suggestSwaps, withEachAI, type Swap } from './ai';
import type { Book } from './import/pipeline';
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
