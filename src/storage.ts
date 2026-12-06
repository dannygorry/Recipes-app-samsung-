import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ExtractedRecipe } from './ai';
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
  author?: string;
  thumbnailUrl?: string;
  recipe?: Omit<ExtractedRecipe, 'isRecipe'>;
};

const KEY = 'recipes:v1';

export async function loadRecipes(): Promise<Recipe[]> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // A recipe still 'processing' when the app closed was interrupted.
    return parsed.map((r: Recipe) =>
      r.status === 'processing' ? { ...r, status: 'error', error: 'Interrupted. Tap Try again.' } : r,
    );
  } catch {
    return [];
  }
}

export async function saveRecipes(recipes: Recipe[]): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(recipes));
}
