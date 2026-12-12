import {
  BarlowCondensed_600SemiBold,
  BarlowCondensed_700Bold,
  BarlowCondensed_800ExtraBold_Italic,
} from '@expo-google-fonts/barlow-condensed';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, useFonts } from '@expo-google-fonts/inter';
import { useIncomingShare } from 'expo-sharing';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ErrorBoundary } from './src/ErrorBoundary';
import { deletePagePhotos, pickRecipePhotos, savePagePhotos } from './src/import/pagePhotos';
import { useImportNotifications } from './src/import/useImportNotifications';
import { useRecipeMaker } from './src/import/useRecipeMaker';
import { InstagramLoginScreen } from './src/instagram';
import { detectSource, extractUrl, photoLink } from './src/links';
import { canListen, deletePhoto } from './src/listen';
import { useBackButton, type Screen } from './src/navigation';
import { HiddenPageBridge } from './src/pageBridge';
import { removeRecipe } from './src/mealPlan';
import { addRecipesToShopping, addToShopping, findSwaps } from './src/recipeActions';
import { CookScreen } from './src/screens/CookScreen';
import { EditRecipeScreen } from './src/screens/EditRecipeScreen';
import { ListScreen } from './src/screens/ListScreen';
import { PlanScreen } from './src/screens/PlanScreen';
import { RecipeScreen } from './src/screens/RecipeScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { ShoppingScreen } from './src/screens/ShoppingScreen';
import { EMPTY_FILTER, normalizeTags, tagCounts, type ListFilter } from './src/search';
import { addOwnItem, itemsLeft } from './src/shopping';
import { groupOf, type Recipe } from './src/storage';
import { useTheme } from './src/theme';
import { useSavedBook } from './src/useSavedBook';

