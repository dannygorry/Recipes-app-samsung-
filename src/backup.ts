// Backups: every recipe (with its photo), the shopping list and the meal plan in one file.
// - "Back up now" shares the file, so it can be saved to Google Drive, email, etc.
// - Auto backup keeps the file up to date in a folder you pick once.
// - Restore reads a backup file and adds back whatever isn't already in the app.
// API keys are never in a backup.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as z from 'zod/v4';
import { countNew, readPlan, type MealPlan } from './mealPlan';
import { CATEGORIES, type ShoppingEntry } from './shopping';
import type { Recipe } from './storage';

export const BACKUP_NAME = 'Recipe Reels backup.json';
const FOLDER_KEY = 'backup:folder';
const LAST_KEY = 'backup:last';

export type BackupFile = {
  app: 'recipe-reels';
  version: 1;
  savedAt: number;
  recipes: Recipe[];
  shopping: ShoppingEntry[];
  photos: Record<string, string>; // recipe id -> photo as base64 JPEG
  mealPlan?: MealPlan; // missing in backups made before the meal plan
};

export type BackupStatus = { folderUri: string | null; folderName: string | null; lastAt: number | null };

function fs(): typeof import('expo-file-system') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when needed, on purpose
  return require('expo-file-system');
}

// Photos don't change once saved, so each is read only once per app run.
const photoCache = new Map<string, string>();

async function photoBase64(uri: string): Promise<string | null> {
  if (photoCache.has(uri)) return photoCache.get(uri)!;
  try {
    const file = new (fs().File)(uri);
    if (!file.exists) return null;
    const data = await file.base64();
    photoCache.set(uri, data);
    return data;
  } catch {
    return null;
  }
}

export async function makeBackup(recipes: Recipe[], shopping: ShoppingEntry[], mealPlan: MealPlan): Promise<string> {
  const photos: Record<string, string> = {};
  const kept = recipes.map((r) =>
    // A recipe being made right now is saved as it was before, ready to make again.
    r.status === 'processing' ? { ...r, status: 'error' as const, error: 'Interrupted. Tap Try again.', progress: undefined } : r,
  );
  for (const r of kept) {
    if (r.photoUri?.startsWith('file:')) {
      const data = await photoBase64(r.photoUri);
      if (data) photos[r.id] = data;
    }
  }
  const file: BackupFile = { app: 'recipe-reels', version: 1, savedAt: Date.now(), recipes: kept, shopping, photos, mealPlan };
  return JSON.stringify(file);
}

// What a backup must hold for each recipe and shopping item. Anything else in them is kept as it is.
const str = z.string();
const strList = z.array(z.string());
const RecipeEntry = z.looseObject({
  id: str,
  url: str,
  source: z.enum(['TikTok', 'Instagram', 'Other', 'Photo']),
  addedAt: z.number(),
  status: z.enum(['processing', 'ready', 'needs-caption', 'needs-key', 'error']).optional(),
  tags: strList.optional(),
  photoUri: str.optional(),
  groupId: str.optional(),
  groupIndex: z.number().optional(),
  scale: z.number().positive().optional(),
  recipe: z.looseObject({ title: str, ingredients: strList, steps: strList }).optional(),
});
// Only the name is needed to put an item back on the list; anything missing or unknown gets a plain default.
const ShoppingItem = z
  .looseObject({
    id: str,
    name: str,
    line: str.optional(),
    amount: z.number().nullable().catch(null),
    unit: str.nullable().catch(null),
    category: z.enum(CATEGORIES).catch('Other'),
    checked: z.boolean().catch(false),
    addedAt: z.number().catch(0),
  })
  .transform((i) => ({ ...i, line: i.line ?? i.name }));
const BackupShape = z.object({
  app: z.literal('recipe-reels'),
  version: z.number(),
  savedAt: z.number().optional(),
  recipes: z.array(z.unknown()),
  shopping: z.array(z.unknown()).optional(),
  photos: z.record(z.string(), z.unknown()).optional(),
  mealPlan: z.unknown().optional(),
});

// Reads a backup file. Recipes and items that aren't whole (e.g. the file was edited by hand) are left out and
// counted in `skipped`, so one bad entry doesn't stop the rest coming back.
export function readBackup(text: string): BackupFile & { skipped: number } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a Recipe Reels backup.");
  }
  const b = BackupShape.safeParse(data);
  if (!b.success) throw new Error("That file isn't a Recipe Reels backup.");
  if (b.data.version > 1) throw new Error('That backup was made by a newer version of the app. Update the app first.');
  let skipped = 0;
  const keep = <T>(schema: z.ZodType<T>, list: unknown[]): T[] =>
    list.flatMap((x) => {
      const r = schema.safeParse(x);
      if (!r.success) skipped++;
      return r.success ? [r.data] : [];
    });
  const recipes = keep(RecipeEntry, b.data.recipes) as Recipe[];
  const shopping = keep(ShoppingItem, b.data.shopping ?? []) as ShoppingEntry[];
  const photos: Record<string, string> = {};
  for (const [id, data] of Object.entries(b.data.photos ?? {})) if (typeof data === 'string') photos[id] = data;
  const mealPlan = readPlan(b.data.mealPlan);
  return { app: 'recipe-reels', version: 1, savedAt: b.data.savedAt ?? 0, recipes, shopping, photos, mealPlan, skipped };
}

