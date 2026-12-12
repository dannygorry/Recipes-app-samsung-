import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ExtractedRecipe, Section, Swap } from './ai';
import type { Source } from './links';

// One time you cooked a recipe, with what you'd change next time.
export type CookedNote = { at: number; note?: string };

export type RecipeStatus = 'processing' | 'ready' | 'needs-caption' | 'needs-key' | 'error';

export type Recipe = {
  id: string;
  url: string;
  source: Source;
  addedAt: number;
  status?: RecipeStatus; // missing on recipes saved before this feature: treated as 'needs-caption'
  error?: string;
  caption?: string;
  transcript?: string; // what's said in the video, from on-device speech recognition
  transcriptNote?: string; // why there's no transcript, if listening failed
  progress?: string; // current step while processing
  attempts?: number; // failed tries since the user last asked for one (see retry.ts); missing on older recipes
  nextRetryAt?: number; // when the app tries again by itself; missing: it waits for the user
  author?: string;
  thumbnailUrl?: string;
  tags?: string[]; // lowercase, e.g. "dinner", "italian", "chicken"
  tagsEdited?: boolean; // the user changed the tags, so remaking the recipe keeps them
  photoUri?: string; // still of the finished dish picked from the video, saved on the phone
  metric?: boolean; // amounts are in metric (new recipes are; older ones get converted once)
  stepAmounts?: boolean; // the steps say how much of each ingredient to use (older recipes get them added once)
  sourceLink?: string; // the creator's recipe page that was used, if any
  watched?: boolean; // Gemini watched the whole video last time it was made
  // Several dishes from one video: each is its own recipe, sharing the id of the first one (groupId) and
  // numbered in the order the video shows them (groupIndex, from 0). Missing for a video with one recipe.
  groupId?: string;
  groupIndex?: number;
  edited?: boolean; // changed by hand: remaking from the video asks first, as it replaces the changes
  scale?: number; // servings chosen on the recipe page, as a multiple of the original (1 = as in the video)
  photoPost?: boolean; // a TikTok slideshow: the recipe is read from its photos each time
  favourite?: boolean;
  rating?: number; // 1–5 stars; missing: not rated
  cooked?: CookedNote[]; // each time you cooked it, newest first
  recipe?: Omit<ExtractedRecipe, 'photoFrame' | 'photoTimeSec' | 'tags' | 'swaps' | 'sections'> & {
    swaps?: Swap[]; // missing on recipes made before swaps existed
    // Parts of the dish (sauce, coating...) with where their ingredients start. Missing on recipes made before
    // the app grouped ingredients; [] once checked and found to be one part.
    sections?: Section[];
  };
};

// How recipes are saved on the phone (version 2): each recipe under its own key, so a change saves only that
// recipe instead of the whole book.
//   recipe:<id>       one recipe, as JSON
//   recipes:index     the recipe ids in the book's order, as a JSON list
//   storage:version   '2' once the book has moved to this layout
// Version 1 kept the whole book as one list under recipes:v1. Moving to version 2 copies it into the new keys,
// reads every one back to check it, keeps the old list as recipes:v1:migrated, and only then removes recipes:v1.
const V1_KEY = 'recipes:v1';
const V1_KEPT_KEY = 'recipes:v1:migrated';
const INDEX_KEY = 'recipes:index';
const VERSION_KEY = 'storage:version';
const RECIPE_PREFIX = 'recipe:';
const recipeKey = (id: string) => RECIPE_PREFIX + id;

// The saved recipes couldn't be read. The app must not save over them: an empty list would replace the book.
export class LoadError extends Error {}

// What is saved now (key -> JSON, and the order), so each save writes only what changed.
let saved = new Map<string, string>();
let savedOrder = '[]';
// Saves run one after another, in the order they were asked for.
let queue: Promise<void> = Promise.resolve();

function parseList(raw: string): unknown[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new LoadError('Your saved recipes are damaged.');
  }
  if (!Array.isArray(parsed)) throw new LoadError('Your saved recipes are damaged.');
  return parsed;
}

// Copies the version 1 list into per-recipe keys, checking every key reads back exactly as written.
// If anything fails, recipes:v1 is left as it was and the move is tried again next time.
async function migrateFromV1(): Promise<void> {
  const raw = await AsyncStorage.getItem(V1_KEY);
  if (raw) {
    const list = parseList(raw) as Recipe[];
    if (list.some((r) => !r || typeof r.id !== 'string')) throw new LoadError('Your saved recipes are damaged.');
    const entries = list.map((r): [string, string] => [recipeKey(r.id), JSON.stringify(r)]);
    const order = JSON.stringify(list.map((r) => r.id));
    await AsyncStorage.multiSet([...entries, [INDEX_KEY, order]]);
    const back = await AsyncStorage.multiGet([...entries.map(([k]) => k), INDEX_KEY]);
    const expected = new Map([...entries, [INDEX_KEY, order]]);
    if (back.some(([k, v]) => v !== expected.get(k))) {
      throw new LoadError("Your recipes couldn't be moved to the new storage. Nothing was lost; it'll try again.");
    }
    await AsyncStorage.setItem(V1_KEPT_KEY, raw);
  }
  await AsyncStorage.setItem(VERSION_KEY, '2');
  if (raw) await AsyncStorage.removeItem(V1_KEY);
}

