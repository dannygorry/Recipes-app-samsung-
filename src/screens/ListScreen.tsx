import * as Clipboard from 'expo-clipboard';
import { useEffect, useMemo, useState } from 'react';
import {
  BackHandler,
  FlatList,
  ScrollView,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { extractUrl, sourceLabel } from '../links';
import { EMPTY_FILTER, matchRecipe, tagCounts, type ListFilter, type Match } from '../search';
import type { Recipe } from '../storage';
import { fonts, radius, useTheme } from '../theme';
import { Body, Button, Chip, Display, Icon, IconButton, Label, Shade, Spinner, tap, textOnImage, Thumb } from '../ui';

type Props = {
  recipes: Recipe[];
  loaded: boolean;
  loadError: string | null; // the saved recipes couldn't be read
  onRetryLoad: () => void;
  message: { text: string; isError: boolean } | null;
  onAdd: (text: string) => boolean;
  onAddPhotos: () => Promise<boolean>; // true once a recipe was added
  onOpen: (id: string) => void;
  onSettings: () => void;
  filter: ListFilter;
  onFilterChange: (filter: ListFilter) => void;
  shoppingCount: number; // unticked items
  onShopping: () => void;
  onPlan: () => void;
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
      return r.source === 'Instagram' ? "Instagram hid this post. Connect Instagram in Settings" : "Couldn't read this post. Tap Try again";
  }
}

const SOURCES = ['TikTok', 'Instagram'] as const;

export function ListScreen({
  recipes,
  loaded,
  loadError,
  onRetryLoad,
  message,
  onAdd,
  onAddPhotos,
  onOpen,
  onSettings,
  filter,
  onFilterChange,
  shoppingCount,
  onShopping,
  onPlan,
}: Props) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [adding, setAdding] = useState(false);
  const { query } = filter;
  const setQuery = (q: string) => onFilterChange({ ...filter, query: q });
  const filtering = query.trim() !== '' || filter.source !== null || filter.tags.length > 0 || filter.favourites;

  const shown = useMemo(
    () =>
      recipes
        .map((recipe) => ({ recipe, match: matchRecipe(recipe, filter) }))
        .filter((x): x is { recipe: Recipe; match: Match } => x.match !== null),
    [recipes, filter],
  );
  // Selected tags first so they're always in view, then the rest, most used first.
  const tags = useMemo(() => {
    const rest = tagCounts(recipes).map((t) => t.tag).filter((t) => !filter.tags.includes(t));
    return [...filter.tags, ...rest];
  }, [recipes, filter.tags]);

  function toggleTag(tag: string) {
    const selected = filter.tags.includes(tag);
    onFilterChange({ ...filter, tags: selected ? filter.tags.filter((t) => t !== tag) : [...filter.tags, tag] });
  }

  const gap = 12;
  const cardWidth = (width - 20 * 2 - gap) / 2;

  const header = (
    <View style={{ paddingTop: insets.top + 12 }}>
      <View style={styles.topRow}>
        <Label muted>Recipe Reels</Label>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <IconButton name="calendar-outline" label="Meal plan" onPress={onPlan} />
          <View>
            <IconButton name="cart-outline" label={`Shopping list, ${shoppingCount} items`} onPress={onShopping} />
            {shoppingCount > 0 && (
              <View pointerEvents="none" style={[styles.cartBadge, { backgroundColor: c.inverse, borderColor: c.bg }]}>
                <Label style={{ color: c.onInverse, fontSize: 11, letterSpacing: 0 }}>
                  {shoppingCount > 99 ? '99+' : shoppingCount}
                </Label>
              </View>
            )}
          </View>
          <IconButton name="settings-outline" label="Settings" onPress={onSettings} />
        </View>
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
          placeholder="Dish or ingredients: egg, rice"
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

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipScroll}
        contentContainerStyle={styles.chips}
        keyboardShouldPersistTaps="handled"
      >
        <Chip title="All" selected={!filtering} onPress={() => onFilterChange(EMPTY_FILTER)} />
        <Chip
          title="Favourites"
          selected={filter.favourites}
          onPress={() => onFilterChange({ ...filter, favourites: !filter.favourites })}
        />
        {SOURCES.map((s) => (
          <Chip
            key={s}
            title={s}
            selected={filter.source === s}
            onPress={() => onFilterChange({ ...filter, source: filter.source === s ? null : s })}
          />
        ))}
        {tags.length > 0 && <View style={[styles.chipDivider, { backgroundColor: c.border }]} />}
        {tags.map((t) => (
          <Chip key={t} title={`#${t}`} selected={filter.tags.includes(t)} onPress={() => toggleTag(t)} />
        ))}
      </ScrollView>
      {filtering && recipes.length > 0 && (
        <Label muted style={{ marginBottom: 14 }}>
          {shown.length} {shown.length === 1 ? 'recipe' : 'recipes'}
        </Label>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <FlatList
        data={shown}
        keyExtractor={(item) => item.recipe.id}
        keyboardShouldPersistTaps="handled"
        numColumns={2}
        columnWrapperStyle={{ gap }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 120, gap }}
        ListHeaderComponent={header}
        ListEmptyComponent={
          loadError ? (
            <LoadFailed message={loadError} onRetry={onRetryLoad} onSettings={onSettings} />
          ) : !loaded ? (
            <View style={{ marginTop: 40 }}>
              <Spinner />
            </View>
          ) : loaded ? (
            recipes.length === 0 ? (
              <EmptyState onAdd={() => setAdding(true)} />
            ) : (
              <Body muted style={{ textAlign: 'center', marginTop: 40 }}>
                No recipes match.
              </Body>
            )
          ) : undefined
        }
        renderItem={({ item }) => (
          <RecipeCard
            recipe={item.recipe}
            hits={query.trim() ? item.match.ingredientHits : []}
            width={cardWidth}
            onPress={() => onOpen(item.recipe.id)}
          />
        )}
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

      <AddSheet visible={adding} onClose={() => setAdding(false)} onAdd={onAdd} onAddPhotos={onAddPhotos} />
    </View>
  );
}

