import { StatusBar } from 'expo-status-bar';
import { useMemo, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Swap } from '../ai';
import { sourceLabel } from '../links';
import { baseServings, countedWords, scaleIngredient, scaleServings, scaleStep } from '../scale';
import type { CookedNote, Recipe } from '../storage';
import { fonts, radius, useTheme } from '../theme';
import {
  Body,
  Button,
  Card,
  Display,
  Icon,
  IconButton,
  Label,
  SectionHeader,
  Shade,
  Spinner,
  tap,
  textOnImage,
  Thumb,
} from '../ui';
import { statusLabel } from './ListScreen';
import { IngredientList } from './recipe/IngredientList';
import { YourNotes } from './recipe/YourNotes';
import { hostOf, InstagramHelp, Servings, Stat, Tags } from './recipe/RecipeParts';

type Props = {
  recipe: Recipe;
  onBack: () => void;
  onMakeRecipe: (caption: string) => void;
  onDelete: () => void;
  onSettings: () => void;
  onRelisten: () => void;
  canListen: boolean;
  allTags: string[];
  onChangeTags: (tags: string[]) => void;
  onTagPress: (tag: string) => void;
  onAddToShopping: (lines: string[]) => Promise<number>; // returns how many were added
  onOpenShopping: () => void;
  onFindSwaps: () => Promise<Swap[]>;
  onConnectInstagram: () => void;
  scale: number; // 1 = as in the video
  onScaleChange: (scale: number) => void;
  onCook: () => void;
  group: { id: string; title: string }[]; // every recipe from this video, in order (just this one for most)
  onOpenRecipe: (id: string) => void;
  onEdit: () => void;
  onToggleFavourite: () => void;
  onRate: (rating: number | undefined) => void;
  onAddCooked: (note: CookedNote) => void;
  onRemoveCooked: (at: number) => void;
};