export default function App() {
  const [fontsLoaded] = useFonts({
    BarlowCondensed_600SemiBold,
    BarlowCondensed_700Bold,
    BarlowCondensed_800ExtraBold_Italic,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
  });
  const { c, dark } = useTheme();
  const [screen, setScreen] = useState<Screen>({ name: 'list' });
  const [filter, setFilter] = useState<ListFilter>(EMPTY_FILTER); // kept while viewing a recipe
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const notify = useCallback((text: string, isError: boolean) => setMessage({ text, isError }), []);
  const {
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
  } = useSavedBook(notify);
  const { makeRecipe, retryWaitingForKey } = useRecipeMaker(book, loaded);
  useBackButton(screen, setScreen);
  const openRecipe = useCallback((id: string) => setScreen({ name: 'recipe', id }), []);
  useImportNotifications(recipes, openRecipe);

  // Messages disappear after a few seconds.
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 3500);
    return () => clearTimeout(t);
  }, [message]);

  // Returns true if the text contained a link.
  const addFromText = useCallback(
    (text: string): boolean => {
      if (!loadedRef.current) {
        notify("Your recipes haven't loaded, so new ones can't be added yet.", true);
        return false;
      }
      const url = extractUrl(text);
      if (!url) {
        notify('Paste a full link starting with http(s)://', true);
        return false;
      }
      const existing = book.get().find((r) => r.url === url);
      if (existing) {
        notify('Already in your book.', false);
        setScreen({ name: 'recipe', id: existing.id });
        return true;
      }
      const now = Date.now();
      const recipe: Recipe = { id: `${now}`, url, source: detectSource(url), addedAt: now, status: 'processing' };
      book.set((prev) => [recipe, ...prev]);
      notify('Added. Making the recipe…', false);
      makeRecipe(recipe.id);
      return true;
    },
    [book, loadedRef, makeRecipe, notify],
  );

  // Photos of a recipe picked from the phone. Returns true if a recipe was added.
  const addFromPhotos = useCallback(async (): Promise<boolean> => {
    if (!loadedRef.current) {
      notify("Your recipes haven't loaded, so new ones can't be added yet.", true);
      return false;
    }
    const files = await pickRecipePhotos().catch(() => null);
    if (!files?.length) return false;
    const id = `${Date.now()}`;
    try {
      await savePagePhotos(id, files);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Couldn't use those photos.", true);
      return false;
    }
    const recipe: Recipe = { id, url: photoLink(id), source: 'Photo', addedAt: Date.now(), status: 'processing' };
    book.set((prev) => [recipe, ...prev]);
    notify('Added. Making the recipe…', false);
    makeRecipe(id);
    return true;
  }, [book, loadedRef, makeRecipe, notify]);

  // Links shared to the app from TikTok, Instagram, etc. Handled once the book has loaded.
  const { sharedPayloads, clearSharedPayloads } = useIncomingShare();
  const handledShare = useRef(false);
  useEffect(() => {
    if (!loaded || sharedPayloads.length === 0) {
      handledShare.current = false;
      return;
    }
    if (handledShare.current) return;
    handledShare.current = true;
    const found = sharedPayloads.some((p) => extractUrl(p.value) && addFromText(p.value));
    // Reacting to a share from another app (outside React) is what this effect is for.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!found) notify('That share had no link in it.', true);
    clearSharedPayloads();
  }, [sharedPayloads, loaded, addFromText, clearSharedPayloads, notify]);

  const open = screen.name === 'recipe' ? recipes.find((r) => r.id === screen.id) : undefined;
  const editing = screen.name === 'edit' ? recipes.find((r) => r.id === screen.id && r.recipe) : undefined;
  const cooking = screen.name === 'cook' ? recipes.find((r) => r.id === screen.id && r.recipe) : undefined;
  const toList = () => setScreen({ name: 'list' });

  // After logging in to Instagram, retry the Instagram recipes that couldn't be read.
  const onInstagramDone = (connected: boolean) => {
    if (screen.name === 'instagram') setScreen(screen.back);
    if (!connected) return;
    book
      .get()
      .filter(
        (r) =>
          r.source === 'Instagram' &&
          r.status !== 'processing' &&
          (!r.caption || (r.transcript === undefined && !r.watched)),
      )
      .forEach((r) => makeRecipe(r.id, { relisten: true }));
  };
  const unticked = useMemo(() => itemsLeft(shopping), [shopping]);

  if (!fontsLoaded) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  return (
    <SafeAreaProvider>
      <KeyboardProvider>
        <ErrorBoundary onReset={toList}>
          {editing ? (
            <EditRecipeScreen
              recipe={editing}
              onCancel={() => setScreen({ name: 'recipe', id: editing.id })}
              onSave={(content) => {
                // Marked metric and with amounts in the steps, so the background passes never rewrite what you typed.
                book.update(editing.id, { recipe: content, edited: true, metric: true, stepAmounts: true });
                setScreen({ name: 'recipe', id: editing.id });
              }}
            />
          ) : cooking ? (
            <CookScreen
              recipe={cooking}
              scale={cooking.scale ?? 1}
              onClose={() => setScreen({ name: 'recipe', id: cooking.id })}
            />
          ) : screen.name === 'instagram' ? (
            <InstagramLoginScreen onDone={onInstagramDone} />
          ) : screen.name === 'settings' ? (
            <SettingsScreen
              onBack={toList}
              getData={() => ({ recipes: book.get(), shopping: shoppingRef.current, mealPlan: mealPlanRef.current })}
              onRestore={restore}
              onKeySaved={retryWaitingForKey}
              onConnectInstagram={() => setScreen({ name: 'instagram', back: { name: 'settings' } })}
            />
          ) : screen.name === 'plan' ? (
            <PlanScreen
              recipes={recipes}
              plan={mealPlan}
              onChange={setMealPlan}
              onOpenRecipe={(id) => setScreen({ name: 'recipe', id, back: { name: 'plan' } })}
              onAddToShopping={(ids) => addRecipesToShopping(book, () => shoppingRef.current, setShopping, ids)}
              onOpenShopping={() => setScreen({ name: 'shopping' })}
              onBack={toList}
            />
          ) : screen.name === 'shopping' ? (
            <ShoppingScreen
              items={shopping}
              onBack={toList}
              onToggle={(ids, checked) =>
                setShopping(shoppingRef.current.map((i) => (ids.includes(i.id) ? { ...i, checked } : i)))
              }
              onRemove={(ids) => setShopping(shoppingRef.current.filter((i) => !ids.includes(i.id)))}
              onRemoveRecipe={(recipeId) => setShopping(shoppingRef.current.filter((i) => i.recipeId !== recipeId))}
              onAdd={(text) => setShopping(addOwnItem(shoppingRef.current, text))}
              onClear={(onlyTicked) => setShopping(onlyTicked ? shoppingRef.current.filter((i) => !i.checked) : [])}
              onOpenRecipe={(id) => {
                if (book.get().some((r) => r.id === id)) setScreen({ name: 'recipe', id });
              }}
            />
          ) : open ? (
            <RecipeScreen
              key={open.id}
              recipe={open}
              onAddToShopping={async (lines) => {
                const title = open.recipe?.title ?? 'Recipe';
                const result = await addToShopping(() => shoppingRef.current, { id: open.id, title }, lines);
                if (!result) return 0;
                setShopping(result.items);
                return result.added;
              }}
              onOpenShopping={() => setScreen({ name: 'shopping' })}
              onFindSwaps={() => findSwaps(book, open.id)}
              scale={open.scale ?? 1}
              onScaleChange={(scale) => book.update(open.id, { scale })}
              onCook={() => setScreen({ name: 'cook', id: open.id })}
              onEdit={() => setScreen({ name: 'edit', id: open.id })}
              onToggleFavourite={() => book.update(open.id, { favourite: !open.favourite })}
              onRate={(rating) => book.update(open.id, { rating })}
              onAddCooked={(note) => book.update(open.id, { cooked: [note, ...(open.cooked ?? [])] })}
              onRemoveCooked={(at) => book.update(open.id, { cooked: (open.cooked ?? []).filter((n) => n.at !== at) })}
              group={groupOf(recipes, open).map((r) => ({ id: r.id, title: r.recipe?.title ?? 'Recipe' }))}
              onOpenRecipe={(id) => setScreen({ name: 'recipe', id })}
              onConnectInstagram={() => setScreen({ name: 'instagram', back: { name: 'recipe', id: open.id } })}
              onBack={() => setScreen(screen.name === 'recipe' && screen.back ? screen.back : { name: 'list' })}
              onMakeRecipe={(caption) => makeRecipe(open.id, { caption })}
              onRelisten={() => makeRecipe(open.id, { relisten: true })}
              canListen={canListen()}
              onDelete={() => {
                deletePhoto(open.photoUri);
                book.set((prev) => prev.filter((r) => r.id !== open.id));
                if (Object.values(mealPlanRef.current).some((ids) => ids.includes(open.id))) {
                  setMealPlan(removeRecipe(mealPlanRef.current, open.id));
                }
                // Picked photos are kept for every dish made from them, until the last one goes.
                if (open.source === 'Photo' && !book.get().some((r) => r.url === open.url)) {
                  deletePagePhotos(open.groupId ?? open.id);
                }
                setScreen({ name: 'list' });
              }}
              onSettings={() => setScreen({ name: 'settings' })}
              allTags={tagCounts(recipes).map((t) => t.tag)}
              onChangeTags={(tags) => book.update(open.id, { tags: normalizeTags(tags), tagsEdited: true })}
              onTagPress={(tag) => {
                setFilter({ ...EMPTY_FILTER, tags: [tag] });
                setScreen({ name: 'list' });
              }}
            />
          ) : (
            <ListScreen
              recipes={recipes}
              loaded={loaded}
              loadError={loadError}
              onRetryLoad={retryLoad}
              message={message}
              filter={filter}
              onFilterChange={setFilter}
              onAdd={addFromText}
              onAddPhotos={addFromPhotos}
              onOpen={(id) => {
                setMessage(null);
                setScreen({ name: 'recipe', id });
              }}
              onSettings={() => setScreen({ name: 'settings' })}
              shoppingCount={unticked}
              onShopping={() => setScreen({ name: 'shopping' })}
              onPlan={() => setScreen({ name: 'plan' })}
            />
          )}
        </ErrorBoundary>
        <HiddenPageBridge />
        {/* The recipe page sets its own status bar, to match its photo header. */}
        {!open && !cooking && !editing && <StatusBar style={dark ? 'light' : 'dark'} />}
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}