function RecipeCard({
  recipe,
  hits,
  width,
  onPress,
}: {
  recipe: Recipe;
  hits: string[];
  width: number;
  onPress: () => void;
}) {
  const { c } = useTheme();
  const status = statusLabel(recipe);
  const busy = recipe.status === 'processing';
  const title = recipe.recipe?.title ?? (busy ? 'New recipe' : (recipe.author ?? 'Untitled'));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, recipe.favourite && 'favourite', sourceLabel(recipe.source), busy ? 'being made' : status]
        .filter(Boolean)
        .join(', ')}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [{ width, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
    >
      <Thumb uri={recipe.photoUri ?? recipe.thumbnailUrl} style={[styles.cardImage, { width, height: width * 1.35 }]} />
      <Shade style={styles.cardImage} />
      <View style={styles.badge}>
        <Label style={[textOnImage, { fontSize: 12 }]}>{sourceLabel(recipe.source)}</Label>
      </View>
      {recipe.favourite && (
        <View style={styles.favourite}>
          <Icon name="heart" size={18} color="#fff" />
        </View>
      )}
      {busy && (
        <View style={[StyleSheet.absoluteFill, styles.busy]}>
          <Spinner color="#fff" />
        </View>
      )}
      <View style={styles.cardText}>
        <Display size={24} style={textOnImage} numberOfLines={3}>
          {title}
        </Display>
        {hits.length > 0 ? (
          <View style={{ marginTop: 6, gap: 2 }}>
            {hits.slice(0, 3).map((h) => (
              <View key={h} style={styles.statusRow}>
                <Icon name="checkmark-circle" size={14} color="#fff" />
                <Label style={[textOnImage, { fontSize: 12, flexShrink: 1 }]} numberOfLines={1}>
                  {h}
                </Label>
              </View>
            ))}
          </View>
        ) : status ? (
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

// The saved recipes couldn't be read. Nothing is saved over them until they load or a backup is restored.
function LoadFailed({ message, onRetry, onSettings }: { message: string; onRetry: () => void; onSettings: () => void }) {
  return (
    <View style={styles.empty}>
      <Icon name="alert-circle-outline" size={36} />
      <Display size={32} style={{ textAlign: 'center', marginTop: 12 }}>
        {message}
      </Display>
      <Body muted style={{ textAlign: 'center', marginTop: 8, marginBottom: 24 }}>
        Nothing has been changed or deleted. Try again, or restart the app. If it keeps happening, restore a backup
        in Settings (the unreadable copy is kept aside).
      </Body>
      <Button title="Try again" icon="refresh" onPress={onRetry} />
      <Button title="Settings" icon="settings-outline" variant="outline" onPress={onSettings} style={{ marginTop: 12 }} />
    </View>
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

// The "add a link" panel. Drawn over the screen rather than in a separate window, so it can sit
// right above the keyboard instead of behind it.
function AddSheet({
  visible,
  onClose,
  onAdd,
  onAddPhotos,
}: {
  visible: boolean;
  onClose: () => void;
  onAdd: (t: string) => boolean;
  onAddPhotos: () => Promise<boolean>;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [clipboardLink, setClipboardLink] = useState<string | null>(null);
  const [addingPhotos, setAddingPhotos] = useState(false);

  // Android's back button closes the panel first.
  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, onClose]);

  // Offer the copied link, if there is one.
  useEffect(() => {
    if (!visible) return;
    Clipboard.getStringAsync()
      .then((t) => setClipboardLink(extractUrl(t ?? '')))
      .catch(() => setClipboardLink(null));
  }, [visible]);

  if (!visible) return null;

  function addPhotos() {
    setAddingPhotos(true);
    onAddPhotos()
      .then((added) => added && onClose())
      .finally(() => setAddingPhotos(false));
  }

  function submit(value = text) {
    if (onAdd(value)) {
      setText('');
      onClose();
    }
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={StyleSheet.absoluteFill}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: c.bg, paddingBottom: Math.max(insets.bottom, 12) + 12 }]}>
        <View style={[styles.grabber, { backgroundColor: c.border }]} />
        <Display size={36}>Add a recipe</Display>
        <Body muted style={{ marginTop: 4, marginBottom: 18 }}>
          Paste a TikTok or Instagram Reel link, or a recipe website's link.
        </Body>
        {clipboardLink && !text && (
          <Button
            title="Paste copied link"
            icon="clipboard-outline"
            variant="outline"
            onPress={() => submit(clipboardLink)}
            style={{ marginBottom: 12 }}
          />
        )}
        <View style={[styles.search, { backgroundColor: c.surface, borderColor: c.border, marginBottom: 16 }]}>
          <Icon name="link" size={20} color={c.textMuted} />
          <TextInput
            autoFocus={!clipboardLink}
            style={[styles.searchInput, { color: c.text }]}
            placeholder="https://www.tiktok.com/…"
            placeholderTextColor={c.textFaint}
            value={text}
            onChangeText={setText}
            autoCapitalize="none"
            // Plain text keyboard with autofill off, so Android doesn't treat it as a login field.
            autoComplete="off"
            importantForAutofill="no"
            textContentType="none"
            returnKeyType="done"
            onSubmitEditing={() => submit()}
          />
        </View>
        <Button title="Add to book" icon="arrow-forward" onPress={() => submit()} disabled={!text.trim()} />
        <Button
          title={addingPhotos ? 'Adding…' : 'Use photos of a recipe'}
          icon="images-outline"
          variant="outline"
          onPress={addPhotos}
          disabled={addingPhotos}
          style={{ marginTop: 12 }}
        />
        <Body muted style={{ fontSize: 13, marginTop: 8, textAlign: 'center' }}>
          A cookbook page or a recipe card. Take the photo first, then pick it here.
        </Body>
      </View>
    </KeyboardAvoidingView>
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
  chipScroll: { marginHorizontal: -20, marginTop: 14, marginBottom: 20 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20 },
  cartBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipDivider: { width: 1.5, height: 24, marginHorizontal: 4 },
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
  favourite: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: radius.pill,
    padding: 5,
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
