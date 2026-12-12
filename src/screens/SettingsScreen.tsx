import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, TextInput, View } from 'react-native';
import {
  chooseBackupFolder,
  getBackupStatus,
  makeBackup,
  pickBackupFile,
  planRestore,
  readBackup,
  restorePhotos,
  shareBackup,
  stopAutoBackup,
  type BackupStatus,
} from '../backup';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { MealPlan } from '../mealPlan';
import { canUseInstagramLogin, disconnectInstagram, isInstagramConnected } from '../instagram';
import { getAIChoice, getKey, setAIChoice, setKey, type AIChoice, type Provider } from '../settings';
import type { ShoppingEntry } from '../shopping';
import type { Recipe } from '../storage';
import { fonts, radius, useTheme } from '../theme';
import { Body, Button, Card, Chip, Display, Icon, IconButton, Label } from '../ui';

type Props = {
  onBack: () => void;
  onKeySaved: () => void;
  onConnectInstagram: () => void;
  getData: () => { recipes: Recipe[]; shopping: ShoppingEntry[]; mealPlan: MealPlan };
  onRestore: (recipes: Recipe[], shopping: ShoppingEntry[], mealPlan: MealPlan) => Promise<void>;
};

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

export function SettingsScreen({ onBack, onKeySaved, onConnectInstagram, getData, onRestore }: Props) {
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

      <BackupCard getData={getData} onRestore={onRestore} />

      <Card style={{ marginTop: 16 }}>
        <View style={styles.cardHeader}>
          <Icon name="phone-portrait-outline" />
          <Label style={{ fontSize: 16 }}>Your data</Label>
        </View>
        <Body muted style={{ fontSize: 14, lineHeight: 21, marginTop: 12 }}>
          Recipes and their photos are stored on this phone, plus any backups you make. To write a recipe, the app sends the post's
          caption and the video (or a photo post's pictures) to Google's Gemini, which watches it and is then asked
          to delete it; or, for Claude, frames from the video and what the phone heard, to Anthropic. Keys are kept
          in Android's encrypted storage and only sent to their own company. The video is deleted from the phone
          straight after.
        </Body>
      </Card>
    </KeyboardAwareScrollView>
  );
}

