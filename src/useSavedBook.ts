// The recipe book, shopping list and meal plan as saved on the phone: loading, saving every change, auto backup and
// restoring. Nothing is saved, or backed up, over data that couldn't be read.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { autoBackup, makeBackup } from './backup';
import type { Book } from './import/pipeline';
import { loadMealPlan, mergePlans, saveMealPlan, type MealPlan } from './mealPlan';
import { loadShopping, saveShopping, type ShoppingEntry } from './shopping';
import { loadRecipes, LoadError, saveRecipes, setAsideSavedRecipes, type Recipe } from './storage';

type Notify = (text: string, isError: boolean) => void;

// A value loaded once, then saved on every change. While it hasn't been read, or couldn't be, changes aren't saved
// over it.
function useSavedValue<T>(initial: T, load: () => Promise<T>, save: (value: T) => Promise<void>, what: string, notify: Notify) {
  const [value, setState] = useState<T>(initial);
  const ref = useRef<T>(initial);
  const loadedRef = useRef(false);
  const set = useCallback(
    (next: T) => {
      ref.current = next;
      setState(next);
      if (!loadedRef.current) {
        notify(`Your saved ${what} couldn't be read, so changes aren't saved.`, true);
        return;
      }
      save(next).catch(() => notify(`Could not save the ${what}.`, true));
    },
    [notify, save, what],
  );
  useEffect(() => {
    load()
      .then((saved) => {
        ref.current = saved;
        loadedRef.current = true;
        setState(saved);
      })
      .catch(() => notify(`Your saved ${what} couldn't be read.`, true));
  }, [load, notify, what]);
  return { value, ref, loadedRef, set };
}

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

  const saved = useSavedValue<ShoppingEntry[]>([], loadShopping, saveShopping, 'shopping list', notify);
  const { value: shopping, ref: shoppingRef, set: setShopping } = saved;
  const plan = useSavedValue<MealPlan>({}, loadMealPlan, saveMealPlan, 'meal plan', notify);
  const { value: mealPlan, ref: mealPlanRef, set: setMealPlan } = plan;

  // Load once, then save every change.
  useEffect(() => {
    loadSaved();
  }, [loadSaved]);
  useEffect(() => {
    if (loaded) saveRecipes(recipes).catch(() => notify('Could not save.', true));
  }, [recipes, loaded, notify]);

  // Auto backup: once things settle after a change (and nothing is being made), the backup file in the chosen
  // folder is brought up to date. Also when the app goes to the background, if a backup is due.
  const backupDue = useRef(false);
  const runBackup = useCallback(async () => {
    // Never back up a book or list that wasn't read: it would replace a good backup with an empty one.
    if (!loadedRef.current || !saved.loadedRef.current || !plan.loadedRef.current) return;
    if (!backupDue.current || recipesRef.current.some((r) => r.status === 'processing')) return;
    backupDue.current = false;
    try {
      await autoBackup(() => makeBackup(recipesRef.current, shoppingRef.current, mealPlanRef.current));
    } catch {
      backupDue.current = true; // e.g. the folder was deleted; try again next time
    }
  }, [saved.loadedRef, plan.loadedRef, shoppingRef, mealPlanRef]);
  useEffect(() => {
    if (!loaded) return;
    backupDue.current = true;
    const t = setTimeout(runBackup, 20000);
    return () => clearTimeout(t);
  }, [recipes, shopping, mealPlan, loaded, runBackup]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') runBackup();
    });
    return () => sub.remove();
  }, [runBackup]);

  // Adds recipes, shopping items and planned days from a backup (only ones not already here).
  // If the saved recipes couldn't be read, they're first copied aside, so the restore can be undone.
  const restore = useCallback(
    async (restored: Recipe[], items: ShoppingEntry[], planned: MealPlan) => {
      if (!loadedRef.current) {
        await setAsideSavedRecipes();
        setLoadError(null);
        markLoaded();
      }
      setRecipes((prev) => [...prev, ...restored].sort((a, b) => b.addedAt - a.addedAt));
      if (items.length) setShopping([...shoppingRef.current, ...items]);
      if (Object.keys(planned).length) setMealPlan(mergePlans(mealPlanRef.current, planned));
    },
    [setRecipes, setShopping, setMealPlan, shoppingRef, mealPlanRef, markLoaded],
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
    mealPlan,
    mealPlanRef,
    setMealPlan,
    restore,
  };
}
