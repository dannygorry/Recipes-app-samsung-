import { StatusBar } from 'expo-status-bar';
import { useIncomingShare } from 'expo-sharing';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Linking,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { detectSource, extractUrl } from './src/links';
import { loadRecipes, saveRecipes, type Recipe } from './src/storage';

export default function App() {
  const [input, setInput] = useState('');
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const { sharedPayloads, clearSharedPayloads } = useIncomingShare();
  const recipesRef = useRef<Recipe[]>([]);
  recipesRef.current = recipes;

  // Load saved recipes once, then save every change.
  useEffect(() => {
    loadRecipes()
      .then(setRecipes)
      .finally(() => setLoaded(true));
  }, []);
  useEffect(() => {
    if (loaded) saveRecipes(recipes).catch(() => setMessage({ text: 'Could not save.', isError: true }));
  }, [recipes, loaded]);

  // Returns true if the text contained a link.
  const addFromText = useCallback((text: string): boolean => {
    const url = extractUrl(text);
    if (!url) return false;
    if (recipesRef.current.some((r) => r.url === url)) {
      setMessage({ text: 'Already in your book.', isError: false });
      return true;
    }
    const recipe: Recipe = { id: `${Date.now()}`, url, source: detectSource(url), addedAt: Date.now() };
    recipesRef.current = [recipe, ...recipesRef.current];
    setRecipes(recipesRef.current);
    setMessage({ text: 'Added to your book.', isError: false });
    return true;
  }, []);

  // Links shared to the app from TikTok, Instagram, etc.
  const handledShare = useRef(false);
  useEffect(() => {
    if (!loaded || sharedPayloads.length === 0) {
      handledShare.current = false;
      return;
    }
    if (handledShare.current) return;
    handledShare.current = true;
    const found = sharedPayloads.some((p) => addFromText(p.value));
    if (!found) setMessage({ text: 'That share had no link in it.', isError: true });
    clearSharedPayloads();
  }, [sharedPayloads, loaded, addFromText, clearSharedPayloads]);

  function addTyped() {
    if (addFromText(input)) setInput('');
    else setMessage({ text: 'Paste a full link starting with http(s)://', isError: true });
  }

  function confirmDelete(recipe: Recipe) {
    Alert.alert('Remove this recipe?', recipe.url, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => setRecipes((prev) => prev.filter((r) => r.id !== recipe.id)),
      },
    ]);
  }

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.title}>Recipe Reels</Text>
      <View style={styles.row}>
        <TextInput
          style={styles.input}
          placeholder="Paste a TikTok or Reel link"
          value={input}
          onChangeText={setInput}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          onSubmitEditing={addTyped}
        />
        <Pressable style={styles.button} onPress={addTyped}>
          <Text style={styles.buttonText}>Add</Text>
        </Pressable>
      </View>
      {message && (
        <Text style={[styles.message, message.isError && styles.error]}>{message.text}</Text>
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
        renderItem={({ item }) => (
          <Pressable
            style={styles.card}
            onPress={() => Linking.openURL(item.url)}
            onLongPress={() => confirmDelete(item)}
          >
            <Text style={styles.source}>{item.source}</Text>
            <Text numberOfLines={1}>{item.url}</Text>
          </Pressable>
        )}
      />
      {recipes.length > 0 && <Text style={styles.hint}>Tap to open · hold to remove</Text>}
      <StatusBar style="auto" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff', padding: 16, paddingTop: 48 },
  title: { fontSize: 28, fontWeight: '700', marginBottom: 16 },
  row: { flexDirection: 'row', gap: 8 },
  input: { flex: 1, borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 10 },
  button: { backgroundColor: '#e4572e', borderRadius: 8, paddingHorizontal: 16, justifyContent: 'center' },
  buttonText: { color: '#fff', fontWeight: '600' },
  message: { color: '#2a7d2a', marginTop: 8 },
  error: { color: '#c00' },
  empty: { color: '#888', marginTop: 24, textAlign: 'center' },
  card: { padding: 12, borderRadius: 8, backgroundColor: '#f5f5f5', marginTop: 12 },
  source: { fontWeight: '600', marginBottom: 4 },
  hint: { color: '#888', textAlign: 'center', marginTop: 8 },
});
