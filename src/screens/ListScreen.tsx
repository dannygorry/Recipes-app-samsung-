import { useMemo, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Recipe } from '../storage';
import { fonts, radius, useTheme } from '../theme';
import { Body, Button, Chip, Display, Icon, IconButton, Label, Shade, Spinner, tap, textOnImage, Thumb } from '../ui';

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
      return 'Needs the recipe text';
  }
}

const FILTERS = ['All', 'TikTok', 'Instagram'] as const;
type Filter = (typeof FILTERS)[number];

export function ListScreen({ recipes, loaded, message, onAdd, onOpen, onSettings }: Props) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('All');
  const [adding, setAdding] = useState(false);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return recipes.filter((r) => {
      if (filter !== 'All' && r.source !== filter) return false;
      if (!q) return true;
      const haystack = [r.recipe?.title, r.author, ...(r.recipe?.ingredients ?? [])].join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [recipes, query, filter]);

  const gap = 12;
  const cardWidth = (width - 20 * 2 - gap) / 2;

  const header = (
    <View style={{ paddingTop: insets.top + 12 }}>
      <View style={styles.topRow}>
        <Label muted>Recipe Reels</Label>
        <IconButton name="settings-outline" label="Settings" onPress={onSettings} />
      </View>
      <View style={styles.titleRow}>
        <Display size={64}>Recipes</Display>
        <Display size={28} style={{ color: c.textFaint, marginLeft: 8, marginBottom: 6 }}>
          {String(recipes.length).padStart(2, '0')}
        </Display>
      </View>

      <View style={[styles.search, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Icon name="search" size={20} color={c.textMuted} />
        <TextInput
          style={[styles.searchInput, { color: c.text }]}
          placeholder="Search recipes or ingredients"
          placeholderTextColor={c.textFaint}
          value={query}
          onChangeText={setQuery}
          returnKeyType="search"
        />
        {query.length > 0 && (
          <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityLabel="Clear search">
            <Icon name="close-circle" size={20} color={c.textFaint} />
          </Pressable>
        )}
      </View>

      <View style={styles.chips}>
        {FILTERS.map((f) => (
          <Chip key={f} title={f} selected={filter === f} onPress={() => setFilter(f)} />
        ))}
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <FlatList
        data={shown}
        keyExtractor={(item) => item.id}
        numColumns={2}
        columnWrapperStyle={{ gap }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 120, gap }}
        ListHeaderComponent={header}
        ListEmptyComponent={
          loaded ? (
            recipes.length === 0 ? (
              <EmptyState onAdd={() => setAdding(true)} />
            ) : (
              <Body muted style={{ textAlign: 'center', marginTop: 40 }}>
                No recipes match.
              </Body>
            )
          ) : undefined
        }
        renderItem={({ item }) => <RecipeCard recipe={item} width={cardWidth} onPress={() => onOpen(item.id)} />}
      />

      {message && (
        <View
          style={[
            styles.toast,
            { bottom: insets.bottom + 104, backgroundColor: message.isError ? c.danger : c.inverse },
          ]}
          pointerEvents="none"
        >
          <Icon
            name={message.isError ? 'alert-circle' : 'checkmark-circle'}
            size={18}
            color={message.isError ? '#fff' : c.onInverse}
          />
          <Body style={{ color: message.isError ? '#fff' : c.onInverse, fontSize: 14, flexShrink: 1 }}>
            {message.text}
          </Body>
        </View>
      )}

      {recipes.length > 0 && (
        <Pressable
          accessibilityLabel="Add a recipe"
          onPress={() => {
            tap();
            setAdding(true);
          }}
          style={({ pressed }) => [
            styles.fab,
            { bottom: insets.bottom + 24, backgroundColor: c.inverse, transform: [{ scale: pressed ? 0.94 : 1 }] },
          ]}
        >
          <Icon name="add" size={34} color={c.onInverse} />
        </Pressable>
      )}

      <AddSheet visible={adding} onClose={() => setAdding(false)} onAdd={onAdd} />
    </View>
  );
}

function RecipeCard({ recipe, width, onPress }: { recipe: Recipe; width: number; onPress: () => void }) {
  const { c } = useTheme();
  const status = statusLabel(recipe);
  const busy = recipe.status === 'processing';
  const title = recipe.recipe?.title ?? (busy ? 'New recipe' : (recipe.author ?? 'Untitled'));
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [{ width, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
    >
      <Thumb uri={recipe.photoUri ?? recipe.thumbnailUrl} style={[styles.cardImage, { width, height: width * 1.35 }]} />
      <Shade style={styles.cardImage} />
      <View style={styles.badge}>
        <Label style={[textOnImage, { fontSize: 12 }]}>{recipe.source}</Label>
      </View>
      {busy && (
        <View style={[StyleSheet.absoluteFill, styles.busy]}>
          <Spinner color="#fff" />
        </View>
      )}
      <View style={styles.cardText}>
        <Display size={24} style={textOnImage} numberOfLines={3}>
          {title}
        </Display>
        {status ? (
          <View style={styles.statusRow}>
            <View style={[styles.dot, { backgroundColor: recipe.status === 'error' ? c.danger : '#fff' }]} />
            <Label style={[textOnImage, { fontSize: 12, flexShrink: 1 }]} numberOfLines={2}>
              {status}
            </Label>
          </View>
        ) : (
          recipe.recipe?.totalTime && (
            <View style={styles.statusRow}>
              <Icon name="time-outline" size={14} color="#fff" />
              <Label style={[textOnImage, { fontSize: 13 }]}>{recipe.recipe.totalTime}</Label>
            </View>
          )
        )}
      </View>
    </Pressable>
  );
}

function EmptyState({ onAdd }: { onAdd: () => void }) {
  const { c } = useTheme();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, { borderColor: c.text }]}>
        <Icon name="flame-outline" size={36} />
      </View>
      <Display size={36} style={{ textAlign: 'center' }}>
        Start your book
      </Display>
      <Body muted style={{ textAlign: 'center', marginTop: 8, marginBottom: 24 }}>
        Share a cooking video to Recipe Reels from TikTok or Instagram, or paste its link.
      </Body>
      <Button title="Add a link" icon="link" onPress={onAdd} />
    </View>
  );
}

