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
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, View } from 'react-native';
import {
  addAmountsToSteps,
  convertToMetric,
  extractRecipe,
  findSections,
  PROVIDER_NAME,
  RecipeError,
  setNetworkWaiter,
  shoppingItems,
  suggestSwaps,
  withEachAI,
} from './src/ai';
import { fetchPostInfo, type InstagramLogin, type PostInfo } from './src/fetchPost';
import { fetchInstagramWithLogin, InstagramLoginScreen, isInstagramConnected } from './src/instagram';
import { ErrorBoundary } from './src/ErrorBoundary';
import { HiddenPageBridge } from './src/pageBridge';
import { gatherExtras, type Extras } from './src/extras';
import {
  canListen,
  deleteLeftoverMedia,
  deletePhoto,
  deleteQuietly,
  keepAsPhoto,
  listenErrorMessage,
  listenToVideo,
  processVideo,
  stillAt,
  watchVideo,
  type VideoFrame,
} from './src/listen';
import { deleteVideo as deleteGeminiVideo } from './src/geminiFiles';
import type { GeminiVideo } from './src/ai';
import { detectSource, extractUrl } from './src/links';
import { autoBackup, makeBackup } from './src/backup';
import { CookScreen } from './src/screens/CookScreen';
import { EditRecipeScreen } from './src/screens/EditRecipeScreen';
import { ListScreen } from './src/screens/ListScreen';
import { RecipeScreen } from './src/screens/RecipeScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { ShoppingScreen } from './src/screens/ShoppingScreen';
import { afterFailure, dueForRetry } from './src/retry';
import { getAIs, type AI } from './src/settings';
import { EMPTY_FILTER, normalizeTags, tagCounts, type ListFilter } from './src/search';
import {
  addFromRecipe,
  addOwnItem,
  hasRepeatedIngredients,
  itemsLeft,
  linesToAdd,
  loadShopping,
  parseLineLocally,
  saveShopping,
  type ShoppingEntry,
} from './src/shopping';
import { groupOf, loadRecipes, LoadError, saveRecipes, setAsideSavedRecipes, type Recipe } from './src/storage';

type VideoMedia = {
  extras?: Extras;
  transcript?: string;
  frames: VideoFrame[];
  photoPost: boolean;
  gemini?: GeminiVideo;
  video?: { file: import('expo-file-system').File; durationMs: number };
  watchFrames?: VideoFrame[]; // frames about a second apart, taken for Claude; deleted afterwards
};

// While the app is in the background Android may cut it off the internet; network retries wait until it's open.
setNetworkWaiter(
  () =>
    new Promise((resolve) => {
      const settle = () => setTimeout(resolve, 1500);
      if (AppState.currentState === 'active') {
        setTimeout(resolve, 3000);
        return;
      }
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') {
          sub.remove();
          settle();
        }
      });
    }),
);

