// Photos of a recipe (a cookbook page, a handwritten card) picked from the phone. They're kept with the recipe,
// in Paths.document/imports/<recipe id>/, so it can be made again later, and deleted with it.
import { Directory, File, Paths } from 'expo-file-system';
import type { VideoFrame } from '../listen';
import { imageType } from '../videoPage';

const MAX_PHOTOS = 6;
const MAX_BYTES = 3.5 * 1024 * 1024; // the same limit as photo posts, a sensible size to send to the AI

function folder(recipeId: string): Directory {
  return new Directory(Paths.document, 'imports', recipeId);
}

// Opens the phone's picker for photos. Returns the picked files, or null if cancelled.
export async function pickRecipePhotos(): Promise<File[] | null> {
  const picked = await File.pickFileAsync({ multipleFiles: true, mimeTypes: ['image/*'] });
  if (picked.canceled || !picked.result) return null;
  return picked.result;
}

// Copies the photos the AI can read into the recipe's folder. Throws if none of them can be used.
export async function savePagePhotos(recipeId: string, files: File[]): Promise<void> {
  const dir = folder(recipeId);
  if (!dir.exists) dir.create({ intermediates: true });
  let saved = 0;
  for (const f of files.slice(0, MAX_PHOTOS)) {
    try {
      if (f.size > MAX_BYTES) continue;
      const head = await f.bytes();
      const type = imageType(head.slice(0, 16));
      if (!type) continue;
      await f.copy(new File(dir, `page-${saved}.${type.split('/')[1]}`));
      saved++;
    } catch {
      // skip this one
    }
  }
  if (!saved) {
    deletePagePhotos(recipeId);
    throw new Error('Those photos can’t be read. Use JPEG or PNG photos under 3.5 MB.');
  }
}

export function loadPagePhotos(recipeId: string): VideoFrame[] {
  const dir = folder(recipeId);
  if (!dir.exists) return [];
  return dir
    .list()
    .filter((x): x is File => x instanceof File)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((file) => ({ file, mediaType: /\.png$/.test(file.name) ? 'image/png' : /\.webp$/.test(file.name) ? 'image/webp' : /\.gif$/.test(file.name) ? 'image/gif' : 'image/jpeg' }));
}

export function deletePagePhotos(recipeId: string): void {
  try {
    const dir = folder(recipeId);
    if (dir.exists) dir.delete();
  } catch {
    // nothing to clean up
  }
}
