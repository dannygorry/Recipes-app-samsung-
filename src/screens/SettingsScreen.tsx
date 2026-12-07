import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { canUseInstagramLogin, disconnectInstagram, isInstagramConnected } from '../instagram';
import { getApiKey, setApiKey } from '../settings';
import { fonts, radius, useTheme } from '../theme';
import { Body, Button, Card, Display, Icon, IconButton, Label } from '../ui';

type Props = { onBack: () => void; onKeySaved: () => void; onConnectInstagram: () => void };

export function SettingsScreen({ onBack, onKeySaved, onConnectInstagram }: Props) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [hasKey, setHasKey] = useState(false);
  const [input, setInput] = useState('');
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const [instagram, setInstagram] = useState(false);

  useEffect(() => {
    getApiKey().then((k) => setHasKey(!!k));
    isInstagramConnected().then(setInstagram);
  }, []);

  async function save() {
    const key = input.trim().replace(/^["']|["']$/g, '');
    if (key.startsWith('sk-ant-')) {
      setMessage({ text: 'That\'s a Claude key. The app now uses a free Gemini key instead.', isError: true });
      return;
    }
    // Google's key formats vary, so only catch obvious paste mistakes; Gemini itself checks the key.
    if (key.length < 20 || /\s/.test(key)) {
      setMessage({ text: 'That doesn\'t look like a whole API key. Copy it again from Google AI Studio.', isError: true });
      return;
    }
    await setApiKey(key);
    setInput('');
    setHasKey(true);
    setMessage({ text: 'Key saved.', isError: false });
    onKeySaved();
  }

  async function remove() {
    await setApiKey(null);
    setHasKey(false);
    setMessage({ text: 'Key removed.', isError: false });
  }

  return (
    <KeyboardAwareScrollView
        bottomOffset={24}
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 40, paddingHorizontal: 20 }}
      keyboardShouldPersistTaps="handled"
    >
      <IconButton name="chevron-back" label="Back" onPress={onBack} />
      <Display size={64} style={{ marginTop: 16, marginBottom: 24 }}>
        Settings
      </Display>

      <Card>
        <View style={styles.cardHeader}>
          <Icon name="key-outline" />
          <Label style={{ fontSize: 16, flex: 1 }}>Gemini API key</Label>
          <View style={[styles.statusPill, { backgroundColor: hasKey ? c.inverse : c.surfaceAlt }]}>
            <Label style={{ fontSize: 12, color: hasKey ? c.onInverse : c.textMuted }}>
              {hasKey ? 'Connected' : 'Not set'}
            </Label>
          </View>
        </View>
        <Body muted style={{ fontSize: 14, lineHeight: 21, marginTop: 12 }}>
          Google's Gemini turns each video into a recipe. Its free tier needs no card: sign in to Google AI Studio
          with a Google account, tap Create API key, and paste it here. The key is kept in Android's encrypted storage
          and only sent to Google. On the free tier, Google may use what's sent to improve its products, and there's
          a daily limit on how many recipes you can make.
        </Body>
        <Pressable
          onPress={() => Linking.openURL('https://aistudio.google.com/apikey')}
          style={styles.link}
          hitSlop={6}
        >
          <Label>Open Google AI Studio</Label>
          <Icon name="arrow-forward" size={16} />
        </Pressable>

        <TextInput
          style={[styles.input, { backgroundColor: c.bg, borderColor: c.border, color: c.text }]}
          placeholder={hasKey ? 'Paste a new key to replace it' : 'Paste your Gemini API key'}
          placeholderTextColor={c.textFaint}
          value={input}
          onChangeText={setInput}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
        />
        {message && (
          <Body style={{ fontSize: 14, marginTop: 10, color: message.isError ? c.danger : c.textMuted }}>
            {message.text}
          </Body>
        )}
        <Button title="Save key" onPress={save} disabled={!input.trim()} style={{ marginTop: 14 }} />
        {hasKey && <Button title="Remove key" variant="danger" onPress={remove} style={{ marginTop: 10 }} />}
      </Card>

      {canUseInstagramLogin() && (
        <Card style={{ marginTop: 16 }}>
          <View style={styles.cardHeader}>
            <Icon name="logo-instagram" />
            <Label style={{ fontSize: 16, flex: 1 }}>Instagram</Label>
            <View style={[styles.statusPill, { backgroundColor: instagram ? c.inverse : c.surfaceAlt }]}>
              <Label style={{ fontSize: 12, color: instagram ? c.onInverse : c.textMuted }}>
                {instagram ? 'Connected' : 'Not connected'}
              </Label>
            </View>
          </View>
          <Body muted style={{ fontSize: 14, lineHeight: 21, marginTop: 12 }}>
            Instagram hides most Reels from apps that aren't logged in. Log in once here and the app reads the
            caption and video of Reels you share to it, like a browser would. Your password goes only to Instagram.
            This isn't an official Instagram feature, so use it for your own recipes only.
          </Body>
          {instagram ? (
            <Button
              title="Disconnect Instagram"
              variant="danger"
              onPress={async () => {
                await disconnectInstagram();
                setInstagram(false);
              }}
              style={{ marginTop: 14 }}
            />
          ) : (
            <Button title="Connect Instagram" icon="logo-instagram" onPress={onConnectInstagram} style={{ marginTop: 14 }} />
          )}
        </Card>
      )}

      <Card style={{ marginTop: 16 }}>
        <View style={styles.cardHeader}>
          <Icon name="phone-portrait-outline" />
          <Label style={{ fontSize: 16 }}>Your data</Label>
        </View>
        <Body muted style={{ fontSize: 14, lineHeight: 21, marginTop: 12 }}>
          Recipes and their photos are stored only on this phone. To write a recipe, the app sends the post's
          caption and the video (or a photo post's pictures) to Google's Gemini, which watches it and is then asked
          to delete it. The video is also deleted from the phone straight after.
        </Body>
      </Card>
    </KeyboardAwareScrollView>
  );
}

const styles = StyleSheet.create({
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  statusPill: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14, marginBottom: 16 },
  input: {
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    height: 52,
    fontFamily: fonts.body,
    fontSize: 16,
  },
});
