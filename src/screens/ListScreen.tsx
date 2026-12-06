import { useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { Recipe } from '../storage';
import { colors, common } from '../theme';

type Props = {
  recipes: Recipe[];
  loaded: boolean;
  message: { text: string; isError: boolean } | null;
  onAdd: (text: string) => boolean;
  onOpen: (id: string) => void;
  onSettings: () => void;
};

export function statusLabel(r: Recipe): string | null {
  switch (r.status) {
    case 'processing':
      return r.progress ?? 'Making recipe…';
    case 'needs-key':
      return 'Add your API key in Settings';
    case 'error':
      return r.error ?? 'Something went wrong';
    case 'ready':
      return null;
    default:
      return 'Tap to add the recipe text';
  }
}

export function ListScreen({ recipes, loaded, message, onAdd, onOpen, onSettings }: Props) {
  const [input, setInput] = useState('');

  function add() {
    if (onAdd(input)) setInput('');
  }

  return (
    <View style={common.screen}>
      <View style={styles.header}>
        <Text style={common.title}>Recipe Reels</Text>
        <Pressable onPress={onSettings} hitSlop={12}>
          <Text style={common.link}>Settings</Text>
        </Pressable>
      </View>
      <View style={styles.row}>
        <TextInput
          style={[common.input, { flex: 1 }]}
          placeholder="Paste a TikTok or Reel link"
          value={input}
          onChangeText={setInput}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          onSubmitEditing={add}
        />
        <Pressable style={common.button} onPress={add}>
          <Text style={common.buttonText}>Add</Text>
        </Pressable>
      </View>
      {message && (
        <Text style={[styles.message, message.isError && common.error]}>{message.text}</Text>
      )}
      <FlatList
        data={recipes}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={
          loaded ? (
            <Text style={styles.empty}>
              No recipes yet. Share a video to Recipe Reels from TikTok or Instagram, or paste a link.
            </Text>
          ) : undefined
        }
        renderItem={({ item }) => {
          const status = statusLabel(item);
          return (
            <Pressable style={styles.card} onPress={() => onOpen(item.id)}>
              {item.thumbnailUrl ? (
                <Image source={{ uri: item.thumbnailUrl }} style={styles.thumb} />
              ) : (
                <View style={[styles.thumb, styles.thumbEmpty]} />
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle} numberOfLines={2}>
                  {item.recipe?.title ?? item.author ?? item.url}
                </Text>
                <Text style={common.muted} numberOfLines={1}>
                  {item.source}
                  {item.recipe?.totalTime ? ` · ${item.recipe.totalTime}` : ''}
                </Text>
                {status && (
                  <View style={styles.statusRow}>
                    {item.status === 'processing' && <ActivityIndicator size="small" color={colors.accent} />}
                    <Text
                      style={[common.muted, item.status === 'error' && common.error]}
                      numberOfLines={2}
                    >
                      {status}
                    </Text>
                  </View>
                )}
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  row: { flexDirection: 'row', gap: 8 },
  message: { color: colors.ok, marginTop: 8 },
  empty: { color: colors.muted, marginTop: 24, textAlign: 'center' },
  card: { flexDirection: 'row', gap: 12, padding: 10, borderRadius: 8, backgroundColor: colors.card, marginTop: 12 },
  thumb: { width: 64, height: 86, borderRadius: 6 },
  thumbEmpty: { backgroundColor: '#e2e2e2' },
  cardTitle: { fontWeight: '600', fontSize: 16, marginBottom: 2 },
  statusRow: { flexDirection: 'row', gap: 6, alignItems: 'center', marginTop: 4 },
});