// What restoring would add: recipes not already in the app (same id or same link), shopping items not
// already on the list, and planned days for recipes the app will have. Nothing in the app is changed or removed. Every dish from a video with several shares
// its link, so a video already in the app is skipped whole: its dishes aren't added twice.
export function planRestore(
  backup: BackupFile,
  recipes: Recipe[],
  shopping: ShoppingEntry[],
  mealPlan: MealPlan = {},
): { recipes: Recipe[]; shopping: ShoppingEntry[]; mealPlan: MealPlan; planned: number } {
  const ids = new Set(recipes.map((r) => r.id));
  const urls = new Set(recipes.map((r) => r.url));
  const newRecipes = backup.recipes.filter((r) => !ids.has(r.id) && !urls.has(r.url));
  const shopIds = new Set(shopping.map((i) => i.id));
  const newShopping = backup.shopping.filter((i) => !shopIds.has(i.id));
  const known = new Set([...ids, ...newRecipes.map((r) => r.id)]);
  const newPlan = readPlan(
    Object.fromEntries(Object.entries(backup.mealPlan ?? {}).map(([day, list]) => [day, list.filter((id) => known.has(id))])),
  );
  return { recipes: newRecipes, shopping: newShopping, mealPlan: newPlan, planned: countNew(mealPlan, newPlan) };
}

// Writes the restored recipes' photos back to the phone and points the recipes at them.
export async function restorePhotos(recipes: Recipe[], photos: Record<string, string>): Promise<Recipe[]> {
  const { Directory, File, Paths } = fs();
  const dir = new Directory(Paths.document, 'photos');
  if (!dir.exists) dir.create();
  const out: Recipe[] = [];
  for (const r of recipes) {
    const data = photos[r.id];
    if (data) {
      try {
        const file = new File(dir, `${r.id}-${Date.now()}.jpg`);
        await file.write(data, { encoding: 'base64' });
        out.push({ ...r, photoUri: file.uri });
        continue;
      } catch {
        // fall through: keep the recipe without its photo
      }
    }
    out.push({ ...r, photoUri: r.photoUri?.startsWith('file:') ? undefined : r.photoUri });
  }
  return out;
}

function dateStamp(t: number): string {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Opens Android's share sheet with the backup, e.g. to save it to Google Drive.
export async function shareBackup(json: string): Promise<void> {
  const { File, Paths } = fs();
  const file = new File(Paths.cache, `Recipe Reels backup ${dateStamp(Date.now())}.json`);
  if (file.exists) file.delete();
  file.create();
  await file.write(json);
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when needed, on purpose
  const Sharing: typeof import('expo-sharing') = require('expo-sharing');
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Save your backup' });
  await setLast(Date.now());
}

// Lets you pick a backup file. Returns its text, or null if you cancelled.
export async function pickBackupFile(): Promise<string | null> {
  const { File } = fs();
  const picked = await File.pickFileAsync({ mimeTypes: ['application/json', 'application/octet-stream', 'text/plain', '*/*'] });
  if (picked.canceled || !picked.result) return null;
  return picked.result.text();
}

// --- Auto backup to a folder ---

export async function getBackupStatus(): Promise<BackupStatus> {
  const [folderUri, last] = await Promise.all([AsyncStorage.getItem(FOLDER_KEY), AsyncStorage.getItem(LAST_KEY)]);
  return { folderUri, folderName: folderUri ? folderName(folderUri) : null, lastAt: last ? +last : null };
}

async function setLast(t: number): Promise<void> {
  await AsyncStorage.setItem(LAST_KEY, String(t));
}

// "content://.../tree/primary%3ADocuments%2FRecipes" -> "Documents/Recipes"
export function folderName(uri: string): string {
  const tree = decodeURIComponent(uri.split('/tree/')[1] ?? uri).split('/document/')[0];
  const path = tree.includes(':') ? tree.slice(tree.indexOf(':') + 1) : tree;
  return path || 'Phone storage';
}

// Asks for a folder (Android remembers the permission) and saves a backup in it straight away.
// Returns false if you cancelled.
export async function chooseBackupFolder(json: string): Promise<boolean> {
  const { Directory } = fs();
  let dir: InstanceType<typeof Directory>;
  try {
    dir = await Directory.pickDirectoryAsync();
  } catch {
    return false;
  }
  if (!dir?.uri) return false;
  await writeToFolder(dir.uri, json);
  await AsyncStorage.setItem(FOLDER_KEY, dir.uri);
  return true;
}

export async function stopAutoBackup(): Promise<void> {
  await AsyncStorage.removeItem(FOLDER_KEY);
}

// Saves the backup in the chosen folder, if there is one. Writes a new file first and only removes older copies
// once it's complete, so a failure halfway never leaves the folder without a full backup.
export async function autoBackup(make: () => Promise<string>): Promise<boolean> {
  const folderUri = await AsyncStorage.getItem(FOLDER_KEY);
  if (!folderUri) return false;
  await writeToFolder(folderUri, await make());
  return true;
}

async function writeToFolder(folderUri: string, json: string): Promise<void> {
  const { Directory, File } = fs();
  const dir = new Directory(folderUri);
  const isFile = (x: unknown): x is InstanceType<typeof File> => x instanceof File;
  // The backup file and any "(saving)" copies left by earlier runs (folders that can't rename keep those).
  const older = dir
    .list()
    .filter(isFile)
    .filter((f) => f.name === BACKUP_NAME || f.name.startsWith('Recipe Reels backup (saving)'));
  const fresh = dir.createFile('Recipe Reels backup (saving).json', 'application/json');
  try {
    await fresh.write(json);
  } catch (e) {
    try {
      fresh.delete();
    } catch {}
    throw e;
  }
  // The new copy is complete: only now remove the older ones.
  for (const f of older) {
    try {
      f.delete();
    } catch {}
  }
  try {
    fresh.rename(BACKUP_NAME);
  } catch {
    // Some folders can't rename files; the "(saving)" copy is still a complete backup and restores fine.
  }
  await setLast(Date.now());
}
