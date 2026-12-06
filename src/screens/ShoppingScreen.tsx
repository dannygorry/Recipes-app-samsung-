import { useMemo, useState } from 'react';
import { Alert, Pressable, Share, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { groupShopping, shoppingText, type ShoppingItem } from '../shopping';
import { fonts, radius, useTheme } from '../theme';
import { Body, Button, Display, Icon, IconButton, Label, tap } from '../ui';

type Props = {
  items: ShoppingItem[];
  onBack: () => void;
  onToggle: (id: string) => void;
  onRemove: (id: string) => void;
  onAdd: (text: string) => void;
  onClear: (onlyTicked: boolean) => void;
  onOpenRecipe: (id: string) => void;
};

export function ShoppingScreen({ items, onBack, onToggle, onRemove, onAdd, onClear, onOpenRecipe }: Props) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [input, setInput] = useState('');
  const groups = useMemo(() => groupShopping(items), [items]);
  const left = items.filter((i) => !i.checked).length;
  const ticked = items.length - left;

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

      {groups.map((g) => (
        <View key={g.recipeId ?? 'own'} style={{ marginTop: 28 }}>
          <Pressable
            disabled={!g.recipeId}
            onPress={() => g.recipeId && onOpenRecipe(g.recipeId)}
            style={[styles.groupHeader, { borderBottomColor: c.text }]}
          >
            <Display size={24} style={{ flex: 1 }} numberOfLines={1}>
              {g.title}
            </Display>
            {g.recipeId && <Icon name="arrow-forward" size={18} color={c.textMuted} />}
          </Pressable>
          {g.items.map((item) => (
            <View key={item.id} style={[styles.item, { borderBottomColor: c.border }]}>
              <Pressable
                onPress={() => {
                  tap();
                  onToggle(item.id);
                }}
                style={styles.itemMain}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: item.checked }}
              >
                <View
                  style={[
                    styles.check,
                    {
                      borderColor: item.checked ? c.inverse : c.textFaint,
                      backgroundColor: item.checked ? c.inverse : 'transparent',
                    },
                  ]}
                >
                  {item.checked && <Icon name="checkmark" size={16} color={c.onInverse} />}
                </View>
                <Body
                  style={{
                    flex: 1,
                    color: item.checked ? c.textFaint : c.text,
                    textDecorationLine: item.checked ? 'line-through' : 'none',
                  }}
                >
                  {item.text}
                </Body>
              </Pressable>
              <Pressable onPress={() => onRemove(item.id)} hitSlop={10} accessibilityLabel={`Remove ${item.text}`}>
                <Icon name="close" size={20} color={c.textFaint} />
              </Pressable>
            </View>
          ))}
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
  itemMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