function ago(t: number): string {
  const mins = Math.round((Date.now() - t) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

function BackupCard({
  getData,
  onRestore,
}: {
  getData: () => { recipes: Recipe[]; shopping: ShoppingEntry[]; mealPlan: MealPlan };
  onRestore: (recipes: Recipe[], shopping: ShoppingEntry[], mealPlan: MealPlan) => Promise<void>;
}) {
  const { c } = useTheme();
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const refresh = () => getBackupStatus().then(setStatus);
  useEffect(() => {
    refresh();
  }, []);

  async function run(label: string, job: () => Promise<string | null>) {
    setBusy(label);
    setMessage(null);
    try {
      const text = await job();
      if (text) setMessage({ text, isError: false });
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : 'Something went wrong.', isError: true });
    } finally {
      setBusy(null);
      refresh();
    }
  }

  const backupNow = () =>
    run('Preparing…', async () => {
      const { recipes, shopping, mealPlan } = getData();
      await shareBackup(await makeBackup(recipes, shopping, mealPlan));
      return null;
    });

  const chooseFolder = () =>
    run('Saving…', async () => {
      const { recipes, shopping, mealPlan } = getData();
      const json = await makeBackup(recipes, shopping, mealPlan);
      return (await chooseBackupFolder(json)) ? 'Backed up. It stays up to date from now on.' : null;
    });

  const restore = () =>
    run('Reading…', async () => {
      const text = await pickBackupFile();
      if (text === null) return null;
      const backup = readBackup(text);
      const { recipes, shopping, mealPlan } = getData();
      const plan = planRestore(backup, recipes, shopping, mealPlan);
      if (!plan.recipes.length && !plan.shopping.length && !plan.planned) return 'Everything in that backup is already here.';
      const ok = await new Promise<boolean>((resolve) =>
        Alert.alert(
          'Restore this backup?',
          `Adds ${plan.recipes.length} recipe${plan.recipes.length === 1 ? '' : 's'}` +
            (plan.shopping.length ? `, ${plan.shopping.length} shopping list item${plan.shopping.length === 1 ? '' : 's'}` : '') +
            (plan.planned ? `, ${plan.planned} planned meal${plan.planned === 1 ? '' : 's'}` : '') +
            ". Nothing you have now is changed or removed.",
          [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Restore', onPress: () => resolve(true) },
          ],
          { cancelable: true, onDismiss: () => resolve(false) },
        ),
      );
      if (!ok) return null;
      await onRestore(await restorePhotos(plan.recipes, backup.photos), plan.shopping, plan.mealPlan);
      const restored = `Restored ${plan.recipes.length} recipe${plan.recipes.length === 1 ? '' : 's'}.`;
      return backup.skipped
        ? `${restored} ${backup.skipped} damaged entr${backup.skipped === 1 ? 'y was' : 'ies were'} left out.`
        : restored;
    });

  return (
    <Card style={{ marginTop: 16 }}>
      <View style={styles.cardHeader}>
        <Icon name="cloud-upload-outline" />
        <Label style={{ fontSize: 16, flex: 1 }}>Backup</Label>
        <View style={[styles.statusPill, { backgroundColor: status?.folderUri ? c.inverse : c.surfaceAlt }]}>
          <Label style={{ fontSize: 12, color: status?.folderUri ? c.onInverse : c.textMuted }}>
            {status?.folderUri ? 'Auto' : 'Off'}
          </Label>
        </View>
      </View>
      <Body muted style={{ fontSize: 14, lineHeight: 21, marginTop: 12 }}>
        One file with every recipe, its photo and your shopping list. Save it to Google Drive with Back up now, so a
        lost or reset phone doesn't lose your recipes. Your AI keys aren't included.
      </Body>
      <Body style={{ fontSize: 14, marginTop: 10 }}>
        {status?.lastAt ? `Last backup: ${ago(status.lastAt)}` : 'Not backed up yet.'}
      </Body>

      <Button
        title={busy === 'Preparing…' ? busy : 'Back up now'}
        icon="share-outline"
        onPress={backupNow}
        disabled={!!busy}
        style={{ marginTop: 14 }}
      />
      <Body muted style={{ fontSize: 13, lineHeight: 18, marginTop: 6 }}>
        Then pick Drive (or email it to yourself).
      </Body>

      <View style={[styles.divider, { backgroundColor: c.border }]} />
      <Label style={{ fontSize: 15 }}>Auto backup</Label>
      <Body muted style={{ fontSize: 14, lineHeight: 21, marginTop: 6 }}>
        {status?.folderUri
          ? `Kept up to date in ${status.folderName} after every change. It stays there even if the app is uninstalled.`
          : 'Pick a folder on your phone, like Documents, and the backup there is updated after every change. It stays even if the app is uninstalled.'}
      </Body>
      <Button
        title={busy === 'Saving…' ? busy : status?.folderUri ? 'Change folder' : 'Choose a folder'}
        icon="folder-open-outline"
        variant="outline"
        onPress={chooseFolder}
        disabled={!!busy}
        style={{ marginTop: 12 }}
      />
      {status?.folderUri && (
        <Button
          title="Turn off auto backup"
          variant="danger"
          onPress={() => run('', async () => (await stopAutoBackup(), 'Auto backup is off. Your last backup file is still there.'))}
          disabled={!!busy}
          style={{ marginTop: 10 }}
        />
      )}

      <View style={[styles.divider, { backgroundColor: c.border }]} />
      <Button
        title={busy === 'Reading…' ? busy : 'Restore from a backup'}
        icon="download-outline"
        variant="outline"
        onPress={restore}
        disabled={!!busy}
      />
      <Body muted style={{ fontSize: 13, lineHeight: 18, marginTop: 6 }}>
        Adds back the recipes from a backup file that aren't in the app.
      </Body>
      {message && (
        <Body style={{ fontSize: 14, marginTop: 12, color: message.isError ? c.danger : c.textMuted }}>{message.text}</Body>
      )}
    </Card>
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
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 18 },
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
