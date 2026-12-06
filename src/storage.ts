import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Source } from './links';

export type Recipe = {
  id: string;
  url: string;
  source: Source;
  addedAt: number;
};

const KEY = 'recipes:v1';

export async function loadRecipes(): Promise<Recipe[]> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveRecipes(recipes: Recipe[]): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(recipes));
}
