import { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Section, Swap } from '../ai';
import type { Recipe } from '../storage';
import { fonts, radius, useTheme } from '../theme';
import { Body, Button, Display, Icon, Label, SectionHeader, tap } from '../ui';

type Content = NonNullable<Recipe['recipe']>;

// An ingredient line or a part heading ("Sauce"), with where it was in the recipe (to keep its swaps).
type Row = { key: number; kind: 'item' | 'part'; text: string; from?: number };
type Step = { key: number; text: string };

let nextKey = 1;

function toRows(r: Content): Row[] {
  const rows: Row[] = [];
  r.ingredients.forEach((text, i) => {
    for (const s of r.sections ?? []) if (s.firstIngredient === i) rows.push({ key: nextKey++, kind: 'part', text: s.title });
    rows.push({ key: nextKey++, kind: 'item', text, from: i });
  });
  return rows;
}

// Rows back into ingredients + sections, with swaps moved to where their ingredient went.
export function fromRows(rows: Row[], swaps: Swap[] | undefined): { ingredients: string[]; sections: Section[]; swaps?: Swap[] } {
  const ingredients: string[] = [];
  const sections: Section[] = [];
  const moved = new Map<number, number>(); // old position -> new position
  let heading: string | null = null;
  for (const row of rows) {
    const text = row.text.trim();
    if (!text) continue;
    if (row.kind === 'part') {
      heading = text;
      continue;
    }
    if (heading !== null) {
      sections.push({ title: heading, firstIngredient: ingredients.length });
      heading = null;
    }
    if (row.from !== undefined) moved.set(row.from, ingredients.length);
    ingredients.push(text);
  }
  const keptSwaps = swaps
    ?.filter((s) => moved.has(s.ingredient))
    .map((s) => ({ ...s, ingredient: moved.get(s.ingredient)! }));
  // One heading over everything isn't a part.
  const realSections = sections.length === 1 && sections[0].firstIngredient === 0 ? [] : sections;
  return { ingredients, sections: realSections, swaps: keptSwaps };
}

