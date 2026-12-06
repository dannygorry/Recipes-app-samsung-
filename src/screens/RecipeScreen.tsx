import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { Recipe } from '../storage';
import { colors, common } from '../theme';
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
  const [caption, setCaption] = useState(recipe.caption ?? '');
  const [showTranscript, setShowTranscript] = useState(false);
  useEffect(() => setCaption(recipe.caption ?? ''), [recipe.caption]);
  const r = recipe.recipe;
  const busy = recipe.status === 'processing';
  const status = statusLabel(recipe);

  function confirmDelete() {
    Alert.alert('Remove this recipe?', r?.title ?? recipe.url, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: onDelete },
    ]);
  }

  return (
    <ScrollView style={common.screen} contentContainerStyle={{ paddingBottom: 64 }}>
      <View style={styles.header}>
        <Pressable onPress={onBack} hitSlop={12}>
          <Text style={common.link}>‹ Back</Text>
        </Pressable>
        <Pressable onPress={() => Linking.openURL(recipe.url)} hitSlop={12}>
          <Text style={common.link}>Watch video</Text>
        </Pressable>
      </View>

      <Text style={common.title}>{r?.title ?? 'New recipe'}</Text>
      <Text style={common.muted}>
        {[recipe.author, recipe.source, r?.servings && `Serves ${r.servings}`, r?.totalTime]
          .filter(Boolean)
          .join(' · ')}
      </Text>

      {status && (
        <View style={styles.statusRow}>
          {busy && <ActivityIndicator color={colors.accent} />}
          <Text style={[common.muted, recipe.status === 'error' && common.error, { flex: 1 }]}>{status}</Text>
          {recipe.status === 'needs-key' && (
            <Pressable onPress={onSettings}>
              <Text style={common.link}>Settings</Text>
            </Pressable>
          )}
        </View>
      )}

      {r && (
        <>
          {r.filledGaps && (
            <Text style={styles.warn}>
              The video didn't give every detail, so some amounts or steps are Claude's best guess. Check them
              against the video.
            </Text>
          )}
          <Text style={common.heading}>Ingredients</Text>
          {r.ingredients.map((item, i) => (
            <Text key={i} style={styles.line}>
              • {item}
            </Text>
          ))}
          <Text style={common.heading}>Steps</Text>
          {r.steps.map((step, i) => (
            <Text key={i} style={styles.line}>
              {i + 1}. {step}
            </Text>
          ))}
          {r.notes && (
            <>
              <Text style={common.heading}>Notes</Text>
              <Text style={styles.line}>{r.notes}</Text>
            </>
          )}
        </>
      )}

      <Text style={common.heading}>What's said in the video</Text>
      {recipe.transcript ? (
        <>
          <Text style={styles.transcript} numberOfLines={showTranscript ? undefined : 4}>
            {recipe.transcript}
          </Text>
          <Pressable onPress={() => setShowTranscript((v) => !v)}>
            <Text style={common.link}>{showTranscript ? 'Show less' : 'Show all'}</Text>
          </Pressable>
        </>
      ) : (
        <Text style={common.muted}>
          {busy
            ? 'Listening…'
            : recipe.transcriptNote ??
              (canListen ? 'Not listened to yet.' : 'Listening to videos needs the installed app on Android.')}
        </Text>
      )}
      {canListen && !busy && (
        <Pressable onPress={onRelisten} style={{ marginTop: 8 }}>
          <Text style={common.link}>{recipe.transcript ? 'Listen again and remake' : 'Listen to the video'}</Text>
        </Pressable>
      )}

      <Text style={common.heading}>Post text</Text>
      <Text style={[common.muted, { marginBottom: 8 }]}>
        {recipe.caption
          ? 'The caption from the post. You can edit it or add details, then remake the recipe.'
          : "Couldn't read the caption from this link. Paste the caption or type the recipe from the video here."}
      </Text>
      <TextInput
        style={[common.input, styles.captionInput]}
        multiline
        value={caption}
        onChangeText={setCaption}
        placeholder="Caption or recipe text"
        textAlignVertical="top"
      />
      <Pressable
        style={[common.button, { marginTop: 8, opacity: busy || !caption.trim() ? 0.5 : 1 }]}
        disabled={busy || !caption.trim()}
        onPress={() => onMakeRecipe(caption.trim())}
      >
        <Text style={common.buttonText}>{r ? 'Remake recipe from this text' : 'Make recipe'}</Text>
      </Pressable>

      <Pressable onPress={confirmDelete} style={{ marginTop: 32, alignItems: 'center' }}>
        <Text style={common.error}>Remove from book</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  statusRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 12 },
  warn: { backgroundColor: colors.warnBg, padding: 10, borderRadius: 8, marginTop: 12 },
  line: { fontSize: 16, lineHeight: 24, marginBottom: 4, color: colors.text },
  captionInput: { minHeight: 120 },
  transcript: { fontSize: 15, lineHeight: 22, color: colors.text, fontStyle: 'italic', marginBottom: 4 },
});