export function RecipeScreen({
  recipe,
  onBack,
  onMakeRecipe,
  onDelete,
  onSettings,
  onRelisten,
  canListen,
  allTags,
  onChangeTags,
  onTagPress,
  onAddToShopping,
  onOpenShopping,
  onFindSwaps,
  onConnectInstagram,
  scale,
  onScaleChange,
  onCook,
  group,
  onOpenRecipe,
  onEdit,
  onToggleFavourite,
  onRate,
  onAddCooked,
  onRemoveCooked,
}: Props) {
  const fromVideo = recipe.source === 'TikTok' || recipe.source === 'Instagram';
  const origin = fromVideo ? 'video' : recipe.source === 'Photo' ? 'photos' : 'page'; // where it's made from
  // Remaking from the source replaces any changes you made by hand, so ask first.
  const remake = () => {
    const others = group.length > 1 ? ` (and the other ${group.length - 1} from this ${origin})` : '';
    if (!recipe.edited) return onRelisten();
    Alert.alert('Replace your edits?', `Making it again from the ${origin} replaces the changes you made to this recipe${others}.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Make it again', style: 'destructive', onPress: onRelisten },
    ]);
  };
  const { c, dark } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [caption, setCaption] = useState(recipe.caption ?? '');
  const [showTranscript, setShowTranscript] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [pastHero, setPastHero] = useState(false);
  const [chosen, setChosen] = useState<Record<number, string>>({}); // ingredient index -> swap in use
  const [findingSwaps, setFindingSwaps] = useState(false);
  const [swapError, setSwapError] = useState<string | null>(null);
  const [addedToList, setAddedToList] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);

  // Swaps point at ingredient positions, so forget them when the recipe is remade.
  const ingredientsKey = recipe.recipe?.ingredients.join('\n');
  const [shownIngredients, setShownIngredients] = useState(ingredientsKey);
  if (shownIngredients !== ingredientsKey) {
    setShownIngredients(ingredientsKey);
    setChosen({});
    setAddedToList(null);
  }

  function addToList() {
    const lines = (recipe.recipe?.ingredients ?? [])
      .map((line, i) => (checked.has(i) ? null : scaleIngredient(chosen[i] ?? line, scale)))
      .filter((x): x is string => x !== null);
    tap();
    setAdding(true);
    onAddToShopping(lines)
      .then(setAddedToList)
      .finally(() => setAdding(false));
  }

  async function findSwaps() {
    setFindingSwaps(true);
    setSwapError(null);
    try {
      const swaps = await onFindSwaps();
      if (!swaps.length) setSwapError('No sensible swaps for this recipe.');
    } catch (e) {
      setSwapError(e instanceof Error ? e.message : "Couldn't find swaps.");
    } finally {
      setFindingSwaps(false);
    }
  }
  // A new caption from the post (e.g. after Make it again) replaces what's in the box. The screen is remounted
  // for another recipe (see App), so ticks never carry over.
  const [shownCaption, setShownCaption] = useState(recipe.caption);
  if (shownCaption !== recipe.caption) {
    setShownCaption(recipe.caption);
    setCaption(recipe.caption ?? '');
  }

  const r = recipe.recipe;
  const base = baseServings(r?.servings);
  const counted = useMemo(() => countedWords(r?.ingredients ?? []), [r?.ingredients]);
  const busy = recipe.status === 'processing';
  const status = statusLabel(recipe);
  const heroHeight = Math.round(height * 0.52);

  function toggle(i: number) {
    tap();
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  }

  function confirmDelete() {
    Alert.alert('Remove this recipe?', r?.title ?? recipe.url, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: onDelete },
    ]);
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <KeyboardAwareScrollView
        bottomOffset={24}
        contentContainerStyle={{ paddingBottom: insets.bottom + 48 }}
        scrollEventThrottle={32}
        onScroll={(e) => setPastHero(e.nativeEvent.contentOffset.y > heroHeight - insets.top - 72)}
      >
        {/* Hero */}
        <View style={{ height: heroHeight }}>
          <Thumb uri={recipe.photoUri ?? recipe.thumbnailUrl} style={StyleSheet.absoluteFill} iconSize={72} />
          <Shade />
          <View style={[styles.heroText, { bottom: r ? 56 : 24 }]}>
            <Label style={[textOnImage, { opacity: 0.85 }]} numberOfLines={1}>
              {[sourceLabel(recipe.source), recipe.author].filter(Boolean).join('  ·  ')}
            </Label>
            <Display size={52} style={[textOnImage, { marginTop: 6 }]} numberOfLines={4}>
              {r?.title ?? 'New recipe'}
            </Display>
          </View>
        </View>

        <View style={styles.body}>
          {/* Scoreboard */}
          {r && (
            <View style={[styles.stats, { borderColor: c.border, backgroundColor: c.surface }]}>
              <Stat label="Time" value={r.totalTime ?? '—'} />
              <View style={[styles.divider, { backgroundColor: c.border }]} />
              <Stat label="Serves" value={r.servings ? scaleServings(r.servings, scale) : scale === 1 ? '—' : `×${scale}`} />
              <View style={[styles.divider, { backgroundColor: c.border }]} />
              <Stat label="Items" value={String(r.ingredients.length)} />
            </View>
          )}
          {group.length > 1 && (
            <View style={{ marginTop: 20 }}>
              <Label muted style={{ fontSize: 13 }}>
                {`${group.findIndex((g) => g.id === recipe.id) + 1} of ${group.length} recipes from this video`}
              </Label>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.groupRow}>
                {group.map((g, k) => {
                  const here = g.id === recipe.id;
                  return (
                    <Pressable
                      key={g.id}
                      disabled={here}
                      onPress={() => {
                        tap();
                        onOpenRecipe(g.id);
                      }}
                      style={[
                        styles.groupChip,
                        here ? { backgroundColor: c.inverse, borderColor: c.inverse } : { borderColor: c.border },
                      ]}
                    >
                      <Label style={{ color: here ? c.onInverse : c.text }} numberOfLines={1}>
                        {`${k + 1}. ${g.title}`}
                      </Label>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          )}
          {r && recipe.status === 'ready' && (
            <>
              <Servings base={base} scale={scale} onChange={onScaleChange} />
              <Button title="Start cooking" icon="flame-outline" onPress={onCook} style={{ marginTop: 14 }} />
            </>
          )}

          {status && (
            <Card style={[styles.statusCard, recipe.status === 'error' && { borderColor: c.danger }]}>
              {busy ? (
                <Spinner />
              ) : (
                <Icon
                  name={recipe.status === 'error' ? 'alert-circle-outline' : 'information-circle-outline'}
                  color={recipe.status === 'error' ? c.danger : c.text}
                />
              )}
              <Body style={{ flex: 1 }}>{status}</Body>
              {recipe.status === 'needs-key' && (
                <Pressable onPress={onSettings} hitSlop={8}>
                  <Label>Settings</Label>
                </Pressable>
              )}
              {(recipe.status === 'error' || recipe.status === 'needs-caption') && (
                <Pressable onPress={onRelisten} hitSlop={8}>
                  <Label>Try again</Label>
                </Pressable>
              )}
            </Card>
          )}

          {recipe.source === 'Instagram' &&
            !busy &&
            (recipe.status === 'needs-caption' ||
              (recipe.status === 'ready' && !recipe.caption && !recipe.watched && recipe.transcript === undefined)) && (
            <InstagramHelp hasCaption={!!recipe.caption} onConnect={onConnectInstagram} onRetry={onRelisten} />
          )}

          {r?.filledGaps && (
            <View style={[styles.note, { backgroundColor: c.noteBg }]}>
              <Icon name="sparkles-outline" size={20} />
              <Body style={{ flex: 1, fontSize: 14, lineHeight: 20 }}>
                The video didn't give every detail, so some amounts or steps are the AI's best guess. Check them
                against the video.
              </Body>
            </View>
          )}

          {(r || (recipe.tags?.length ?? 0) > 0) && (
            <Tags tags={recipe.tags ?? []} allTags={allTags} onChange={onChangeTags} onPress={onTagPress} />
          )}

          {r && (
            <>
              <SectionHeader title="Ingredients" right={`${checked.size}/${r.ingredients.length}`} />
              {r.swaps === undefined && (
                <Button
                  title={findingSwaps ? 'Finding swaps…' : 'Find ingredient swaps'}
                  icon="swap-horizontal"
                  variant="outline"
                  disabled={findingSwaps || busy}
                  onPress={findSwaps}
                  style={{ marginTop: 14 }}
                />
              )}
              {swapError && <Body style={{ color: c.danger, fontSize: 14, marginTop: 8 }}>{swapError}</Body>}
              <IngredientList
                key={ingredientsKey}
                recipe={r}
                scale={scale}
                checked={checked}
                onToggle={toggle}
                chosen={chosen}
                onChoose={(i, name) =>
                  setChosen((prev) => {
                    const next = { ...prev };
                    if (name === null) delete next[i];
                    else next[i] = name;
                    return next;
                  })
                }
              />
              {(r.swaps?.length ?? 0) > 0 && (
                <Body muted style={{ fontSize: 13, marginTop: 10 }}>
                  Tap the swap button next to an ingredient to use something else.
                </Body>
              )}

              {addedToList === null ? (
                <>
                  <Button
                    title={adding ? 'Adding…' : 'Add to shopping list'}
                    icon="cart-outline"
                    onPress={addToList}
                    disabled={adding || checked.size === r.ingredients.length}
                    style={{ marginTop: 20 }}
                  />
                  <Body muted style={{ fontSize: 13, marginTop: 8, textAlign: 'center' }}>
                    Tick what you already have and it's left off.
                  </Body>
                </>
              ) : (
                <>
                  <Body muted style={{ fontSize: 14, marginTop: 20, textAlign: 'center' }}>
                    {addedToList === 0
                      ? 'These are already on your shopping list.'
                      : `Added ${addedToList} to your shopping list.`}
                  </Body>
                  <Button
                    title="View shopping list"
                    icon="cart-outline"
                    variant="outline"
                    onPress={onOpenShopping}
                    style={{ marginTop: 10 }}
                  />
                </>
              )}

              <SectionHeader title="Method" right={`${r.steps.length} steps`} />
              {r.steps.map((step, i) => (
                <View key={i} style={[styles.step, { borderBottomColor: c.border }]}>
                  <Display size={44} style={{ color: c.textFaint, width: 58 }}>
                    {String(i + 1).padStart(2, '0')}
                  </Display>
                  <Body style={{ flex: 1, paddingTop: 6 }}>{scaleStep(step, scale, counted)}</Body>
                </View>
              ))}

              {r.notes && (
                <>
                  <SectionHeader title="Notes" />
                  <Body style={{ marginTop: 8 }}>{r.notes}</Body>
                </>
              )}

              {recipe.status === 'ready' && (
                <YourNotes
                  rating={recipe.rating}
                  cooked={recipe.cooked ?? []}
                  onRate={onRate}
                  onAddCooked={onAddCooked}
                  onRemoveCooked={onRemoveCooked}
                />
              )}

              {!busy && (
                <>
                  <Button title="Edit recipe" icon="create-outline" variant="outline" onPress={onEdit} style={{ marginTop: 28 }} />
                  {recipe.edited && (
                    <Body muted style={{ fontSize: 13, marginTop: 8, textAlign: 'center' }}>
                      You've edited this recipe.
                    </Body>
                  )}
                </>
              )}
            </>
          )}

          {recipe.sourceLink && (
            <Pressable onPress={() => Linking.openURL(recipe.sourceLink!)} style={styles.sourceLink} hitSlop={6}>
              <Icon name="link" size={18} />
              <Body style={{ flex: 1, fontSize: 14 }} numberOfLines={1}>
                Also used the creator's recipe page: {hostOf(recipe.sourceLink)}
              </Body>
              <Icon name="open-outline" size={16} color={c.textMuted} />
            </Pressable>
          )}

          {recipe.source !== 'Photo' && (
            <Button
              title={fromVideo ? 'Watch the video' : 'Open the page'}
              icon={fromVideo ? 'play' : 'open-outline'}
              variant="outline"
              onPress={() => Linking.openURL(recipe.url)}
              style={{ marginTop: 32 }}
            />
          )}

          {fromVideo && (
            <>
            {/* Source material */}
            <SectionHeader title="From the video" />
            {recipe.watched && !recipe.transcript && !busy && (
              <Body muted style={{ marginTop: 8 }}>
                {recipe.transcriptNote ?? 'The AI watched the whole video, including any text on screen.'}
              </Body>
            )}
            {recipe.transcript ? (
              <Pressable onPress={() => setShowTranscript((v) => !v)}>
                <Body muted style={{ fontStyle: 'italic', marginTop: 8 }} numberOfLines={showTranscript ? undefined : 4}>
                  “{recipe.transcript}”
                </Body>
                <Label style={{ marginTop: 8 }}>{showTranscript ? 'Show less' : 'Show all'}</Label>
              </Pressable>
            ) : recipe.watched && !busy ? null : (
              <Body muted style={{ marginTop: 8 }}>
                {busy
                  ? 'Working on it…'
                  : recipe.transcriptNote ??
                    (canListen ? 'Not listened to yet.' : 'Listening to videos needs the installed app on Android.')}
              </Body>
            )}
            </>
          )}
          {(canListen || !fromVideo) && !busy && (
            <Button
              title={
                r
                  ? group.length > 1
                    ? `Make all ${group.length} again from the ${origin}`
                    : `Make it again from the ${origin}`
                  : 'Try again'
              }
              icon="refresh"
              variant="outline"
              onPress={r ? remake : onRelisten}
              style={{ marginTop: 16 }}
            />
          )}

          {/* Only needed if the automatic route can't read a post. */}
          <Pressable onPress={() => setShowManual((v) => !v)} style={styles.manualToggle} hitSlop={6}>
            <Label muted>{showManual ? 'Hide post text' : 'Something wrong? Edit the post text'}</Label>
            <Icon name={showManual ? 'chevron-up' : 'chevron-down'} size={16} color={c.textMuted} />
          </Pressable>
          {showManual && (
            <>
              <Body muted style={{ marginTop: 4, marginBottom: 12, fontSize: 14, lineHeight: 20 }}>
                The caption from the post. Add or fix details, then remake the recipe.
              </Body>
              <TextInput
                style={[styles.captionInput, { backgroundColor: c.surface, borderColor: c.border, color: c.text }]}
                multiline
                value={caption}
                onChangeText={setCaption}
                placeholder="Caption or recipe text"
                placeholderTextColor={c.textFaint}
                textAlignVertical="top"
              />
              <Button
                title={r ? 'Remake recipe' : 'Make recipe'}
                icon="flash"
                onPress={() => onMakeRecipe(caption.trim())}
                disabled={busy || !caption.trim()}
                style={{ marginTop: 12 }}
              />
            </>
          )}

          <Button
            title="Remove from book"
            icon="trash-outline"
            variant="danger"
            onPress={confirmDelete}
            style={{ marginTop: 40 }}
          />
        </View>
      </KeyboardAwareScrollView>

      <StatusBar style={pastHero && !dark ? 'dark' : 'light'} />
      {/* Floating controls: over the photo they're glass; once scrolled past it, a solid bar with the title. */}
      <View
        style={[
          styles.topBar,
          { paddingTop: insets.top + 8 },
          pastHero && { backgroundColor: c.bg, borderBottomColor: c.border, borderBottomWidth: StyleSheet.hairlineWidth },
        ]}
        pointerEvents="box-none"
      >
        <IconButton name="chevron-back" label="Back" onImage={!pastHero} onPress={onBack} />
        {pastHero && (
          <Display size={22} numberOfLines={1} style={{ flex: 1, marginHorizontal: 12 }}>
            {r?.title ?? 'New recipe'}
          </Display>
        )}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {r && (
            <IconButton
              name={recipe.favourite ? 'heart' : 'heart-outline'}
              label={recipe.favourite ? 'Remove from favourites' : 'Add to favourites'}
              onImage={!pastHero}
              onPress={onToggleFavourite}
            />
          )}
          {r && !busy && <IconButton name="create-outline" label="Edit recipe" onImage={!pastHero} onPress={onEdit} />}
          {recipe.source !== 'Photo' && (
            <IconButton
              name={fromVideo ? 'play' : 'open-outline'}
              label={fromVideo ? 'Watch video' : 'Open page'}
              onImage={!pastHero}
              onPress={() => Linking.openURL(recipe.url)}
            />
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  groupRow: { gap: 8, paddingTop: 10 },
  groupChip: { borderRadius: radius.pill, borderWidth: 1.5, paddingHorizontal: 14, height: 36, justifyContent: 'center', maxWidth: 260 },
  heroText: { position: 'absolute', left: 20, right: 20 },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  body: { paddingHorizontal: 20 },
  stats: {
    flexDirection: 'row',
    marginTop: -28,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 16,
  },
  sourceLink: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 28 },
  manualToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 32 },
  divider: { width: StyleSheet.hairlineWidth, marginVertical: 4 },
  statusCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 20 },
  note: { flexDirection: 'row', gap: 12, borderRadius: radius.input, padding: 14, marginTop: 20 },
  step: { flexDirection: 'row', gap: 8, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  captionInput: {
    minHeight: 130,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
});
