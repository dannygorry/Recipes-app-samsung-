import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { canUseInstagramLogin, disconnectInstagram, isInstagramConnected } from '../instagram';
import { getAIChoice, getKey, setAIChoice, setKey, type AIChoice, type Provider } from '../settings';
import { fonts, radius, useTheme } from '../theme';
import { Body, Button, Card, Chip, Display, Icon, IconButton, Label } from '../ui';

type Props = { onBack: () => void; onKeySaved: () => void; onConnectInstagram: () => void };

const CHOICES: { value: AIChoice; title: string; text: string }[] = [
  {
    value: 'gemini',
    title: 'Gemini',
    text: "Free. Gemini watches and listens to the whole video. There's a daily limit, and on the free tier Google may use what's sent to improve its products.",
  },
  {
    value: 'claude',
    title: 'Claude Haiku',
    text: "Paid, about half a cent per recipe. Claude looks at a frame from every second of the video (it can't take video files) and reads what the phone hears being said.",
  },
  {
    value: 'both',
    title: 'Gemini, then Claude',
    text: 'Gemini first, for free. If Gemini fails or hits its daily limit, Claude Haiku makes the recipe instead.',
  },
];

export function SettingsScreen({ onBack, onKeySaved, onConnectInstagram }: Props) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [choice, setChoice] = useState<AIChoice>('gemini');
  const [instagram, setInstagram] = useState(false);

  useEffect(() => {
    getAIChoice().then(setChoice);
    isInstagramConnected().then(setInstagram);
  }, []);

  async function choose(value: AIChoice) {
    setChoice(value);
    await setAIChoice(value);
    onKeySaved(); // recipes waiting for a key may be makeable now
  }

  const current = CHOICES.find((x) => x.value === choice)!;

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
          <Icon name="sparkles-outline" />
          <Label style={{ fontSize: 16, flex: 1 }}>Who writes the recipes</Label>
        </View>
        <View style={styles.choices}>
          {CHOICES.map((x) => (
            <Chip key={x.value} title={x.title} selected={choice === x.value} onPress={() => choose(x.value)} />
          ))}
        </View>
        <Body muted style={{ fontSize: 14, lineHeight: 21, marginTop: 12 }}>
          {current.text}
        </Body>
      </Card>

      <KeyCard
        provider="gemini"
        title="Gemini API key"
        about="Free, no card needed: sign in to Google AI Studio with a Google account, tap Create API key, and paste it here."
        linkTitle="Open Google AI Studio"
        linkUrl="https://aistudio.google.com/apikey"
        check={(key) =>
          key.startsWith('sk-ant-') ? "That's a Claude key: paste it in the Claude box below." : null
        }
        onSaved={onKeySaved}
      />

      <KeyCard
        provider="claude"
        title="Claude API key"
        about="Paid: sign in at platform.claude.com, add some credit (a few dollars lasts hundreds of recipes on Claude Haiku), create an API key, and paste it here."
        linkTitle="Open the Claude Console"
        linkUrl="https://platform.claude.com/settings/keys"
        check={(key) => (key.startsWith('sk-ant-') ? null : 'Claude keys start with sk-ant-. Copy it again from the Claude Console.')}
        onSaved={onKeySaved}
      />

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
          to delete it; or, for Claude, frames from the video and what the phone heard, to Anthropic. Keys are kept
          in Android's encrypted storage and only sent to their own company. The video is deleted from the phone
          straight after.
        </Body>
      </Card>
    </KeyboardAwareScrollView>
  );
}

function KeyCard({
  provider,
  title,
  about,
  linkTitle,
  linkUrl,
  check,
  onSaved,
}: {
  provider: Provider;
  title: string;
  about: string;
  linkTitle: string;
  linkUrl: string;
  check: (key: string) => string | null; // a problem with the key, or null
  onSaved: () => void;
}) {
  const { c } = useTheme();
  const [hasKey, setHasKey] = useState(false);
  const [input, setInput] = useState('');
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  useEffect(() => {
    getKey(provider).then((k) => setHasKey(!!k));
  }, [provider]);

  async function save() {
    const key = input.trim().replace(/^["']|["']$/g, '');
    // Key formats vary, so only catch obvious paste mistakes; the AI itself checks the key.
    const problem =
      key.length < 20 || /\s/.test(key) ? "That doesn't look like a whole API key. Copy it again." : check(key);
    if (problem) {
      setMessage({ text: problem, isError: true });
      return;
    }
    await setKey(provider, key);
    setInput('');
    setHasKey(true);
    setMessage({ text: 'Key saved.', isError: false });
    onSaved();
  }

  async function remove() {
    await setKey(provider, null);
    setHasKey(false);
    setMessage({ text: 'Key removed.', isError: false });
  }

  return (
    <Card style={{ marginTop: 16 }}>
      <View style={styles.cardHeader}>
        <Icon name="key-outline" />
        <Label style={{ fontSize: 16, flex: 1 }}>{title}</Label>
        <View style={[styles.statusPill, { backgroundColor: hasKey ? c.inverse : c.surfaceAlt }]}>
          <Label style={{ fontSize: 12, color: hasKey ? c.onInverse : c.textMuted }}>{hasKey ? 'Connected' : 'Not set'}</Label>
        </View>
      </View>
      <Body muted style={{ fontSize: 14, lineHeight: 21, marginTop: 12 }}>
        {about}
      </Body>
      <Pressable onPress={() => Linking.openURL(linkUrl)} style={styles.link} hitSlop={6}>
        <Label>{linkTitle}</Label>
        <Icon name="arrow-forward" size={16} />
      </Pressable>
      <TextInput
        style={[styles.input, { backgroundColor: c.bg, borderColor: c.border, color: c.text }]}
        placeholder={hasKey ? 'Paste a new key to replace it' : `Paste your ${title}`}
        placeholderTextColor={c.textFaint}
        value={input}
        onChangeText={setInput}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
      />
      {message && (
        <Body style={{ fontSize: 14, marginTop: 10, color: message.isError ? c.danger : c.textMuted }}>{message.text}</Body>
      )}
      <Button title="Save key" onPress={save} disabled={!input.trim()} style={{ marginTop: 14 }} />
      {hasKey && <Button title="Remove key" variant="danger" onPress={remove} style={{ marginTop: 10 }} />}
    </Card>
  );
}

const styles = StyleSheet.create({
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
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
