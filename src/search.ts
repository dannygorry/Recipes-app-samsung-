// Search and tag helpers. Pure functions, so they can be tested off the phone.
import type { Recipe } from './storage';

export type Source = Recipe['source'];

export type ListFilter = {
  query: string;
  source: Source | null;
  tags: string[]; // a recipe must have all of them
  favourites: boolean; // only favourites
};

export const EMPTY_FILTER: ListFilter = { query: '', source: null, tags: [], favourites: false };

export function normalizeTag(tag: string): string {
  return tag
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
}

export function normalizeTags(tags: string[]): string[] {
  return [...new Set(tags.map(normalizeTag).filter(Boolean))];
}

// "chicken, rice and garlic" -> ["chicken", "rice", "garlic"]
export function parseTerms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/,|\band\b|\+|&/)
    .map((t) => t.trim())
    .filter(Boolean);
}

export type Match = { ingredientHits: string[] };

// Every term must appear in the title, creator, tags, ingredients or your cooked-it notes.
// Returns null when the recipe doesn't match, otherwise the ingredient lines the terms matched.
export function matchRecipe(recipe: Recipe, filter: ListFilter): Match | null {
  if (filter.source && recipe.source !== filter.source) return null;
  if (filter.favourites && !recipe.favourite) return null;
  const tags = recipe.tags ?? [];
  if (!filter.tags.every((t) => tags.includes(t))) return null;

  const terms = parseTerms(filter.query);
  const ingredients = recipe.recipe?.ingredients ?? [];
  const hits = new Set<string>();
  for (const term of terms) {
    const inIngredients = ingredients.filter((line) => containsWord(line, term));
    inIngredients.forEach((line) => hits.add(line));
    const notes = (recipe.cooked ?? []).map((c) => c.note);
    const elsewhere = [recipe.recipe?.title, recipe.author, ...tags, ...notes].some((s) => s && containsWord(s, term));
    if (!inIngredients.length && !elsewhere) return null;
  }
  return { ingredientHits: [...hits] };
}

// Matches at the start of a word, so "chick" finds "2 chicken thighs" while you type, but "ice" doesn't find "rice".
function containsWord(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}`, 'iu').test(text);
}

// All tags in the book, most used first.
export function tagCounts(recipes: Recipe[]): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of recipes) for (const t of r.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}
