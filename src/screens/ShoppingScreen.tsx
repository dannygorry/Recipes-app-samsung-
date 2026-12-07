import { useMemo, useState } from 'react';
import { Alert, Pressable, Share, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { itemsLeft, recipesOnList, shoppingSections, shoppingText, type ShoppingEntry, type ShoppingRow } from '../shopping';
import { fonts, radius, useTheme } from '../theme';
import { Body, Button, Display, Icon, IconButton, Label, tap } from '../ui';

type Props = {
  items: ShoppingEntry[];
  onBack: () => void;
  onToggle: (ids: string[], checked: boolean) => void;
  onRemove: (ids: string[]) => void;
  onRemoveRecipe: (recipeId: string) => void;
  onAdd: (text: string) => void;
  onClear: (onlyTicked: boolean) => void;
  onOpenRecipe: (id: string) => void;
};

export function ShoppingScreen({ items, onBack, onToggle, onRemove, onRemoveRecipe, onAdd, onClear, onOpenRecipe }: Props) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [input, setInput] = useState('');
  const sections = useMemo(() => shoppingSections(items), [items]);
  const recipes = useMemo(() => recipesOnList(items), [items]);
  const left = useMemo(() => itemsLeft(items), [items]);
  const ticked = sections.reduce((n, s) => n + s.rows.filter((r) => r.checked).length, 0);

  // What each recipe asked for, before the amounts were added together.
  function showDetails(row: ShoppingRow) {
    const lines = row.entries.map((e) => `• ${e.line}${e.recipeTitle ? ` (${e.recipeTitle})` : ''}`);
    Alert.alert(row.name, lines.join('\n'));
  }

  function removeRecipe(recipe: { id: string; title: string }) {
    Alert.alert(`Remove ${recipe.title}?`, "Its ingredients are taken off the list (amounts other recipes need stay).", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => onRemoveRecipe(recipe.id) },
    ]);
  }

  function add() {
    if (!input.trim()) return;
    onAdd(input);
    setInput('');
  }

  return (
    <KeyboardAwareScrollView
        bottomOffset={24}
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 40, paddingHorizontal: 20 }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.topRow}>
        <IconButton name="chevron-back" label="Back" onPress={onBack} />
        {left > 0 && (
          <IconButton name="share-outline" label="Send list" onPress={() => Share.share({ message: shoppingText(items) })} />
        )}
      </View>
      <View style={styles.titleRow}>
        <Display size={64}>Shopping</Display>
        <Display size={28} style={{ color: c.textFaint, marginBottom: 8 }}>
          {String(left).padStart(2, '0')}
        </Display>
      </View>

      <View style={[styles.addRow, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Icon name="add" color={c.textMuted} />
        <TextInput
          style={[styles.addInput, { color: c.text }]}
          placeholder="Add an item"
          placeholderTextColor={c.textFaint}
          value={input}
          onChangeText={setInput}
          onSubmitEditing={add}
          submitBehavior="submit"
          returnKeyType="done"
        />
        {input.trim() !== '' && (
          <Pressable onPress={add} hitSlop={8}>
            <Label>Add</Label>
          </Pressable>
        )}
      </View>

      {items.length === 0 && (
        <View style={styles.empty}>
          <Icon name="cart-outline" size={40} color={c.textFaint} />
          <Body muted style={{ textAlign: 'center', marginTop: 12 }}>
            Your list is empty. Open a recipe and tap Add to shopping list, or type an item above.
          </Body>
        </View>
      )}

      {recipes.length > 0 && (
        <View style={{ marginTop: 24 }}>
          <Label style={{ color: c.textMuted, marginBottom: 10 }}>For</Label>
          <View style={styles.chips}>
            {recipes.map((r) => (
              <View key={r.id} style={[styles.chip, { borderColor: c.border, backgroundColor: c.surface }]}>
                <Pressable onPress={() => onOpenRecipe(r.id)} style={{ flexShrink: 1 }}>
                  <Body numberOfLines={1} style={{ fontSize: 14 }}>
                    {r.title}
                  </Body>
                </Pressable>
                <Pressable onPress={() => removeRecipe(r)} hitSlop={10} accessibilityLabel={`Remove ${r.title}`}>
                  <Icon name="close" size={16} color={c.textFaint} />
                </Pressable>
              </View>
            ))}
          </View>
        </View>
      )}

      {sections.map((section) => (
        <View key={section.category} style={{ marginTop: 28 }}>
          <View style={[styles.groupHeader, { borderBottomColor: c.text }]}>
            <Display size={24} style={{ flex: 1 }} numberOfLines={1}>
              {section.category}
            </Display>
          </View>
          {section.rows.map((row) => {
            const ids = row.entries.map((e) => e.id);
            return (
              <View key={row.key} style={[styles.item, { borderBottomColor: c.border }]}>
                <Pressable
                  onPress={() => {
                    tap();
                    onToggle(ids, !row.checked);
                  }}
                  onLongPress={() => showDetails(row)}
                  style={styles.itemMain}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: row.checked }}
                  accessibilityHint="Long press to see what each recipe needs"
                >
                  <View
                    style={[
                      styles.check,
                      {
                        borderColor: row.checked ? c.inverse : c.textFaint,
                        backgroundColor: row.checked ? c.inverse : 'transparent',
                      },
                    ]}
                  >
                    {row.checked && <Icon name="checkmark" size={16} color={c.onInverse} />}
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.nameRow}>
                      <Body
                        style={{
                          flex: 1,
                          color: row.checked ? c.textFaint : c.text,
                          textDecorationLine: row.checked ? 'line-through' : 'none',
                        }}
                      >
                        {row.name}
                      </Body>
                      {row.amountText !== '' && (
                        <Body style={{ fontFamily: fonts.bodySemi, color: row.checked ? c.textFaint : c.text }}>
                          {row.amountText}
                        </Body>
                      )}
                    </View>
                    {row.recipes.length > 0 && (
                      <Body muted numberOfLines={1} style={{ fontSize: 12, marginTop: 2 }}>
                        {row.recipes.map((r) => r.title).join(' · ')}
                        {row.entries.length > row.recipes.length ? ' · added by you' : ''}
                      </Body>
                    )}
                  </View>
                </Pressable>
                <Pressable onPress={() => onRemove(ids)} hitSlop={10} accessibilityLabel={`Remove ${row.name}`}>
                  <Icon name="close" size={20} color={c.textFaint} />
                </Pressable>
              </View>
            );
          })}
        </View>
      ))}

      {items.length > 0 && (
        <View style={{ marginTop: 32, gap: 10 }}>
          {ticked > 0 && (
            <Button title={`Clear ticked (${ticked})`} icon="checkmark-done" variant="outline" onPress={() => onClear(true)} />
          )}
          <Button
            title="Clear list"
            variant="danger"
            onPress={() =>
              Alert.alert('Clear the shopping list?', 'Every item will be removed.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Clear', style: 'destructive', onPress: () => onClear(false) },
              ])
            }
          />
        </View>
      )}
    </KeyboardAwareScrollView>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', justifyContent: 'space-between' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, marginTop: 16, marginBottom: 20 },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    height: 52,
  },
  addInput: { flex: 1, fontFamily: fonts.body, fontSize: 16, height: '100%' },
  empty: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 20 },
  groupHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 8, borderBottomWidth: 2 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  nameRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: '100%',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingVertical: 6,
    paddingLeft: 14,
    paddingRight: 10,
  },
  itemMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
