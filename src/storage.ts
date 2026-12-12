import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ExtractedRecipe, Section, Swap } from './ai';
import type { Source } from './links';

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
  recipe?: Omit<ExtractedRecipe, 'photoFrame' | 'photoTimeSec' | 'tags' | 'swaps' | 'sections'> & {
    swaps?: Swap[]; // missing on recipes made before swaps existed
    // Parts of the dish (sauce, coating...) with where their ingredients start. Missing on recipes made before
    // the app grouped ingredients; [] once checked and found to be one part.
    sections?: Section[];
  };
};

const KEY = 'recipes:v1';

// The saved recipes couldn't be read. The app must not save over them: an empty list would replace the book.
export class LoadError extends Error {}

// Throws LoadError if the saved recipes can't be read or aren't a list.
export async function loadRecipes(): Promise<Recipe[]> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(KEY);
  } catch {
    throw new LoadError("Couldn't read your saved recipes.");
  }
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new LoadError('Your saved recipes are damaged.');
  }
  if (!Array.isArray(parsed)) throw new LoadError('Your saved recipes are damaged.');
  // A recipe still 'processing' when the app closed was interrupted.
  return parsed.map((r: Recipe) =>
    r.status === 'processing'
      ? { ...r, status: 'error', error: 'Interrupted. Open it and tap Make recipe.', progress: undefined }
      : r,
  );
}

// Keeps a copy of the saved recipes under another name, so restoring a backup over unreadable data can be undone.
export async function setAsideSavedRecipes(): Promise<void> {
  const raw = await AsyncStorage.getItem(KEY);
  if (raw) await AsyncStorage.setItem(`${KEY}:set-aside-${Date.now()}`, raw);
}

export async function saveRecipes(recipes: Recipe[]): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(recipes));
}

// The recipes made from the same video as this one, in the video's order (just this one for most videos).
export function groupOf(recipes: Recipe[], recipe: Recipe): Recipe[] {
  const key = recipe.groupId ?? recipe.id;
  const members = recipes.filter((r) => r.id === key || r.groupId === key);
  return members.length > 1 ? members.sort((a, b) => (a.groupIndex ?? 0) - (b.groupIndex ?? 0)) : [recipe];
}
