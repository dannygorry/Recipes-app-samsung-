import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
};

export function RecipeScreen({ recipe, onBack, onMakeRecipe, onDelete, onSettings, onRelisten, canListen }: Props) {
  const { c, dark } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [caption, setCaption] = useState(recipe.caption ?? '');
  const [showTranscript, setShowTranscript] = useState(false);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [pastHero, setPastHero] = useState(false);
  useEffect(() => setCaption(recipe.caption ?? ''), [recipe.caption]);
  useEffect(() => setChecked(new Set()), [recipe.id]);

  const r = recipe.recipe;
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
      <ScrollView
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
              <Stat label="Serves" value={r.servings ?? '—'} />
              <View style={[styles.divider, { backgroundColor: c.border }]} />
              <Stat label="Items" value={String(r.ingredients.length)} />
            </View>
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
            </Card>
          )}

          {r?.filledGaps && (
            <View style={[styles.note, { backgroundColor: c.noteBg }]}>
              <Icon name="sparkles-outline" size={20} />
              <Body style={{ flex: 1, fontSize: 14, lineHeight: 20 }}>
                The video didn't give every detail, so some amounts or steps are Claude's best guess. Check them
                against the video.
              </Body>
            </View>
          )}

          {r && (
            <>
              <SectionHeader title="Ingredients" right={`${checked.size}/${r.ingredients.length}`} />
              {r.ingredients.map((item, i) => {
                const done = checked.has(i);
                return (
                  <Pressable
                    key={i}
                    onPress={() => toggle(i)}
                    style={[styles.ingredient, { borderBottomColor: c.border }]}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: done }}
                  >
                    <View
                      style={[
                        styles.check,
                        { borderColor: done ? c.inverse : c.textFaint, backgroundColor: done ? c.inverse : 'transparent' },
                      ]}
                    >
                      {done && <Icon name="checkmark" size={16} color={c.onInverse} />}
                    </View>
                    <Body
                      style={{
                        flex: 1,
                        color: done ? c.textFaint : c.text,
                        textDecorationLine: done ? 'line-through' : 'none',
                      }}
                    >
                      {item}
                    </Body>
                  </Pressable>
                );
              })}

              <SectionHeader title="Method" right={`${r.steps.length} steps`} />
              {r.steps.map((step, i) => (
                <View key={i} style={[styles.step, { borderBottomColor: c.border }]}>
                  <Display size={44} style={{ color: c.textFaint, width: 58 }}>
                    {String(i + 1).padStart(2, '0')}
                  </Display>
                  <Body style={{ flex: 1, paddingTop: 6 }}>{step}</Body>
                </View>
              ))}

              {r.notes && (
                <>
                  <SectionHeader title="Notes" />
                  <Body style={{ marginTop: 8 }}>{r.notes}</Body>
                </>
              )}
            </>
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
          {recipe.transcript ? (
            <Pressable onPress={() => setShowTranscript((v) => !v)}>
              <Body muted style={{ fontStyle: 'italic', marginTop: 8 }} numberOfLines={showTranscript ? undefined : 4}>
                “{recipe.transcript}”
              </Body>
              <Label style={{ marginTop: 8 }}>{showTranscript ? 'Show less' : 'Show all'}</Label>
            </Pressable>
          ) : (
            <Body muted style={{ marginTop: 8 }}>
              {busy
                ? 'Listening…'
                : recipe.transcriptNote ??
                  (canListen ? 'Not listened to yet.' : 'Listening to videos needs the installed app on Android.')}
            </Body>
          )}
          {canListen && !busy && (
            <Button
              title={recipe.transcript ? 'Listen again' : 'Listen to the video'}
              icon="mic-outline"
              variant="outline"
              onPress={onRelisten}
              style={{ marginTop: 16 }}
            />
          )}

          <SectionHeader title="Post text" />
          <Body muted style={{ marginTop: 8, marginBottom: 12, fontSize: 14, lineHeight: 20 }}>
            {recipe.caption
              ? 'The caption from the post. Edit it or add details, then remake the recipe.'
              : "Couldn't read the caption. Paste it, or type the recipe from the video."}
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

          <Button
            title="Remove from book"
            icon="trash-outline"
            variant="danger"
            onPress={confirmDelete}
            style={{ marginTop: 40 }}
          />
        </View>
      </ScrollView>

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
        <IconButton name="play" label="Watch video" onImage={!pastHero} onPress={() => Linking.openURL(recipe.url)} />
      </View>
    </View>
  );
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
  stat: { flex: 1, alignItems: 'center', paddingHorizontal: 8 },
  divider: { width: StyleSheet.hairlineWidth, marginVertical: 4 },
  statusCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 20 },
  note: { flexDirection: 'row', gap: 12, borderRadius: radius.input, padding: 14, marginTop: 20 },
  ingredient: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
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
