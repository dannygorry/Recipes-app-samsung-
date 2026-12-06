import {
  BarlowCondensed_600SemiBold,
  BarlowCondensed_700Bold,
  BarlowCondensed_800ExtraBold_Italic,
} from '@expo-google-fonts/barlow-condensed';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, useFonts } from '@expo-google-fonts/inter';
import { StatusBar } from 'expo-status-bar';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useTheme } from './src/theme';
import { useIncomingShare } from 'expo-sharing';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, View } from 'react-native';
import { extractRecipe, RecipeError, suggestSwaps } from './src/ai';
import { fetchPostInfo, type InstagramLogin, type PostInfo } from './src/fetchPost';
import { fetchInstagramWithLogin, InstagramBridge, InstagramLoginScreen, isInstagramConnected } from './src/instagram';
import {
  canListen,
  deleteLeftoverMedia,
  deletePhoto,
  deleteQuietly,
  keepAsPhoto,
  listenErrorMessage,
  processVideo,
  type VideoFrame,
} from './src/listen';
import { detectSource, extractUrl } from './src/links';
import { ListScreen } from './src/screens/ListScreen';
import { RecipeScreen } from './src/screens/RecipeScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { ShoppingScreen } from './src/screens/ShoppingScreen';
import { getApiKey } from './src/settings';
import { EMPTY_FILTER, normalizeTags, tagCounts, type ListFilter } from './src/search';
import { addFromRecipe, addOwnItem, loadShopping, saveShopping, type ShoppingItem } from './src/shopping';
import { loadRecipes, saveRecipes, type Recipe } from './src/storage';

type Screen =
  | { name: 'list' }
  | { name: 'recipe'; id: string }
  | { name: 'settings' }
  | { name: 'shopping' }
  | { name: 'instagram'; back: Screen };

