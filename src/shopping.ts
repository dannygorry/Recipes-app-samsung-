// The shopping list: ingredient lines from recipes, plus anything typed in by hand.
import AsyncStorage from '@react-native-async-storage/async-storage';

export type ShoppingItem = {
  id: string;
  text: string;
  checked: boolean;
  recipeId?: string; // missing for items typed in by hand
  recipeTitle?: string;
  addedAt: number;
};

const KEY = 'shopping:v1';

export async function loadShopping(): Promise<ShoppingItem[]> {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveShopping(items: ShoppingItem[]): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(items));
}

let counter = 0;
function newId(): string {
  counter = (counter + 1) % 1000;
  return `${Date.now()}-${counter}`;
}

// Adds lines from a recipe, skipping ones from that recipe that are still on the list unticked.
// Returns the new list and how many were added.
export function addFromRecipe(
  items: ShoppingItem[],
  recipe: { id: string; title: string },
  lines: string[],
): { items: ShoppingItem[]; added: number } {
  const open = new Set(items.filter((i) => i.recipeId === recipe.id && !i.checked).map((i) => key(i.text)));
  const now = Date.now();
  const fresh: ShoppingItem[] = [];
  for (const text of lines) {
    const k = key(text);
    if (!k || open.has(k)) continue;
    open.add(k);
    fresh.push({ id: newId(), text: text.trim(), checked: false, recipeId: recipe.id, recipeTitle: recipe.title, addedAt: now });
  }
  // Ticked lines from this recipe are replaced, so the list doesn't keep last week's shop.
  const keep = fresh.length ? items.filter((i) => !(i.recipeId === recipe.id && i.checked && lines.some((l) => key(l) === key(i.text)))) : items;
  return { items: [...keep, ...fresh], added: fresh.length };
}

export function addOwnItem(items: ShoppingItem[], text: string): ShoppingItem[] {
  const t = text.trim();
  if (!t) return items;
  return [...items, { id: newId(), text: t, checked: false, addedAt: Date.now() }];
}

export type ShoppingGroup = { recipeId?: string; title: string; items: ShoppingItem[] };

// Own items first, then one group per recipe in the order they were added. Ticked items sink to the bottom.
export function groupShopping(items: ShoppingItem[]): ShoppingGroup[] {
  const groups = new Map<string, ShoppingGroup>();
  for (const item of items) {
    const k = item.recipeId ?? '';
    if (!groups.has(k)) groups.set(k, { recipeId: item.recipeId, title: item.recipeTitle ?? 'My items', items: [] });
    groups.get(k)!.items.push(item);
  }
  const all = [...groups.values()].sort((a, b) => (a.recipeId ? 1 : 0) - (b.recipeId ? 1 : 0));
  for (const g of all) g.items.sort((a, b) => Number(a.checked) - Number(b.checked));
  return all;
}

// Plain text for sending the list to someone.
export function shoppingText(items: ShoppingItem[]): string {
  return groupShopping(items.filter((i) => !i.checked))
    .map((g) => `${g.title}\n${g.items.map((i) => `• ${i.text}`).join('\n')}`)
    .join('\n\n');
}

function key(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}