// Throws LoadError if the saved recipes can't be read.
export async function loadRecipes(): Promise<Recipe[]> {
  let recipes: Recipe[];
  try {
    if ((await AsyncStorage.getItem(VERSION_KEY)) !== '2') await migrateFromV1();
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(RECIPE_PREFIX));
    const [pairs, orderRaw] = await Promise.all([AsyncStorage.multiGet(keys), AsyncStorage.getItem(INDEX_KEY)]);
    const byId = new Map<string, Recipe>();
    saved = new Map();
    for (const [key, raw] of pairs) {
      if (raw === null) continue;
      let r: Recipe;
      try {
        r = JSON.parse(raw);
      } catch {
        throw new LoadError('Some of your saved recipes are damaged.');
      }
      if (!r || typeof r.id !== 'string') throw new LoadError('Some of your saved recipes are damaged.');
      byId.set(r.id, r);
      saved.set(key, raw);
    }
    // Every saved recipe is shown, in the saved order; any missing from the order (e.g. the app closed between
    // saving a recipe and saving the order) go first, newest first.
    const order = orderRaw ? (parseList(orderRaw).filter((id) => typeof id === 'string') as string[]) : [];
    const listed = order.filter((id) => byId.has(id));
    const listedSet = new Set(listed);
    const unlisted = [...byId.values()].filter((r) => !listedSet.has(r.id)).sort((x, y) => y.addedAt - x.addedAt);
    recipes = [...unlisted, ...listed.map((id) => byId.get(id)!)];
    savedOrder = orderRaw ?? '[]';
  } catch (e) {
    throw e instanceof LoadError ? e : new LoadError("Couldn't read your saved recipes.");
  }
  // A recipe still 'processing' when the app closed was interrupted.
  return recipes.map((r) =>
    r.status === 'processing'
      ? { ...r, status: 'error', error: 'Interrupted. Open it and tap Make recipe.', progress: undefined }
      : r,
  );
}

// Moves the saved recipes, whatever their state, under one other key so restoring a backup over unreadable data
// can be undone, and leaves an empty version 2 book to restore into.
export async function setAsideSavedRecipes(): Promise<void> {
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(RECIPE_PREFIX) || k === INDEX_KEY || k === V1_KEY);
  const pairs = await AsyncStorage.multiGet(keys);
  const kept = Object.fromEntries(pairs.filter(([, v]) => v !== null));
  if (Object.keys(kept).length) await AsyncStorage.setItem(`recipes:set-aside-${Date.now()}`, JSON.stringify(kept));
  await AsyncStorage.setItem(VERSION_KEY, '2');
  await AsyncStorage.multiRemove(keys);
  saved = new Map();
  savedOrder = '[]';
}

// Saves the book: writes recipes that changed, removes deleted ones, and the order if it changed.
export function saveRecipes(recipes: Recipe[]): Promise<void> {
  const run = queue.then(async () => {
    const next = new Map(recipes.map((r): [string, string] => [recipeKey(r.id), JSON.stringify(r)]));
    const order = JSON.stringify(recipes.map((r) => r.id));
    const changed = [...next].filter(([k, v]) => saved.get(k) !== v);
    const removed = [...saved.keys()].filter((k) => !next.has(k));
    // New and changed recipes first, then the order, then deletions: if the app closes part way, nothing is lost.
    if (changed.length) await AsyncStorage.multiSet(changed);
    if (order !== savedOrder) await AsyncStorage.setItem(INDEX_KEY, order);
    if (removed.length) await AsyncStorage.multiRemove(removed);
    saved = next;
    savedOrder = order;
  });
  queue = run.catch(() => {}); // a failed save doesn't block later ones; they write whatever still differs
  return run;
}

// The recipes made from the same video as this one, in the video's order (just this one for most videos).
export function groupOf(recipes: Recipe[], recipe: Recipe): Recipe[] {
  const key = recipe.groupId ?? recipe.id;
  const members = recipes.filter((r) => r.id === key || r.groupId === key);
  return members.length > 1 ? members.sort((a, b) => (a.groupIndex ?? 0) - (b.groupIndex ?? 0)) : [recipe];
}
