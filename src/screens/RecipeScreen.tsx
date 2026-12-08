import { StatusBar } from 'expo-status-bar';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Swap } from '../ai';
import { canUseInstagramLogin, isInstagramConnected } from '../instagram';
import { baseServings, countedWords, scaleIngredient, scaleServings, scaleStep } from '../scale';
import { normalizeTag } from '../search';
import type { Recipe } from '../storage';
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
}: Props) {
  // Remaking from the video replaces any changes you made by hand, so ask first.
  const remake = () => {
    const others = group.length > 1 ? ` (and the other ${group.length - 1} from this video)` : '';
    if (!recipe.edited) return onRelisten();
    Alert.alert('Replace your edits?', `Making it again from the video replaces the changes you made to this recipe${others}.`, [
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
  const [openSwap, setOpenSwap] = useState<number | null>(null);
  const [chosen, setChosen] = useState<Record<number, string>>({}); // ingredient index -> swap in use
  const [findingSwaps, setFindingSwaps] = useState(false);
  const [swapError, setSwapError] = useState<string | null>(null);
  const [addedToList, setAddedToList] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);

  // Swaps point at ingredient positions, so forget them when the recipe is remade.
  const ingredientsKey = recipe.recipe?.ingredients.join('\n');
  useEffect(() => {
    setChosen({});
    setOpenSwap(null);
    setAddedToList(null);
  }, [ingredientsKey]);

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
  useEffect(() => setCaption(recipe.caption ?? ''), [recipe.caption]);
  useEffect(() => setChecked(new Set()), [recipe.id]);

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
              {[recipe.source, recipe.author].filter(Boolean).join('  ·  ')}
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
              {r.ingredients.map((original, i) => {
                const done = checked.has(i);
                const swap = r.swaps?.find((x) => x.ingredient === i);
                const item = scaleIngredient(chosen[i] ?? original, scale);
                const open = openSwap === i;
                const part = r.sections?.find((s) => s.firstIngredient === i);
                return (
                  <Fragment key={i}>
                    {part && (
                      <Label style={[styles.partTitle, { color: c.textMuted }]} accessibilityRole="header">
                        {part.title}
                      </Label>
                    )}
                    <View style={[styles.ingredientBlock, { borderBottomColor: c.border }]}>
                      <View style={styles.ingredientRow}>
                        <Pressable
                          onPress={() => toggle(i)}
                          style={styles.ingredient}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: done }}
                        >
                          <View
                            style={[
                              styles.check,
                              {
                                borderColor: done ? c.inverse : c.textFaint,
                                backgroundColor: done ? c.inverse : 'transparent',
                              },
                            ]}
                          >
                            {done && <Icon name="checkmark" size={16} color={c.onInverse} />}
                          </View>
                          <View style={{ flex: 1 }}>
                            <Body
                              style={{
                                color: done ? c.textFaint : c.text,
                                textDecorationLine: done ? 'line-through' : 'none',
                              }}
                            >
                              {item}
                            </Body>
                            {chosen[i] && (
                              <Body muted style={{ fontSize: 13, marginTop: 2 }}>
                                Instead of {original}
                              </Body>
                            )}
                          </View>
                        </Pressable>
                        {swap && (
                          <Pressable
                            onPress={() => {
                              tap();
                              setOpenSwap(open ? null : i);
                            }}
                            hitSlop={8}
                            style={[
                              styles.swapButton,
                              open || chosen[i]
                                ? { backgroundColor: c.inverse, borderColor: c.inverse }
                                : { borderColor: c.border },
                            ]}
                            accessibilityLabel={`Swaps for ${original}`}
                          >
                            <Icon name="swap-horizontal" size={18} color={open || chosen[i] ? c.onInverse : c.text} />
                          </Pressable>
                        )}
                      </View>
                      {open && swap && (
                        <View style={[styles.swapList, { backgroundColor: c.surface, borderColor: c.border }]}>
                          {[{ name: original, note: 'As in the video' }, ...swap.alternatives].map((alt, k) => {
                            const selected = k === 0 ? !chosen[i] : chosen[i] === alt.name;
                            return (
                              <Pressable
                                key={k}
                                onPress={() => {
                                  tap();
                                  setChosen((prev) => {
                                    const next = { ...prev };
                                    if (k === 0) delete next[i];
                                    else next[i] = alt.name;
                                    return next;
                                  });
                                  setOpenSwap(null);
                                }}
                                style={[styles.swapOption, k > 0 && { borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth }]}
                              >
                                <Icon
                                  name={selected ? 'radio-button-on' : 'radio-button-off'}
                                  size={20}
                                  color={selected ? c.text : c.textFaint}
                                />
                                <View style={{ flex: 1 }}>
                                  <Body style={{ fontFamily: fonts.bodyMedium }}>{alt.name}</Body>
                                  <Body muted style={{ fontSize: 13, lineHeight: 18, marginTop: 2 }}>
                                    {alt.note}
                                  </Body>
                                </View>
                              </Pressable>
                            );
                          })}
                        </View>
                      )}
                    </View>
                  </Fragment>
                );
              })}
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

          <Button
            title="Watch the video"
            icon="play"
            variant="outline"
            onPress={() => Linking.openURL(recipe.url)}
            style={{ marginTop: 32 }}
          />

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
          {canListen && !busy && (
            <Button
              title={r ? (group.length > 1 ? `Make all ${group.length} again from the video` : 'Make it again from the video') : 'Try again'}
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
      {/* Floating controls over the hero */}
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
          {r && !busy && <IconButton name="create-outline" label="Edit recipe" onImage={!pastHero} onPress={onEdit} />}
          <IconButton name="play" label="Watch video" onImage={!pastHero} onPress={() => Linking.openURL(recipe.url)} />
        </View>
      </View>
    </View>
  );
}

// Shown when Instagram hid the post. Connecting usually fixes it.
function InstagramHelp({
  hasCaption,
  onConnect,
  onRetry,
}: {
  hasCaption: boolean;
  onConnect: () => void;
  onRetry: () => void;
}) {
  const [connected, setConnected] = useState<boolean | null>(null);
  useEffect(() => {
    isInstagramConnected().then(setConnected);
  }, []);
  if (connected === null || !canUseInstagramLogin()) return null;
  return (
    <Card style={{ marginTop: 20 }}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Icon name="logo-instagram" />
        <Body style={{ flex: 1, fontSize: 15, lineHeight: 21 }}>
          {connected
            ? `Instagram didn't give the ${hasCaption ? 'video' : 'caption'} this time. Try again, or paste the caption below.`
            : `Instagram hid this post's ${hasCaption ? 'video' : 'caption and video'}. Connect your Instagram once and the app can read Reels you share.`}
        </Body>
      </View>
      {connected ? (
        <Button title="Try again" icon="refresh" variant="outline" onPress={onRetry} style={{ marginTop: 14 }} />
      ) : (
        <Button title="Connect Instagram" icon="logo-instagram" onPress={onConnect} style={{ marginTop: 14 }} />
      )}
    </Card>
  );
}

// Tap a tag to see every recipe with it; Edit to add or remove tags.
function Tags({
  tags,
  allTags,
  onChange,
  onPress,
}: {
  tags: string[];
  allTags: string[];
  onChange: (tags: string[]) => void;
  onPress: (tag: string) => void;
}) {
  const { c } = useTheme();
  const [editing, setEditing] = useState(false);
  const [input, setInput] = useState('');
  const typed = normalizeTag(input);
  const suggestions = allTags.filter((t) => !tags.includes(t) && (!typed || t.startsWith(typed))).slice(0, 8);

  function add(tag: string) {
    const t = normalizeTag(tag);
    if (t && !tags.includes(t)) onChange([...tags, t]);
    setInput('');
  }

  return (
    <View>
      <SectionHeader
        title="Tags"
        right={
          <Pressable
            onPress={() => {
              tap();
              if (editing && typed) add(typed);
              setEditing(!editing);
            }}
            hitSlop={10}
          >
            <Label>{editing ? 'Done' : tags.length ? 'Edit' : 'Add'}</Label>
          </Pressable>
        }
      />
      <View style={styles.tagWrap}>
        {tags.map((t) =>
          editing ? (
            <Pressable
              key={t}
              onPress={() => {
                tap();
                onChange(tags.filter((x) => x !== t));
              }}
              style={[styles.tag, { backgroundColor: c.inverse, borderColor: c.inverse }]}
              accessibilityLabel={`Remove ${t}`}
            >
              <Label style={{ color: c.onInverse }}>#{t}</Label>
              <Icon name="close" size={16} color={c.onInverse} />
            </Pressable>
          ) : (
            <Pressable
              key={t}
              onPress={() => {
                tap();
                onPress(t);
              }}
              style={[styles.tag, { borderColor: c.border }]}
            >
              <Label style={{ color: c.text }}>#{t}</Label>
            </Pressable>
          ),
        )}
        {!editing && tags.length === 0 && (
          <Body muted style={{ fontSize: 14 }}>
            No tags yet.
          </Body>
        )}
      </View>
      {editing && (
        <>
          <TextInput
            style={[styles.tagInput, { backgroundColor: c.surface, borderColor: c.border, color: c.text }]}
            placeholder="Add a tag, e.g. dinner"
            placeholderTextColor={c.textFaint}
            value={input}
            onChangeText={setInput}
            onSubmitEditing={() => add(input)}
            submitBehavior="submit"
            returnKeyType="done"
            autoCapitalize="none"
            autoFocus={tags.length === 0}
          />
          {suggestions.length > 0 && (
            <View style={[styles.tagWrap, { marginTop: 10 }]}>
              {suggestions.map((t) => (
                <Pressable
                  key={t}
                  onPress={() => {
                    tap();
                    add(t);
                  }}
                  style={[styles.tag, { borderColor: c.border, borderStyle: 'dashed' }]}
                >
                  <Icon name="add" size={16} color={c.textMuted} />
                  <Label muted>{t}</Label>
                </Pressable>
              ))}
            </View>
          )}
        </>
      )}
    </View>
  );
}

// More or fewer servings: every amount in the ingredients and the method follows.
// When the recipe says how many it serves you pick a number of servings; otherwise a multiple (½×, 2×...).
function Servings({ base, scale, onChange }: { base: number | null; scale: number; onChange: (scale: number) => void }) {
  const { c } = useTheme();
  const step = base ? 1 / base : 0.5;
  const min = base ? 1 / base : 0.5;
  const value = base ? `${+(base * scale).toFixed(1)}` : `×${+scale.toFixed(2)}`;
  const set = (next: number) => {
    tap();
    onChange(Math.round(Math.max(min, Math.min(next, 20)) * 1000) / 1000);
  };
  return (
    <View style={[styles.servings, { borderColor: c.border }]}>
      <View style={{ flex: 1 }}>
        <Label style={{ fontSize: 15 }}>{base ? 'Servings' : 'Amount'}</Label>
        <Body muted style={{ fontSize: 13 }}>
          {scale === 1 ? 'As in video' : `Scaled ×${+scale.toFixed(2)}`}
        </Body>
      </View>
      {scale !== 1 && (
        <Pressable onPress={() => set(1)} hitSlop={8} style={{ marginRight: 6 }}>
          <Label muted>Reset</Label>
        </Pressable>
      )}
      <Pressable
        onPress={() => set(scale - step)}
        disabled={scale <= min + 1e-9}
        style={[styles.stepper, { borderColor: c.border, opacity: scale <= min + 1e-9 ? 0.35 : 1 }]}
        accessibilityLabel="Fewer"
      >
        <Icon name="remove" size={20} />
      </Pressable>
      <Display size={30} style={{ fontFamily: fonts.displayUpright, minWidth: 48, textAlign: 'center' }}>
        {value}
      </Display>
      <Pressable onPress={() => set(scale + step)} style={[styles.stepper, { borderColor: c.border }]} accessibilityLabel="More">
        <Icon name="add" size={20} />
      </Pressable>
    </View>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Display size={30} style={{ fontFamily: fonts.displayUpright }} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Display>
      <Label muted style={{ fontSize: 12, marginTop: 2 }}>
        {label}
      </Label>
    </View>
  );
}

const styles = StyleSheet.create({
  groupRow: { gap: 8, paddingTop: 10 },
  groupChip: { borderRadius: radius.pill, borderWidth: 1.5, paddingHorizontal: 14, height: 36, justifyContent: 'center', maxWidth: 260 },
  servings: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  stepper: { width: 40, height: 40, borderRadius: 20, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  partTitle: { fontSize: 13, letterSpacing: 1.2, textTransform: 'uppercase', marginTop: 22, marginBottom: 2 },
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
  tagWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    paddingHorizontal: 14,
    height: 36,
  },
  tagInput: {
    marginTop: 14,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    height: 48,
    fontFamily: fonts.body,
    fontSize: 16,
  },
  sourceLink: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 28 },
  manualToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 32 },
  stat: { flex: 1, alignItems: 'center', paddingHorizontal: 8 },
  divider: { width: StyleSheet.hairlineWidth, marginVertical: 4 },
  statusCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 20 },
  note: { flexDirection: 'row', gap: 12, borderRadius: radius.input, padding: 14, marginTop: 20 },
  ingredientBlock: { borderBottomWidth: StyleSheet.hairlineWidth },
  ingredientRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  ingredient: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  swapButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swapList: { borderRadius: radius.input, borderWidth: StyleSheet.hairlineWidth, marginBottom: 14 },
  swapOption: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14 },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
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