const instagramLogin: InstagramLogin = { connected: isInstagramConnected, fetch: fetchInstagramWithLogin };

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
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [screen, setScreen] = useState<Screen>({ name: 'list' });
  const [filter, setFilter] = useState<ListFilter>(EMPTY_FILTER); // kept while viewing a recipe
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const { sharedPayloads, clearSharedPayloads } = useIncomingShare();
  const recipesRef = useRef<Recipe[]>([]);
  recipesRef.current = recipes;
  const [shopping, setShoppingState] = useState<ShoppingItem[]>([]);
  const shoppingRef = useRef<ShoppingItem[]>([]);
  const setShopping = useCallback((next: ShoppingItem[]) => {
    shoppingRef.current = next;
    setShoppingState(next);
    saveShopping(next).catch(() => setMessage({ text: 'Could not save the shopping list.', isError: true }));
  }, []);

  // Load saved recipes once, then save every change.
  useEffect(() => {
    deleteLeftoverMedia(); // runs before any listening starts
    loadShopping().then((items) => {
      shoppingRef.current = items;
      setShoppingState(items);
    });
    loadRecipes()
      .then(setRecipes)
      .finally(() => setLoaded(true));
  }, []);
  useEffect(() => {
    if (loaded) saveRecipes(recipes).catch(() => setMessage({ text: 'Could not save.', isError: true }));
  }, [recipes, loaded]);

  // Messages disappear after a few seconds.
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 3500);
    return () => clearTimeout(t);
  }, [message]);

  // Android back button returns to the list.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen.name === 'list') return false;
      setScreen(screen.name === 'instagram' ? screen.back : { name: 'list' });
      return true;
    });
    return () => sub.remove();
  }, [screen]);

  const updateRecipe = useCallback((id: string, patch: Partial<Recipe>) => {
    setRecipes((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, []);

  // Caption + transcript + stills -> Gemini -> recipe, keeping the still it picks as the photo.
  const finishRecipe = useCallback(
    async (
      id: string,
      current: Recipe,
      text: string | undefined,
      author: string | undefined,
      transcript: string | undefined,
      frames: VideoFrame[],
      photoPost = false,
    ) => {
      // A photo post's pictures can carry the whole recipe, even without a caption.
      if (!text && !transcript && !(photoPost && frames.length)) {
        updateRecipe(id, { status: 'needs-caption', progress: undefined });
        return;
      }

      const apiKey = await getApiKey();
      if (!apiKey) {
        updateRecipe(id, { status: 'needs-key', progress: undefined });
        return;
      }
      updateRecipe(id, { progress: 'Writing the recipe…' });
      try {
        const stills = await Promise.all(
          frames.map(async (f) => ({ base64: await f.file.base64(), timeMs: f.timeMs, mediaType: f.mediaType })),
        ).catch(() => []);
        const existingTags = tagCounts(recipesRef.current).map((t) => t.tag);
        const {
          isRecipe: _ignored,
          photoFrame,
          tags: suggestedTags,
          ...recipe
        } = await extractRecipe(apiKey, {
          url: current.url,
          caption: text ?? null,
          transcript: transcript || null,
          author: author ?? null,
          frames: stills,
          photoPost,
          existingTags,
        });
        const latest = recipesRef.current.find((r) => r.id === id);
        const tags = latest?.tagsEdited ? latest.tags : normalizeTags(suggestedTags).slice(0, 6);
        let photoUri = recipesRef.current.find((r) => r.id === id)?.photoUri;
        const chosen = photoFrame != null && stills.length === frames.length ? frames[photoFrame] : undefined;
        if (chosen) {
          try {
            const kept = await keepAsPhoto(chosen.file, id);
            deletePhoto(photoUri); // replace any earlier pick
            photoUri = kept;
          } catch {
            // Keep the previous picture.
          }
        }
        updateRecipe(id, { status: 'ready', recipe, tags, photoUri, progress: undefined });
      } catch (e) {
        const msg = e instanceof RecipeError ? e.message : 'Something went wrong making this recipe.';
        updateRecipe(id, { status: 'error', error: msg, progress: undefined });
      }
    },
    [updateRecipe],
  );

  // Link -> caption + video transcript -> Gemini -> recipe.
  // `caption` replaces the post text; `relisten` downloads and transcribes the video again.
  const makeRecipe = useCallback(
    async (id: string, opts: { caption?: string; relisten?: boolean } = {}) => {
      const { caption, relisten } = opts;
      const current = recipesRef.current.find((r) => r.id === id);
      if (!current) return;
      updateRecipe(id, {
        status: 'processing',
        error: undefined,
        progress: 'Reading the post…',
        ...(caption ? { caption } : {}),
      });

      // Fetched at most once per run, and only when needed: for the caption, or for Instagram's video address.
      let postPromise: Promise<PostInfo | null> | null = null;
      const getPost = () => (postPromise ??= fetchPostInfo(current.url, instagramLogin).catch(() => null));

      let text = caption ?? current.caption;
      let author = current.author;
      if (!text) {
        const post = await getPost();
        if (post) {
          text = post.caption ?? undefined;
          author = post.author ?? author;
          updateRecipe(id, { caption: text, author, thumbnailUrl: post.thumbnailUrl ?? current.thumbnailUrl });
        }
      }

      // Listen to the video and take stills from it, unless we already have its transcript.
      let transcript = relisten ? undefined : current.transcript;
      let frames: VideoFrame[] = [];
      let photoPost = false;
      // Photo posts have no transcript to reuse, so their photos are fetched every time.
      if ((transcript === undefined || current.photoPost) && canListen()) {
        try {
          const video = await processVideo(
            current.url,
            (step) => updateRecipe(id, { progress: step }),
            current.source === 'Instagram'
              ? async () => {
                  const post = await getPost();
                  return { url: post?.videoUrl ?? null, note: post?.note };
                }
              : undefined,
          );
          transcript = video.transcript;
          frames = video.frames;
          photoPost = video.kind === 'photos';
          updateRecipe(id, { transcript, transcriptNote: video.transcriptNote, photoPost: photoPost || undefined });
        } catch (e) {
          updateRecipe(id, { transcriptNote: listenErrorMessage(e) });
        }
      }
      try {
        await finishRecipe(id, current, text, author, transcript, frames, photoPost);
      } finally {
        deleteQuietly(...frames.map((f) => f.file)); // the kept still was already copied
      }
    },
    [updateRecipe, finishRecipe],
  );

  // Returns true if the text contained a link.
  const addFromText = useCallback(
    (text: string): boolean => {
      const url = extractUrl(text);
      if (!url) {
        setMessage({ text: 'Paste a full link starting with http(s)://', isError: true });
        return false;
      }
      const existing = recipesRef.current.find((r) => r.url === url);
      if (existing) {
        setMessage({ text: 'Already in your book.', isError: false });
        setScreen({ name: 'recipe', id: existing.id });
        return true;
      }
      const recipe: Recipe = {
        id: `${Date.now()}`,
        url,
        source: detectSource(url),
        addedAt: Date.now(),
        status: 'processing',
      };
      recipesRef.current = [recipe, ...recipesRef.current];
      setRecipes(recipesRef.current);
      setMessage({ text: 'Added. Making the recipe…', isError: false });
      makeRecipe(recipe.id);
      return true;
    },
    [makeRecipe],
  );

  // Links shared to the app from TikTok, Instagram, etc.
  const handledShare = useRef(false);
  useEffect(() => {
    if (!loaded || sharedPayloads.length === 0) {
      handledShare.current = false;
      return;
    }
    if (handledShare.current) return;
    handledShare.current = true;
    const found = sharedPayloads.some((p) => extractUrl(p.value) && addFromText(p.value));
    if (!found) setMessage({ text: 'That share had no link in it.', isError: true });
    clearSharedPayloads();
  }, [sharedPayloads, loaded, addFromText, clearSharedPayloads]);

  // Links saved before recipes existed: make their recipes once after loading.
  const startedOld = useRef(false);
  useEffect(() => {
    if (!loaded || startedOld.current) return;
    startedOld.current = true;
    recipesRef.current.filter((r) => !r.status).forEach((r) => makeRecipe(r.id));
  }, [loaded, makeRecipe]);

  // After a key is added, make the recipes that were waiting for one.
  const retryWaitingForKey = useCallback(() => {
    recipesRef.current.filter((r) => r.status === 'needs-key').forEach((r) => makeRecipe(r.id));
  }, [makeRecipe]);

  const open = screen.name === 'recipe' ? recipes.find((r) => r.id === screen.id) : undefined;

  // Asks Gemini for swaps for a recipe made before swaps existed, and keeps them.
  const findSwaps = useCallback(
    async (id: string) => {
      const r = recipesRef.current.find((x) => x.id === id)?.recipe;
      if (!r) return [];
      const apiKey = await getApiKey();
      if (!apiKey) throw new RecipeError('Add your free Gemini API key in Settings first.');
      const swaps = await suggestSwaps(apiKey, r);
      setRecipes((prev) =>
        prev.map((x) =>
          // Only if the recipe wasn't remade in the meantime.
          x.id === id && x.recipe && x.recipe.ingredients.join('\n') === r.ingredients.join('\n')
            ? { ...x, recipe: { ...x.recipe, swaps } }
            : x,
        ),
      );
      return swaps;
    },
    [],
  );

  const toList = () => setScreen({ name: 'list' });

  // After logging in to Instagram, retry the Instagram recipes that couldn't be read.
  const onInstagramDone = (connected: boolean) => {
    if (screen.name === 'instagram') setScreen(screen.back);
    if (!connected) return;
    recipesRef.current
      .filter((r) => r.source === 'Instagram' && r.status !== 'processing' && (!r.caption || r.transcript === undefined))
      .forEach((r) => makeRecipe(r.id, { relisten: true }));
  };
  const unticked = shopping.filter((i) => !i.checked).length;

  if (!fontsLoaded) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  return (
    <SafeAreaProvider>
      <KeyboardProvider>
        {screen.name === 'instagram' ? (
          <InstagramLoginScreen onDone={onInstagramDone} />
        ) : screen.name === 'settings' ? (
          <SettingsScreen
            onBack={toList}
            onKeySaved={retryWaitingForKey}
            onConnectInstagram={() => setScreen({ name: 'instagram', back: { name: 'settings' } })}
          />
        ) : screen.name === 'shopping' ? (
          <ShoppingScreen
            items={shopping}
            onBack={toList}
            onToggle={(id) =>
              setShopping(shoppingRef.current.map((i) => (i.id === id ? { ...i, checked: !i.checked } : i)))
            }
            onRemove={(id) => setShopping(shoppingRef.current.filter((i) => i.id !== id))}
            onAdd={(text) => setShopping(addOwnItem(shoppingRef.current, text))}
            onClear={(onlyTicked) => setShopping(onlyTicked ? shoppingRef.current.filter((i) => !i.checked) : [])}
            onOpenRecipe={(id) => {
              if (recipesRef.current.some((r) => r.id === id)) setScreen({ name: 'recipe', id });
            }}
          />
        ) : open ? (
          <RecipeScreen
            key={open.id}
            recipe={open}
            onAddToShopping={(lines) => {
              const result = addFromRecipe(shoppingRef.current, { id: open.id, title: open.recipe?.title ?? 'Recipe' }, lines);
              setShopping(result.items);
              return result.added;
            }}
            onOpenShopping={() => setScreen({ name: 'shopping' })}
            onFindSwaps={() => findSwaps(open.id)}
            onConnectInstagram={() => setScreen({ name: 'instagram', back: { name: 'recipe', id: open.id } })}
            onBack={() => setScreen({ name: 'list' })}
            onMakeRecipe={(caption) => makeRecipe(open.id, { caption })}
            onRelisten={() => makeRecipe(open.id, { relisten: true })}
            canListen={canListen()}
            onDelete={() => {
              deletePhoto(open.photoUri);
              setRecipes((prev) => prev.filter((r) => r.id !== open.id));
              setScreen({ name: 'list' });
            }}
            onSettings={() => setScreen({ name: 'settings' })}
            allTags={tagCounts(recipes).map((t) => t.tag)}
            onChangeTags={(tags) => updateRecipe(open.id, { tags: normalizeTags(tags), tagsEdited: true })}
            onTagPress={(tag) => {
              setFilter({ ...EMPTY_FILTER, tags: [tag] });
              setScreen({ name: 'list' });
            }}
          />
        ) : (
          <ListScreen
            recipes={recipes}
            loaded={loaded}
            message={message}
            filter={filter}
            onFilterChange={setFilter}
            onAdd={addFromText}
            onOpen={(id) => {
              setMessage(null);
              setScreen({ name: 'recipe', id });
            }}
            onSettings={() => setScreen({ name: 'settings' })}
            shoppingCount={unticked}
            onShopping={() => setScreen({ name: 'shopping' })}
          />
        )}
        <InstagramBridge />
        {/* The recipe page sets its own status bar, to match its photo header. */}
        {!open && <StatusBar style={dark ? 'light' : 'dark'} />}
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}