export function EditRecipeScreen({
  recipe,
  onCancel,
  onSave,
}: {
  recipe: Recipe;
  onCancel: () => void;
  onSave: (content: Content) => void;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const r = recipe.recipe!;
  const [title, setTitle] = useState(r.title);
  const [servings, setServings] = useState(r.servings ?? '');
  const [time, setTime] = useState(r.totalTime ?? '');
  const [rows, setRows] = useState<Row[]>(() => toRows(r));
  const [steps, setSteps] = useState<Step[]>(() => r.steps.map((text) => ({ key: nextKey++, text })));
  const [notes, setNotes] = useState(r.notes ?? '');
  const [focus, setFocus] = useState<number | null>(null); // a row just added, to type into
  const changed = useRef(false);
  const mark = () => (changed.current = true);

  const leave = () => {
    if (!changed.current) return onCancel();
    Alert.alert('Discard your changes?', undefined, [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: onCancel },
    ]);
  };
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      leaveRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  function save() {
    const { ingredients, sections, swaps } = fromRows(rows, r.swaps);
    const cleanSteps = steps.map((s) => s.text.trim()).filter(Boolean);
    if (!title.trim()) return Alert.alert('Give the recipe a title.');
    if (!ingredients.length && !cleanSteps.length) return Alert.alert('Add at least one ingredient or step.');
    tap();
    onSave({
      ...r,
      title: title.trim(),
      servings: servings.trim() || null,
      totalTime: time.trim() || null,
      ingredients,
      sections,
      swaps: r.swaps === undefined ? undefined : swaps,
      steps: cleanSteps,
      notes: notes.trim() || null,
    });
  }

  // List editing, shared by ingredients and steps.
  function move<T>(list: T[], i: number, by: number): T[] {
    const j = i + by;
    if (j < 0 || j >= list.length) return list;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  }

  const input = [styles.input, { backgroundColor: c.surface, borderColor: c.border, color: c.text }];

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={[styles.top, { paddingTop: insets.top + 8, borderBottomColor: c.border }]}>
        <Pressable onPress={leave} hitSlop={10}>
          <Label muted style={{ fontSize: 16 }}>
            Cancel
          </Label>
        </Pressable>
        <Display size={24}>Edit recipe</Display>
        <Pressable onPress={save} hitSlop={10}>
          <Label style={{ fontSize: 16 }}>Save</Label>
        </Pressable>
      </View>

      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 48 }}
      >
        <Field label="Title">
          <TextInput
            style={[input, { fontFamily: fonts.bodySemi, fontSize: 18 }]}
            value={title}
            onChangeText={(t) => (mark(), setTitle(t))}
            placeholder="Recipe name"
            placeholderTextColor={c.textFaint}
          />
        </Field>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Field label="Serves">
              <TextInput
                style={input}
                value={servings}
                onChangeText={(t) => (mark(), setServings(t))}
                placeholder="e.g. 4"
                placeholderTextColor={c.textFaint}
              />
            </Field>
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Time">
              <TextInput
                style={input}
                value={time}
                onChangeText={(t) => (mark(), setTime(t))}
                placeholder="e.g. 30 min"
                placeholderTextColor={c.textFaint}
              />
            </Field>
          </View>
        </View>

        <SectionHeader title="Ingredients" right={`${rows.filter((x) => x.kind === 'item' && x.text.trim()).length}`} />
        <Body muted style={styles.hint}>
          Amount first, e.g. "200 g rice". Part headings group what's under them, like "Sauce".
        </Body>
        {rows.map((row, i) => (
          <View key={row.key} style={styles.row}>
            <TextInput
              style={[
                input,
                { flex: 1 },
                row.kind === 'part' && {
                  fontFamily: fonts.label,
                  textTransform: 'uppercase',
                  letterSpacing: 1,
                  backgroundColor: c.surfaceAlt,
                },
              ]}
              value={row.text}
              multiline
              autoFocus={focus === row.key}
              onChangeText={(text) => {
                mark();
                setRows((prev) => prev.map((x) => (x.key === row.key ? { ...x, text } : x)));
              }}
              placeholder={row.kind === 'part' ? 'Part heading, e.g. Sauce' : 'e.g. 2 tbsp olive oil'}
              placeholderTextColor={c.textFaint}
            />
            <RowButtons
              onUp={i > 0 ? () => (mark(), setRows((prev) => move(prev, i, -1))) : undefined}
              onDown={i < rows.length - 1 ? () => (mark(), setRows((prev) => move(prev, i, 1))) : undefined}
              onRemove={() => (mark(), setRows((prev) => prev.filter((x) => x.key !== row.key)))}
            />
          </View>
        ))}
        <View style={styles.addRow}>
          <Button
            title="Ingredient"
            icon="add"
            variant="outline"
            style={{ flex: 1 }}
            onPress={() => {
              mark();
              const key = nextKey++;
              setFocus(key);
              setRows((prev) => [...prev, { key, kind: 'item', text: '' }]);
            }}
          />
          <Button
            title="Part heading"
            icon="add"
            variant="outline"
            style={{ flex: 1 }}
            onPress={() => {
              mark();
              const key = nextKey++;
              setFocus(key);
              setRows((prev) => [...prev, { key, kind: 'part', text: '' }]);
            }}
          />
        </View>

        <SectionHeader title="Method" right={`${steps.filter((s) => s.text.trim()).length} steps`} />
        {steps.map((step, i) => (
          <View key={step.key} style={[styles.row, { alignItems: 'flex-start' }]}>
            <Display size={28} style={{ color: c.textFaint, width: 34, paddingTop: 10 }}>
              {String(i + 1)}
            </Display>
            <TextInput
              style={[input, { flex: 1, minHeight: 72, textAlignVertical: 'top' }]}
              value={step.text}
              multiline
              autoFocus={focus === step.key}
              onChangeText={(text) => {
                mark();
                setSteps((prev) => prev.map((x) => (x.key === step.key ? { ...x, text } : x)));
              }}
              placeholder="What to do, with amounts"
              placeholderTextColor={c.textFaint}
            />
            <RowButtons
              onUp={i > 0 ? () => (mark(), setSteps((prev) => move(prev, i, -1))) : undefined}
              onDown={i < steps.length - 1 ? () => (mark(), setSteps((prev) => move(prev, i, 1))) : undefined}
              onRemove={() => (mark(), setSteps((prev) => prev.filter((x) => x.key !== step.key)))}
            />
          </View>
        ))}
        <Button
          title="Step"
          icon="add"
          variant="outline"
          style={{ marginTop: 12 }}
          onPress={() => {
            mark();
            const key = nextKey++;
            setFocus(key);
            setSteps((prev) => [...prev, { key, text: '' }]);
          }}
        />

        <SectionHeader title="Notes" />
        <TextInput
          style={[input, { marginTop: 12, minHeight: 100, textAlignVertical: 'top' }]}
          value={notes}
          multiline
          onChangeText={(t) => (mark(), setNotes(t))}
          placeholder="Tips, swaps, what you'd change next time"
          placeholderTextColor={c.textFaint}
        />

        <Button title="Save recipe" icon="checkmark" onPress={save} style={{ marginTop: 28 }} />
      </KeyboardAwareScrollView>
    </View>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: 18 }}>
      <Label muted style={{ fontSize: 13, marginBottom: 6 }}>
        {label}
      </Label>
      {children}
    </View>
  );
}

function RowButtons({ onUp, onDown, onRemove }: { onUp?: () => void; onDown?: () => void; onRemove: () => void }) {
  const { c } = useTheme();
  const btn = (name: 'chevron-up' | 'chevron-down' | 'close', onPress: (() => void) | undefined, label: string) => (
    <Pressable
      onPress={() => {
        if (!onPress) return;
        tap();
        onPress();
      }}
      disabled={!onPress}
      hitSlop={4}
      style={[styles.small, { opacity: onPress ? 1 : 0.25 }]}
      accessibilityLabel={label}
    >
      <Icon name={name} size={18} color={name === 'close' ? c.danger : c.textMuted} />
    </Pressable>
  );
  return (
    <View style={styles.buttons}>
      {btn('chevron-up', onUp, 'Move up')}
      {btn('chevron-down', onDown, 'Move down')}
      {btn('close', onRemove, 'Remove')}
    </View>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  input: {
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 46,
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 22,
  },
  hint: { fontSize: 13, lineHeight: 18, marginTop: 10, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  buttons: { flexDirection: 'row' },
  small: { width: 30, height: 36, alignItems: 'center', justifyContent: 'center' },
  addRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
});