function AddSheet({
  visible,
  onClose,
  onAdd,
}: {
  visible: boolean;
  onClose: () => void;
  onAdd: (t: string) => boolean;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');

  function submit() {
    if (onAdd(text)) {
      setText('');
      onClose();
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.sheet, { backgroundColor: c.bg, paddingBottom: insets.bottom + 20 }]}>
          <View style={[styles.grabber, { backgroundColor: c.border }]} />
          <Display size={36}>Add a recipe</Display>
          <Body muted style={{ marginTop: 4, marginBottom: 18 }}>
            Paste a TikTok or Instagram Reel link.
          </Body>
          <View style={[styles.search, { backgroundColor: c.surface, borderColor: c.border, marginBottom: 16 }]}>
            <Icon name="link" size={20} color={c.textMuted} />
            <TextInput
              autoFocus
              style={[styles.searchInput, { color: c.text }]}
              placeholder="https://www.tiktok.com/…"
              placeholderTextColor={c.textFaint}
              value={text}
              onChangeText={setText}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              onSubmitEditing={submit}
            />
          </View>
          <Button title="Add to book" icon="arrow-forward" onPress={submit} disabled={!text.trim()} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 4, marginBottom: 18 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    height: 52,
  },
  searchInput: { flex: 1, fontFamily: fonts.body, fontSize: 16, height: '100%' },
  chips: { flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 20 },
  cardImage: { borderRadius: radius.card },
  badge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  busy: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.card,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  cardText: { position: 'absolute', left: 12, right: 12, bottom: 12 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  toast: {
    position: 'absolute',
    left: 20,
    right: 20,
    borderRadius: radius.input,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  fab: {
    position: 'absolute',
    right: 20,
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  empty: { alignItems: 'center', paddingHorizontal: 12, marginTop: 40 },
  emptyIcon: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10 },
  grabber: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, marginBottom: 18 },
});
