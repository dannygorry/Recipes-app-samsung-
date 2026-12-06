import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import {
  FlatList,
  Linking,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

type SavedLink = {
  id: string;
  url: string;
  source: 'TikTok' | 'Instagram' | 'Other';
  addedAt: number;
};

function detectSource(url: string): SavedLink['source'] {
  if (/tiktok\.com/i.test(url)) return 'TikTok';
  if (/instagram\.com/i.test(url)) return 'Instagram';
  return 'Other';
}

export default function App() {
  const [input, setInput] = useState('');
  const [links, setLinks] = useState<SavedLink[]>([]);
  const [error, setError] = useState<string | null>(null);

  function addLink() {
    const url = input.trim();
    if (!/^https?:\/\//i.test(url)) {
      setError('Paste a full link starting with http(s)://');
      return;
    }
    setLinks((prev) => [
      { id: String(Date.now()), url, source: detectSource(url), addedAt: Date.now() },
      ...prev,
    ]);
    setInput('');
    setError(null);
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
          onSubmitEditing={addLink}
        />
        <Pressable style={styles.button} onPress={addLink}>
          <Text style={styles.buttonText}>Add</Text>
        </Pressable>
      </View>
      {error && <Text style={styles.error}>{error}</Text>}
      <FlatList
        data={links}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={<Text style={styles.empty}>No recipes yet.</Text>}
        renderItem={({ item }) => (
          <Pressable style={styles.card} onPress={() => Linking.openURL(item.url)}>
            <Text style={styles.source}>{item.source}</Text>
            <Text numberOfLines={1}>{item.url}</Text>
          </Pressable>
        )}
      />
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
  error: { color: '#c00', marginTop: 8 },
  empty: { color: '#888', marginTop: 24, textAlign: 'center' },
  card: { padding: 12, borderRadius: 8, backgroundColor: '#f5f5f5', marginTop: 12 },
  source: { fontWeight: '600', marginBottom: 4 },
});
