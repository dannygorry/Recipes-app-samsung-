// The recipe book and shopping list as saved on the phone: loading, saving every change, auto backup and
// restoring. Nothing is saved, or backed up, over data that couldn't be read.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { autoBackup, makeBackup } from './backup';
import type { Book } from './import/pipeline';
import { loadShopping, saveShopping, type ShoppingEntry } from './shopping';
import { loadRecipes, LoadError, saveRecipes, setAsideSavedRecipes, type Recipe } from './storage';

type Notify = (text: string, isError: boolean) => void;

export function useSavedBook(notify: Notify) {
  const [recipes, setRecipesState] = useState<Recipe[]>([]);
  const recipesRef = useRef<Recipe[]>([]);
  // Changes apply to the ref at once, so code running between renders always sees the latest book.
  const setRecipes = useCallback((next: Recipe[] | ((prev: Recipe[]) => Recipe[])) => {
    recipesRef.current = typeof next === 'function' ? next(recipesRef.current) : next;
    setRecipesState(recipesRef.current);
  }, []);
  const book = useMemo<Book>(
    () => ({
      get: () => recipesRef.current,
      set: setRecipes,
      update: (id, patch) => setRecipes((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r))),
    }),
    [setRecipes],
  );

  // True once the saved recipes were read. Never true after a failed read, so nothing is saved over them.
  const [loaded, setLoaded] = useState(false);
  const loadedRef = useRef(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const markLoaded = useCallback(() => {
    loadedRef.current = true;
    setLoaded(true);
  }, []);
  const loadSaved = useCallback(() => {
    loadRecipes()
      .then((saved) => {
        setRecipes(saved);
        markLoaded();
      })
      .catch((e) => setLoadError(e instanceof LoadError ? e.message : "Couldn't read your saved recipes."));
  }, [setRecipes, markLoaded]);
  const retryLoad = useCallback(() => {
    setLoadError(null);
    loadSaved();
  }, [loadSaved]);

  const [shopping, setShoppingState] = useState<ShoppingEntry[]>([]);
  const shoppingRef = useRef<ShoppingEntry[]>([]);
  // False while the saved list hasn't been read, or couldn't be: then changes aren't saved over it.
  const shoppingLoaded = useRef(false);
  const setShopping = useCallback(
    (next: ShoppingEntry[]) => {
      shoppingRef.current = next;
      setShoppingState(next);
      if (!shoppingLoaded.current) {
        notify("Your saved shopping list couldn't be read, so changes aren't saved.", true);
        return;
      }
      saveShopping(next).catch(() => notify('Could not save the shopping list.', true));
    },
    [notify],
  );

  // Load once, then save every change.
  useEffect(() => {
    loadShopping()
      .then((items) => {
        shoppingRef.current = items;
        shoppingLoaded.current = true;
        setShoppingState(items);
      })
      .catch(() => notify("Your saved shopping list couldn't be read.", true));
    loadSaved();
  }, [loadSaved, notify]);
  useEffect(() => {
    if (loaded) saveRecipes(recipes).catch(() => notify('Could not save.', true));
  }, [recipes, loaded, notify]);

  // Auto backup: once things settle after a change (and nothing is being made), the backup file in the chosen
  // folder is brought up to date. Also when the app goes to the background, if a backup is due.
  const backupDue = useRef(false);
  const runBackup = useCallback(async () => {
    // Never back up a book or list that wasn't read: it would replace a good backup with an empty one.
    if (!loadedRef.current || !shoppingLoaded.current) return;
    if (!backupDue.current || recipesRef.current.some((r) => r.status === 'processing')) return;
    backupDue.current = false;
    try {
      await autoBackup(() => makeBackup(recipesRef.current, shoppingRef.current));
    } catch {
      backupDue.current = true; // e.g. the folder was deleted; try again next time
    }
  }, []);
  useEffect(() => {
    if (!loaded) return;
    backupDue.current = true;
    const t = setTimeout(runBackup, 20000);
    return () => clearTimeout(t);
  }, [recipes, shopping, loaded, runBackup]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') runBackup();
    });
    return () => sub.remove();
  }, [runBackup]);

  // Adds recipes and shopping items from a backup (only ones not already here).
  // If the saved recipes couldn't be read, they're first copied aside, so the restore can be undone.
  const restore = useCallback(
    async (restored: Recipe[], items: ShoppingEntry[]) => {
      if (!loadedRef.current) {
        await setAsideSavedRecipes();
        setLoadError(null);
        markLoaded();
      }
      setRecipes((prev) => [...prev, ...restored].sort((a, b) => b.addedAt - a.addedAt));
      if (items.length) setShopping([...shoppingRef.current, ...items]);
    },
    [setRecipes, setShopping, markLoaded],
  );

  return {
    recipes,
    book,
    loaded,
    loadedRef,
    loadError,
    retryLoad,
    shopping,
    shoppingRef,
    setShopping,
    restore,
  };
}
