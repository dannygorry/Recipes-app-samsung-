// The week meal plan: seven days, any number of recipes on each, and one button that puts the week's
// ingredients on the shopping list.
import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addToDay, dateOf, dayKey, recipesOn, removeFromDay, weekDays, type MealPlan } from '../mealPlan';
import type { Recipe } from '../storage';
import { fonts, radius, useTheme } from '../theme';
import { Body, Button, Display, Icon, IconButton, Label, tap, Thumb } from '../ui';

type Props = {
  recipes: Recipe[];
  plan: MealPlan;
  onChange: (plan: MealPlan) => void;
  onOpenRecipe: (id: string) => void;
  onAddToShopping: (recipeIds: string[]) => Promise<{ added: number; recipes: number }>;
  onOpenShopping: () => void;
  onBack: () => void;
};

const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
const SHORT = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

export function PlanScreen({ recipes, plan, onChange, onOpenRecipe, onAddToShopping, onOpenShopping, onBack }: Props) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [week, setWeek] = useState(0); // 0 is this week
  const [picking, setPicking] = useState<string | null>(null); // the day a recipe is being added to
  const [adding, setAdding] = useState(false);
  const [result, setResult] = useState<{ text: string; isError: boolean } | null>(null);

  const today = dayKey(new Date());
  const days = useMemo(() => weekDays(new Date(), week), [week]);
  const byId = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes]);
  // Deleted recipes are taken off the plan, but one being made again may briefly have no recipe yet.
  const planned = recipesOn(plan, days).filter((id) => byId.get(id)?.recipe);
  const weekName =
    week === 0 ? 'This week' : week === 1 ? 'Next week' : week === -1 ? 'Last week' : `${SHORT.format(dateOf(days[0]))} on`;

  function changeWeek(by: number) {
    setWeek((w) => w + by);
    setResult(null);
  }

  async function addWeekToShopping() {
    tap();
    setAdding(true);
    setResult(null);
    try {
      const { added, recipes: n } = await onAddToShopping(planned);
      setResult({
        text: added
          ? `Added ${added} item${added === 1 ? '' : 's'} from ${n} recipe${n === 1 ? '' : 's'}.`
          : "Everything for this week is already on the list.",
        isError: false,
      });
    } catch {
      setResult({ text: "Couldn't add to the shopping list. Try again.", isError: true });
    } finally {
      setAdding(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 40, paddingHorizontal: 20 }}
      >
        <View style={styles.topRow}>
          <IconButton name="chevron-back" label="Back" onPress={onBack} />
        </View>
        <Display size={64} style={{ marginTop: 16 }}>
          Meal plan
        </Display>

        <View style={styles.weekRow}>
          <IconButton name="chevron-back-outline" label="Week before" onPress={() => changeWeek(-1)} />
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Label style={{ fontSize: 16 }}>{weekName}</Label>
            <Body muted style={{ fontSize: 13 }}>
              {SHORT.format(dateOf(days[0]))} – {SHORT.format(dateOf(days[6]))}
            </Body>
          </View>
          <IconButton name="chevron-forward-outline" label="Week after" onPress={() => changeWeek(1)} />
        </View>

        {days.map((day) => {
          const ids = (plan[day] ?? []).filter((id) => byId.has(id));
          const isToday = day === today;
          const name = DAY.format(dateOf(day));
          return (
            <View key={day} style={{ marginTop: 20 }}>
              <View style={[styles.dayHeader, { borderBottomColor: isToday ? c.text : c.border }]}>
                <Display size={24} style={{ flex: 1 }} numberOfLines={1}>
                  {name}
                  <Display size={18} style={{ color: c.textFaint }}>
                    {'  '}
                    {SHORT.format(dateOf(day))}
                  </Display>
                </Display>
                {isToday && (
                  <View style={[styles.todayPill, { backgroundColor: c.inverse }]}>
                    <Label style={{ color: c.onInverse, fontSize: 12 }}>Today</Label>
                  </View>
                )}
                <Pressable
                  onPress={() => {
                    tap();
                    setPicking(day);
                  }}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={`Add a recipe to ${name}`}
                  style={styles.addDay}
                >
                  <Icon name="add" size={20} />
                  <Label>Add</Label>
                </Pressable>
              </View>
              {ids.map((id) => {
                const r = byId.get(id)!;
                const title = r.recipe?.title ?? 'Recipe being made';
                return (
                  <View key={id} style={[styles.meal, { borderBottomColor: c.border }]}>
                    <Pressable
                      onPress={() => onOpenRecipe(id)}
                      style={styles.mealMain}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${title}`}
                    >
                      <Thumb uri={r.photoUri ?? r.thumbnailUrl} style={styles.mealThumb} iconSize={20} />
                      <Body numberOfLines={2} style={{ flex: 1 }}>
                        {title}
                      </Body>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        tap();
                        onChange(removeFromDay(plan, day, id));
                      }}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel={`Take ${title} off ${name}`}
                    >
                      <Icon name="close" size={20} color={c.textFaint} />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          );
        })}

        <Button
          title={adding ? 'Adding…' : 'Add the week to the shopping list'}
          icon="cart-outline"
          onPress={addWeekToShopping}
          disabled={adding || planned.length === 0}
          style={{ marginTop: 32 }}
        />
        {planned.length === 0 && (
          <Body muted style={styles.note}>
            Tap Add on a day to plan a recipe.
          </Body>
        )}
        {result && (
          <View style={styles.resultRow}>
            <Body style={{ flex: 1, color: result.isError ? c.danger : c.text }} accessibilityLiveRegion="polite">
              {result.text}
            </Body>
            {!result.isError && (
              <Pressable onPress={onOpenShopping} hitSlop={8} accessibilityRole="button">
                <Label>Open list</Label>
              </Pressable>
            )}
          </View>
        )}
      </ScrollView>

      <RecipePicker
        visible={picking !== null}
        title={picking ? `Add to ${DAY.format(dateOf(picking))}` : ''}
        recipes={recipes}
        already={picking ? (plan[picking] ?? []) : []}
        onPick={(id) => {
          if (picking) onChange(addToDay(plan, picking, id));
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
    </View>
  );
}

// Every finished recipe, favourites first, with a search box.
function RecipePicker({
  visible,
  title,
  recipes,
  already,
  onPick,
  onClose,
}: {
  visible: boolean;
  title: string;
  recipes: Recipe[];
  already: string[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const close = () => {
    setQuery('');
    onClose();
  };
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return recipes
      .filter((r) => r.recipe && (!q || r.recipe.title.toLowerCase().includes(q)))
      .sort((a, b) => Number(!!b.favourite) - Number(!!a.favourite));
  }, [recipes, query]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 12, paddingHorizontal: 20 }}>
        <View style={styles.pickerTop}>
          <Display size={32} style={{ flex: 1 }} numberOfLines={1}>
            {title}
          </Display>
          <IconButton name="close" label="Close" onPress={close} />
        </View>
        <View style={[styles.search, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Icon name="search" size={20} color={c.textMuted} />
          <TextInput
            style={[styles.searchInput, { color: c.text }]}
            placeholder="Find a recipe"
            placeholderTextColor={c.textFaint}
            value={query}
            onChangeText={setQuery}
          />
        </View>
        <FlatList
          data={shown}
          keyExtractor={(r) => r.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          ListEmptyComponent={
            <Body muted style={styles.note}>
              {query.trim() ? 'No recipe matches that.' : 'No finished recipes yet.'}
            </Body>
          }
          renderItem={({ item: r }) => {
            const on = already.includes(r.id);
            return (
              <Pressable
                disabled={on}
                onPress={() => {
                  tap();
                  setQuery('');
                  onPick(r.id);
                }}
                style={[styles.meal, styles.mealMain, { borderBottomColor: c.border, opacity: on ? 0.4 : 1 }]}
                accessibilityRole="button"
                accessibilityState={{ disabled: on }}
                accessibilityLabel={on ? `${r.recipe!.title}, already planned` : r.recipe!.title}
              >
                <Thumb uri={r.photoUri ?? r.thumbnailUrl} style={styles.mealThumb} iconSize={20} />
                <Body numberOfLines={2} style={{ flex: 1 }}>
                  {r.recipe!.title}
                </Body>
                {r.favourite && <Icon name="heart" size={16} color={c.textMuted} />}
                {on && <Icon name="checkmark" size={18} color={c.textMuted} />}
              </Pressable>
            );
          }}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', justifyContent: 'space-between' },
  weekRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16 },
  dayHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 8, borderBottomWidth: 2 },
  todayPill: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  addDay: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  meal: { flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  mealMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  mealThumb: { width: 48, height: 48, borderRadius: 12 },
  note: { textAlign: 'center', marginTop: 16 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16 },
  pickerTop: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    height: 52,
    marginBottom: 8,
  },
  searchInput: { flex: 1, fontFamily: fonts.body, fontSize: 16, height: '100%' },
});
