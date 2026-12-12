// Starts making recipes, never the same one twice at once, and retries failed ones by themselves when the app
// starts or comes back to the front, within the limits in retry.ts.
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { setNetworkWaiter } from '../ai';
import { deleteLeftoverMedia } from '../listen';
import { upgradeOldRecipes } from '../migrations';
import { dueForRetry } from '../retry';
import { makeRecipeFrom, type Book, type MakeOptions } from './pipeline';

// While the app is in the background Android may cut it off the internet; network retries wait until it's open.
setNetworkWaiter(
  () =>
    new Promise((resolve) => {
      if (AppState.currentState === 'active') {
        setTimeout(resolve, 3000);
        return;
      }
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') {
          sub.remove();
          setTimeout(resolve, 1500);
        }
      });
    }),
);

export function useRecipeMaker(book: Book, loaded: boolean) {
  const making = useRef(new Set<string>());

  // Videos, audio and stills left behind if the app was closed while making a recipe. Runs before any
  // recipe is started, as those wait for the book to load.
  useEffect(() => deleteLeftoverMedia(), []);

  const makeRecipe = useCallback(
    async function make(id: string, opts: MakeOptions = {}): Promise<void> {
      const current = book.get().find((r) => r.id === id);
      if (!current) return;
      // A dish from a video with several: the whole video is remade from its first recipe.
      if (current.groupId && current.groupId !== id && book.get().some((r) => r.id === current.groupId)) {
        return make(current.groupId, opts);
      }
      if (making.current.has(id)) return;
      making.current.add(id);
      try {
        await makeRecipeFrom(book, id, current, opts);
      } finally {
        making.current.delete(id);
      }
    },
    [book],
  );

  // Once loaded: links saved before recipes existed, recipes waiting for a key, and failed ones that are due
  // another try (one at a time, for the free tier's limits). Then the clean-ups for older recipes.
  const started = useRef(false);
  useEffect(() => {
    if (!loaded || started.current) return;
    started.current = true;
    const now = Date.now();
    const retry = book.get().filter((r) => !r.status || r.status === 'needs-key' || dueForRetry(r, now));
    (async () => {
      for (const r of retry) await makeRecipe(r.id, { relisten: true, auto: true });
      await upgradeOldRecipes(book);
    })();
  }, [loaded, book, makeRecipe]);

  // Whenever the app comes back to the front, retry failed recipes that are due another try
  // (e.g. lost connection in the background).
  const retrying = useRef(false);
  useEffect(() => {
    if (!loaded) return;
    const sub = AppState.addEventListener('change', async (state) => {
      if (state !== 'active' || retrying.current) return;
      retrying.current = true;
      try {
        for (const r of book.get().filter((x) => dueForRetry(x, Date.now()))) {
          const latest = book.get().find((x) => x.id === r.id);
          if (latest && dueForRetry(latest, Date.now())) await makeRecipe(r.id, { relisten: true, auto: true });
        }
      } finally {
        retrying.current = false;
      }
    });
    return () => sub.remove();
  }, [loaded, book, makeRecipe]);

  // After a key is added, make the recipes that were waiting for one.
  const retryWaitingForKey = useCallback(() => {
    const waiting = book.get().filter((r) => r.status === 'needs-key');
    (async () => {
      for (const r of waiting) await makeRecipe(r.id);
      await upgradeOldRecipes(book);
    })();
  }, [book, makeRecipe]);

  return { makeRecipe, retryWaitingForKey };
}