type Screen =
  | { name: 'list' }
  | { name: 'recipe'; id: string }
  | { name: 'settings' }
  | { name: 'shopping' }
  | { name: 'cook'; id: string }
  | { name: 'edit'; id: string }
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
  // True once the saved recipes were read. Never true after a failed read, so nothing is saved over them.
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>({ name: 'list' });
  const [filter, setFilter] = useState<ListFilter>(EMPTY_FILTER); // kept while viewing a recipe
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const { sharedPayloads, clearSharedPayloads } = useIncomingShare();
  const recipesRef = useRef<Recipe[]>([]);
  recipesRef.current = recipes;
  const [shopping, setShoppingState] = useState<ShoppingEntry[]>([]);
  const shoppingRef = useRef<ShoppingEntry[]>([]);
  // False while the saved list hasn't been read, or couldn't be: then changes aren't saved over it.
  const shoppingLoaded = useRef(false);
  const setShopping = useCallback((next: ShoppingEntry[]) => {
    shoppingRef.current = next;
    setShoppingState(next);
    if (!shoppingLoaded.current) {
      setMessage({ text: "Your saved shopping list couldn't be read, so changes aren't saved.", isError: true });
      return;
    }
    saveShopping(next).catch(() => setMessage({ text: 'Could not save the shopping list.', isError: true }));
  }, []);

  const loadedRef = useRef(false); // `loaded`, for callbacks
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
  }, [markLoaded]);

  // Load saved recipes once, then save every change.
  useEffect(() => {
    deleteLeftoverMedia(); // runs before any listening starts
    loadShopping()
      .then((items) => {
        shoppingRef.current = items;
        shoppingLoaded.current = true;
        setShoppingState(items);
      })
      .catch(() => setMessage({ text: "Your saved shopping list couldn't be read.", isError: true }));
    loadSaved();
  }, [loadSaved]);
  useEffect(() => {
    if (loaded) saveRecipes(recipes).catch(() => setMessage({ text: 'Could not save.', isError: true }));
  }, [recipes, loaded]);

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
  const onRestore = useCallback(
    async (restored: Recipe[], items: ShoppingEntry[]) => {
      if (!loadedRef.current) {
        await setAsideSavedRecipes();
        setLoadError(null);
        markLoaded();
      }
      recipesRef.current = [...recipesRef.current, ...restored].sort((a, b) => b.addedAt - a.addedAt);
      setRecipes(recipesRef.current);
      if (items.length) setShopping([...shoppingRef.current, ...items]);
    },
    [setShopping, markLoaded],
  );

  // Messages disappear after a few seconds.
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 3500);
    return () => clearTimeout(t);
  }, [message]);

  // Android back button returns to the list.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen.name === 'list' || screen.name === 'cook' || screen.name === 'edit') return false; // cook mode asks first, itself
      setScreen(screen.name === 'instagram' ? screen.back : { name: 'list' });
      return true;
    });
    return () => sub.remove();
  }, [screen]);

  const updateRecipe = useCallback((id: string, patch: Partial<Recipe>) => {
    setRecipes((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, []);

  // Caption + the video -> AI -> recipe, keeping a still of the dish as the photo.
  // Gemini gets the video file itself; Claude gets frames about a second apart plus what the phone heard.
  // If the first AI fails (and Settings allows a backup), the next one is tried.
  const finishRecipe = useCallback(
    async (
      id: string,
      current: Recipe,
      ais: AI[],
      text: string | undefined,
      author: string | undefined,
      media: VideoMedia,
    ) => {
      const { frames, photoPost, gemini, video, extras } = media;
      const hasExtras = !!(extras?.linkedRecipe || extras?.creatorComments.length);
      if (!text && !media.transcript && !frames.length && !gemini && !video && !hasExtras) {
        const tried = recipesRef.current.find((r) => r.id === id)?.attempts;
        updateRecipe(id, { status: 'needs-caption', progress: undefined, ...afterFailure(tried, true, Date.now()) });
        return;
      }
      const existingTags = tagCounts(recipesRef.current).map((t) => t.tag);
      const toBase64 = (list: VideoFrame[]) =>
        Promise.all(
          list.map(async (f) => ({ base64: await f.file.base64(), timeMs: f.timeMs, mediaType: f.mediaType })),
        ).catch(() => []);
      const onStep = (step: string) => updateRecipe(id, { progress: step });

      // What Claude needs from a video: frames through all of it, and what's said (if not heard yet).
      const prepareForClaude = async () => {
        if (!video || photoPost) return;
        if (!media.watchFrames) media.watchFrames = await watchVideo(video, onStep);
        if (media.transcript === undefined) {
          const heard = await listenToVideo(video.file, onStep);
          media.transcript = heard.transcript;
          updateRecipe(id, { transcript: heard.transcript, transcriptNote: heard.transcriptNote });
        }
      };

      try {
        let result;
        let used: { ai: AI; frames: VideoFrame[]; video: boolean; watched: boolean } | null = null;
        let lastError: unknown;
        for (const ai of ais) {
          const name = PROVIDER_NAME[ai.provider];
          const ask = (stills: Awaited<ReturnType<typeof toBase64>>, opts: { video?: boolean; watched?: boolean }) =>
            extractRecipe(ai, {
              url: current.url,
              caption: text ?? null,
              transcript: media.transcript || null,
              author: author ?? null,
              video: opts.video ? gemini : null,
              watchedFrames: opts.watched,
              frames: stills,
              photoPost,
              existingTags,
              creatorComments: extras?.creatorComments,
              linkedRecipe: extras?.linkedRecipe,
            });
          try {
            if (ai.provider === 'gemini' && gemini) {
              onStep(`${name} is writing the recipe…`);
              try {
                result = await ask([], { video: true });
                used = { ai, frames: [], video: true, watched: true };
              } catch (e) {
                if (e instanceof RecipeError && /doesn't look like a recipe/.test(e.message)) throw e;
                // Watching the video failed (e.g. too long for the free tier): try again from the stills,
                // with what the phone hears.
                if (media.transcript === undefined && video) {
                  const heard = await listenToVideo(video.file, onStep);
                  media.transcript = heard.transcript;
                  updateRecipe(id, { transcript: heard.transcript, transcriptNote: heard.transcriptNote });
                }
                onStep(`${name} is writing the recipe…`);
                result = await ask(await toBase64(frames), {});
                used = { ai, frames, video: false, watched: false };
              }
            } else {
              if (ai.provider === 'claude') await prepareForClaude();
              const watched = ai.provider === 'claude' && !!media.watchFrames?.length;
              const list = watched ? media.watchFrames! : frames;
              onStep(`${name} is writing the recipe…`);
              result = await ask(await toBase64(list), { watched });
              used = { ai, frames: list, video: false, watched };
            }
            break;
          } catch (e) {
            if (e instanceof RecipeError && /doesn't look like a recipe/.test(e.message)) throw e;
            lastError = e;
          }
        }
        if (!result || !used) throw lastError ?? new RecipeError('Add an AI key in Settings first.');

        const name = PROVIDER_NAME[used.ai.provider];
        const shared: Partial<Recipe> = {
          status: 'ready',
          metric: true,
          stepAmounts: true,
          watched: used.watched || undefined,
          ...(used.video
            ? { transcriptNote: `${name} watched and listened to the whole video.` }
            : used.watched
              ? {
                  transcriptNote: media.transcript
                    ? `${name} watched the video frame by frame, with what the phone heard being said.`
                    : `${name} watched the video frame by frame.`,
                }
              : {}),
          sourceLink: extras?.linkedRecipe?.url,
          edited: undefined,
          progress: undefined,
          attempts: undefined,
          nextRetryAt: undefined,
        };

        // One video can hold several dishes: the first goes in this recipe, the others in recipes of their own
        // (reusing the ones made last time, so remaking keeps their place, tags and servings).
        const now = recipesRef.current;
        const latest = now.find((r) => r.id === id) ?? current;
        const groupKey = latest.groupId ?? id;
        const others = groupOf(now, latest).filter((r) => r.id !== id);
        const single = result.length === 1;
        const targets = result.map((_, i) => (i === 0 ? latest : others[i - 1]));
        const ids = targets.map((t, i) => t?.id ?? `${groupKey}-${i}-${Date.now()}`);

        const made: Recipe[] = [];
        for (let i = 0; i < result.length; i++) {
          const { photoFrame, photoTimeSec, tags: suggestedTags, ...recipe } = result[i];
          const before = targets[i];
          const rid = ids[i];
          const tags = before?.tagsEdited ? before.tags : normalizeTags(suggestedTags).slice(0, 6);

          // The photo: the moment Gemini picked in the video, or the frame / photo the AI picked.
          let photoUri = before?.photoUri;
          let pick: VideoFrame | undefined;
          const extra: VideoFrame[] = [];
          if (used.video && photoTimeSec != null && video) {
            const still = await stillAt(video.file, photoTimeSec * 1000, video.durationMs);
            if (still) extra.push((pick = still));
          } else if (photoFrame != null) {
            pick = used.frames[photoFrame];
          }
          if (pick) {
            try {
              // With several dishes two may pick the same frame, so the frame is kept (it's cleaned up after).
              const kept = await keepAsPhoto(pick.file, rid, { keepFrame: !single && !extra.includes(pick) });
              deletePhoto(photoUri); // replace any earlier pick
              photoUri = kept;
            } catch {
              // Keep the previous picture.
            }
          }
          deleteQuietly(...extra.map((f) => f.file));
          made.push({
            ...(before ?? {
              id: rid,
              url: latest.url,
              source: latest.source,
              addedAt: latest.addedAt - i, // just after the first in the newest-first list
              caption: latest.caption,
              author: latest.author,
              thumbnailUrl: latest.thumbnailUrl,
            }),
            ...shared,
            transcript: media.transcript ?? latest.transcript,
            id: rid,
            recipe,
            tags,
            photoUri,
            groupId: single ? undefined : i === 0 ? undefined : id,
            groupIndex: single ? undefined : i,
          } as Recipe);
        }
        // Dishes from last time the video no longer gives are removed.
        const gone = others.slice(result.length - 1);
        gone.forEach((r) => deletePhoto(r.photoUri));
        const goneIds = new Set(gone.map((r) => r.id));
        setRecipes((prev) => {
          const byId = new Map(made.map((m) => [m.id, m]));
          const kept = prev
            .filter((r) => !goneIds.has(r.id))
            .map((r) => (byId.has(r.id) ? { ...r, ...byId.get(r.id)!, progress: undefined } : r));
          const added = made.filter((m) => !prev.some((r) => r.id === m.id));
          if (!added.length) return kept;
          const at = kept.findIndex((r) => r.id === id);
          return [...kept.slice(0, at + 1), ...added, ...kept.slice(at + 1)];
        });
      } catch (e) {
        const msg = e instanceof RecipeError ? e.message : 'Something went wrong making this recipe.';
        const retryable = !(e instanceof RecipeError) || e.retryable;
        const tried = recipesRef.current.find((r) => r.id === id)?.attempts;
        updateRecipe(id, { status: 'error', error: msg, progress: undefined, ...afterFailure(tried, retryable, Date.now()) });
      }
    },
    [updateRecipe],
  );

  // Link -> caption + video -> Gemini -> recipe, with no input needed.
  // `caption` replaces the post text; `relisten` fetches the video again; `auto`: the app retrying by itself,
  // which counts towards the retry limit (asked for by the user, the count starts again).
  const makeRecipeNow = useCallback(
    async (id: string, current: Recipe, opts: { caption?: string; relisten?: boolean; auto?: boolean }) => {
      const { caption, relisten, auto } = opts;
      updateRecipe(id, {
        status: 'processing',
        error: undefined,
        progress: 'Reading the post…',
        ...(caption ? { caption } : {}),
        ...(auto ? {} : { attempts: 0, nextRetryAt: undefined }),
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

      const ais = await getAIs();
      if (!ais.length) {
        updateRecipe(id, { status: 'needs-key', progress: undefined });
        return;
      }
      const geminiKey = ais.find((a) => a.provider === 'gemini')?.key;

      // Get the video (or a photo post's pictures). Gemini watches the video itself when it can;
      // a transcript from the phone is only reused when that wasn't possible.
      // Meanwhile, look for the recipe in the creator's comments and linked pages.
      const extrasPromise = (async () => {
        const post = current.source === 'Instagram' ? await getPost() : null;
        return gatherExtras({
          url: current.url,
          source: current.source,
          caption: text,
          comments: post?.creatorComments,
          bioLinks: post?.bioLinks,
        });
      })().catch(() => undefined);

      const media: VideoMedia = { transcript: relisten ? undefined : current.transcript, frames: [], photoPost: false };
      const reuseTranscript = media.transcript !== undefined && !current.photoPost && !current.watched;
      if (!reuseTranscript && canListen()) {
        try {
          const result = await processVideo(
            current.url,
            (step) => updateRecipe(id, { progress: step }),
            current.source === 'Instagram'
              ? async () => {
                  const post = await getPost();
                  return { url: post?.videoUrl ?? null, note: post?.note };
                }
              : undefined,
            { geminiKey, forClaude: ais.some((a) => a.provider === 'claude') },
          );
          Object.assign(media, {
            transcript: result.transcript,
            frames: result.frames,
            photoPost: result.kind === 'photos',
            gemini: result.gemini,
            video: result.video,
          });
          updateRecipe(id, {
            transcript: result.transcript,
            transcriptNote: result.transcriptNote,
            photoPost: media.photoPost || undefined,
          });
        } catch (e) {
          updateRecipe(id, { transcriptNote: listenErrorMessage(e) });
        }
      }
      media.extras = await extrasPromise;
      try {
        await finishRecipe(id, current, ais, text, author, media);
      } finally {
        // The video is gone from the phone and from Google once the recipe is made.
        deleteQuietly(
          ...media.frames.map((f) => f.file),
          ...(media.watchFrames ?? []).map((f) => f.file),
          ...(media.video ? [media.video.file] : []),
        );
        if (media.gemini && geminiKey) deleteGeminiVideo(geminiKey, media.gemini.name);
      }
    },
    [updateRecipe, finishRecipe],
  );

  // A recipe already being made isn't started again.
  const making = useRef(new Set<string>());
  const makeRecipe = useCallback(
    async (id: string, opts: { caption?: string; relisten?: boolean; auto?: boolean } = {}) => {
      const current = recipesRef.current.find((r) => r.id === id);
      if (!current) return;
      // A dish from a video with several: the whole video is remade from its first recipe.
      if (current.groupId && current.groupId !== id && recipesRef.current.some((r) => r.id === current.groupId)) {
        return makeRecipe(current.groupId, opts);
      }
      if (making.current.has(id)) return;
      making.current.add(id);
      try {
        await makeRecipeNow(id, current, opts);
      } finally {
        making.current.delete(id);
      }
    },
    [makeRecipeNow],
  );

  // Returns true if the text contained a link.
  const addFromText = useCallback(
    (text: string): boolean => {
      if (!loadedRef.current) {
        setMessage({ text: "Your recipes haven't loaded, so new ones can't be added yet.", isError: true });
        return false;
      }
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
    // Also retry recipes waiting for a key, and failed ones that are due another try (see retry.ts).
    const now = Date.now();
    const retry = recipesRef.current.filter((r) => !r.status || r.status === 'needs-key' || dueForRetry(r, now));
    (async () => {
      // One at a time, for the free tier's limits.
      for (const r of retry) await makeRecipe(r.id, { relisten: true, auto: true });
      await convertOldRecipesToMetric();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, makeRecipe]);

  // Whenever the app comes back to the front, retry failed recipes that are due another try
  // (e.g. lost connection in the background).
  const retryingFailed = useRef(false);
  useEffect(() => {
    if (!loaded) return;
    const sub = AppState.addEventListener('change', async (state) => {
      if (state !== 'active' || retryingFailed.current) return;
      retryingFailed.current = true;
      try {
        const due = recipesRef.current.filter((r) => dueForRetry(r, Date.now()));
        for (const r of due) {
          const latest = recipesRef.current.find((x) => x.id === r.id);
          if (latest && dueForRetry(latest, Date.now())) await makeRecipe(r.id, { relisten: true, auto: true });
        }
      } finally {
        retryingFailed.current = false;
      }
    });
    return () => sub.remove();
  }, [loaded, makeRecipe]);

  // Recipes made before the app went metric are rewritten in g / ml / °C, recipes with repeated ingredients
  // are grouped into parts, and amounts are added to older recipes' steps: once each, in the background.
  const converting = useRef(false);
  const convertOldRecipesToMetric = useCallback(async () => {
    if (converting.current) return;
    converting.current = true;
    try {
      const ais = await getAIs();
      if (!ais.length) return;
      const old = recipesRef.current.filter((r) => r.status === 'ready' && r.recipe && !r.metric);
      for (const r of old) {
        try {
          const converted = await withEachAI(ais, (ai) => convertToMetric(ai, r.recipe!));
          setRecipes((prev) =>
            prev.map((x) =>
              // Skip if it was remade meanwhile.
              x.id === r.id && x.recipe === r.recipe && x.status === 'ready'
                ? { ...x, metric: true, recipe: { ...x.recipe!, ...converted } }
                : x,
            ),
          );
        } catch {
          // Try again next time the app starts.
        }
      }
      // Recipes made before ingredients were grouped by part (sauce, coating...): only those with an
      // ingredient listed more than once, which is when it matters.
      const ungrouped = recipesRef.current.filter(
        (r) => r.status === 'ready' && r.recipe && !r.recipe.sections && hasRepeatedIngredients(r.recipe.ingredients),
      );
      for (const r of ungrouped) {
        try {
          const sections = await withEachAI(ais, (ai) => findSections(ai, r.recipe!));
          setRecipes((prev) =>
            prev.map((x) =>
              x.id === r.id && x.recipe && x.recipe.ingredients.join('\n') === r.recipe!.ingredients.join('\n')
                ? { ...x, recipe: { ...x.recipe, sections } }
                : x,
            ),
          );
        } catch {
          // Try again next time the app starts.
        }
      }
      // Recipes made before the steps said how much to use ("Add the milk" -> "Add 240 ml milk").
      // After the two passes above, so the amounts are metric and split by part.
      await new Promise((r) => setTimeout(r, 50)); // let the parts just found reach recipesRef
      const noAmounts = recipesRef.current.filter((r) => r.status === 'ready' && r.recipe && r.metric && !r.stepAmounts);
      for (const { id } of noAmounts) {
        const r = recipesRef.current.find((x) => x.id === id);
        if (!r?.recipe || r.status !== 'ready') continue;
        try {
          const steps = await withEachAI(ais, (ai) => addAmountsToSteps(ai, r.recipe!));
          setRecipes((prev) =>
            prev.map((x) =>
              // Skip if it was remade meanwhile.
              x.id === id && x.recipe && x.recipe.steps.join('\n') === r.recipe!.steps.join('\n')
                ? { ...x, stepAmounts: true, recipe: { ...x.recipe, steps } }
                : x,
            ),
          );
        } catch {
          // Try again next time the app starts.
        }
      }
    } finally {
      converting.current = false;
    }
  }, []);

  // After a key is added, make the recipes that were waiting for one.
  const retryWaitingForKey = useCallback(() => {
    const waiting = recipesRef.current.filter((r) => r.status === 'needs-key');
    (async () => {
      for (const r of waiting) await makeRecipe(r.id);
      await convertOldRecipesToMetric();
    })();
  }, [makeRecipe, convertOldRecipesToMetric]);

  const open = screen.name === 'recipe' ? recipes.find((r) => r.id === screen.id) : undefined;
  const editing = screen.name === 'edit' ? recipes.find((r) => r.id === screen.id && r.recipe) : undefined;
  const cooking = screen.name === 'cook' ? recipes.find((r) => r.id === screen.id && r.recipe) : undefined;

  // Asks Gemini for swaps for a recipe made before swaps existed, and keeps them.
  const findSwaps = useCallback(
    async (id: string) => {
      const r = recipesRef.current.find((x) => x.id === id)?.recipe;
      if (!r) return [];
      const swaps = await withEachAI(await getAIs(), (ai) => suggestSwaps(ai, r));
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
                updateRecipe(editing.id, { recipe: content, edited: true, metric: true, stepAmounts: true });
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
              getData={() => ({ recipes: recipesRef.current, shopping: shoppingRef.current })}
              onRestore={onRestore}
              onKeySaved={retryWaitingForKey}
              onConnectInstagram={() => setScreen({ name: 'instagram', back: { name: 'settings' } })}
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
                if (recipesRef.current.some((r) => r.id === id)) setScreen({ name: 'recipe', id });
              }}
            />
          ) : open ? (
            <RecipeScreen
              key={open.id}
              recipe={open}
              onAddToShopping={async (lines) => {
                const fresh = linesToAdd(shoppingRef.current, open.id, lines);
                if (!fresh.length) return 0;
                // Gemini gives each line a plain shopping name, so the same thing from different recipes adds up.
                // Without it (no key, no connection) the phone reads the amounts itself.
                let parsed;
                try {
                  const known = [...new Set(shoppingRef.current.map((i) => i.name))];
                  parsed = await withEachAI(await getAIs(), (ai) => shoppingItems(ai, fresh, known));
                } catch {
                  parsed = fresh.map(parseLineLocally);
                }
                const result = addFromRecipe(shoppingRef.current, { id: open.id, title: open.recipe?.title ?? 'Recipe' }, parsed);
                setShopping(result.items);
                return result.added;
              }}
              onOpenShopping={() => setScreen({ name: 'shopping' })}
              onFindSwaps={() => findSwaps(open.id)}
              scale={open.scale ?? 1}
              onScaleChange={(scale) => updateRecipe(open.id, { scale })}
              onCook={() => setScreen({ name: 'cook', id: open.id })}
              onEdit={() => setScreen({ name: 'edit', id: open.id })}
              group={groupOf(recipes, open).map((r) => ({ id: r.id, title: r.recipe?.title ?? 'Recipe' }))}
              onOpenRecipe={(id) => setScreen({ name: 'recipe', id })}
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
              loadError={loadError}
              onRetryLoad={() => {
              setLoadError(null);
              loadSaved();
            }}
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
        </ErrorBoundary>
        <HiddenPageBridge />
        {/* The recipe page sets its own status bar, to match its photo header. */}
        {!open && !cooking && !editing && <StatusBar style={dark ? 'light' : 'dark'} />}
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}
