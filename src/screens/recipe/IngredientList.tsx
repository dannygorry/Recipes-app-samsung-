// The recipe's ingredients, grouped by part, with a tick for what you have and the AI's swaps for each line.
import { Fragment, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { scaleIngredient } from '../../scale';
import type { Recipe } from '../../storage';
import { fonts, radius, useTheme } from '../../theme';
import { Body, Icon, Label, tap } from '../../ui';

type Props = {
  recipe: NonNullable<Recipe['recipe']>;
  scale: number;
  checked: Set<number>;
  onToggle: (i: number) => void;
  chosen: Record<number, string>; // ingredient index -> swap in use
  onChoose: (i: number, swap: string | null) => void; // null: back to the original
};

export function IngredientList({ recipe: r, scale, checked, onToggle, chosen, onChoose }: Props) {
  const { c } = useTheme();
  const [openSwap, setOpenSwap] = useState<number | null>(null);
  return (
    <>
    {r.ingredients.map((original, i) => {
      const done = checked.has(i);
      const swap = r.swaps?.find((x) => x.ingredient === i);
      const item = scaleIngredient(chosen[i] ?? original, scale);
      const open = openSwap === i;
      const part = r.sections?.find((s) => s.firstIngredient === i);
      return (
        <Fragment key={i}>
          {part && (
            <Label style={[styles.partTitle, { color: c.textMuted }]} accessibilityRole="header">
              {part.title}
            </Label>
          )}
          <View style={[styles.ingredientBlock, { borderBottomColor: c.border }]}>
            <View style={styles.ingredientRow}>
              <Pressable
                onPress={() => onToggle(i)}
                style={styles.ingredient}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: done }}
              >
                <View
                  style={[
                    styles.check,
                    {
                      borderColor: done ? c.inverse : c.textFaint,
                      backgroundColor: done ? c.inverse : 'transparent',
                    },
                  ]}
                >
                  {done && <Icon name="checkmark" size={16} color={c.onInverse} />}
                </View>
                <View style={{ flex: 1 }}>
                  <Body
                    style={{
                      color: done ? c.textFaint : c.text,
                      textDecorationLine: done ? 'line-through' : 'none',
                    }}
                  >
                    {item}
                  </Body>
                  {chosen[i] && (
                    <Body muted style={{ fontSize: 13, marginTop: 2 }}>
                      Instead of {original}
                    </Body>
                  )}
                </View>
              </Pressable>
              {swap && (
                <Pressable
                  onPress={() => {
                    tap();
                    setOpenSwap(open ? null : i);
                  }}
                  hitSlop={8}
                  style={[
                    styles.swapButton,
                    open || chosen[i]
                      ? { backgroundColor: c.inverse, borderColor: c.inverse }
                      : { borderColor: c.border },
                  ]}
                  accessibilityLabel={`Swaps for ${original}`}
                >
                  <Icon name="swap-horizontal" size={18} color={open || chosen[i] ? c.onInverse : c.text} />
                </Pressable>
              )}
            </View>
            {open && swap && (
              <View style={[styles.swapList, { backgroundColor: c.surface, borderColor: c.border }]}>
                {[{ name: original, note: 'As in the video' }, ...swap.alternatives].map((alt, k) => {
                  const selected = k === 0 ? !chosen[i] : chosen[i] === alt.name;
                  return (
                    <Pressable
                      key={k}
                      onPress={() => {
                        tap();
                        onChoose(i, k === 0 ? null : alt.name);
                        setOpenSwap(null);
                      }}
                      style={[styles.swapOption, k > 0 && { borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth }]}
                    >
                      <Icon
                        name={selected ? 'radio-button-on' : 'radio-button-off'}
                        size={20}
                        color={selected ? c.text : c.textFaint}
                      />
                      <View style={{ flex: 1 }}>
                        <Body style={{ fontFamily: fonts.bodyMedium }}>{alt.name}</Body>
                        <Body muted style={{ fontSize: 13, lineHeight: 18, marginTop: 2 }}>
                          {alt.note}
                        </Body>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        </Fragment>
      );
    })}
    </>
  );
}

const styles = StyleSheet.create({
  partTitle: { fontSize: 13, letterSpacing: 1.2, textTransform: 'uppercase', marginTop: 22, marginBottom: 2 },
  ingredientBlock: { borderBottomWidth: StyleSheet.hairlineWidth },
  ingredientRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  ingredient: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  swapButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swapList: { borderRadius: radius.input, borderWidth: StyleSheet.hairlineWidth, marginBottom: 14 },
  swapOption: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14 },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
