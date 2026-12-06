import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { getApiKey, setApiKey } from '../settings';
import { colors, common } from '../theme';

type Props = { onBack: () => void; onKeySaved: () => void };

export function SettingsScreen({ onBack, onKeySaved }: Props) {
  const [hasKey, setHasKey] = useState(false);
  const [input, setInput] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    getApiKey().then((k) => setHasKey(!!k));
  }, []);

  async function save() {
    const key = input.trim();
    if (!key.startsWith('sk-ant-')) {
      setMessage('That doesn\'t look like an Anthropic API key. It should start with "sk-ant-".');
      return;
    }
    await setApiKey(key);
    setInput('');
    setHasKey(true);
    setMessage('Saved.');
    onKeySaved();
  }

  async function remove() {
    await setApiKey(null);
    setHasKey(false);
    setMessage('Key removed.');
  }

  return (
    <View style={common.screen}>
      <Pressable onPress={onBack} hitSlop={12} style={{ marginBottom: 16 }}>
        <Text style={common.link}>‹ Back</Text>
      </Pressable>
      <Text style={common.title}>Settings</Text>

      <Text style={common.heading}>Claude API key</Text>
      <Text style={styles.body}>
        Recipe Reels uses Claude to turn a video's caption into a recipe. Create a key in the Claude Console and
        paste it here. It stays on this phone, in Android's encrypted storage, and is only sent to Anthropic.
      </Text>
      <Pressable onPress={() => Linking.openURL('https://console.anthropic.com/settings/keys')}>
        <Text style={[common.link, { marginBottom: 12 }]}>Open the Claude Console</Text>
      </Pressable>
      <Text style={[common.muted, { marginBottom: 8 }]}>{hasKey ? 'A key is saved.' : 'No key saved yet.'}</Text>
      <TextInput
        style={common.input}
        placeholder={hasKey ? 'Paste a new key to replace it' : 'sk-ant-…'}
        value={input}
        onChangeText={setInput}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
      />
      <View style={styles.row}>
        <Pressable style={[common.button, { flex: 1 }]} onPress={save}>
          <Text style={common.buttonText}>Save key</Text>
        </Pressable>
        {hasKey && (
          <Pressable style={[common.button, styles.secondary]} onPress={remove}>
            <Text style={[common.buttonText, { color: colors.error }]}>Remove</Text>
          </Pressable>
        )}
      </View>
      {message && <Text style={{ marginTop: 8 }}>{message}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 15, lineHeight: 22, marginBottom: 8, color: colors.text },
  row: { flexDirection: 'row', gap: 8, marginTop: 8 },
  secondary: { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.error },
});
