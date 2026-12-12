// Your own take on a recipe: a star rating and a note each time you cook it.
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, TextInput, View } from 'react-native';
import type { CookedNote } from '../../storage';
import { fonts, radius, useTheme } from '../../theme';
import { Body, Button, Icon, Label, SectionHeader, tap } from '../../ui';

type Props = {
  rating?: number;
  cooked: CookedNote[];
  onRate: (rating: number | undefined) => void;
  onAddCooked: (note: CookedNote) => void;
  onRemoveCooked: (at: number) => void;
};

function formatDate(t: number): string {
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function YourNotes({ rating, cooked, onRate, onAddCooked, onRemoveCooked }: Props) {
  const { c } = useTheme();
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState('');

  function save() {
    tap();
    const note = text.trim();
    onAddCooked({ at: Date.now(), ...(note ? { note } : {}) });
    setText('');
    setWriting(false);
  }

  function remove(n: CookedNote) {
    Alert.alert('Remove this note?', n.note ?? `Cooked on ${formatDate(n.at)}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => onRemoveCooked(n.at) },
    ]);
  }

  return (
    <View>
      <SectionHeader title="Your notes" right={cooked.length ? `Cooked ${cooked.length}×` : undefined} />
      <View style={styles.stars} accessibilityRole="adjustable" accessibilityLabel={`Rating: ${rating ?? 0} of 5 stars`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable
            key={n}
            hitSlop={6}
            onPress={() => {
              tap();
              onRate(rating === n ? undefined : n); // tapping the current rating clears it
            }}
            accessibilityRole="button"
            accessibilityLabel={`${n} star${n === 1 ? '' : 's'}`}
            accessibilityState={{ selected: (rating ?? 0) >= n }}
          >
            <Icon name={(rating ?? 0) >= n ? 'star' : 'star-outline'} size={30} color={(rating ?? 0) >= n ? c.text : c.textFaint} />
          </Pressable>
        ))}
      </View>

      {writing ? (
        <>
          <TextInput
            style={[styles.input, { backgroundColor: c.surface, borderColor: c.border, color: c.text }]}
            multiline
            autoFocus
            value={text}
            onChangeText={setText}
            placeholder="Less chilli next time, rested 10 min longer"
            placeholderTextColor={c.textFaint}
            textAlignVertical="top"
          />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            <Button title="Cancel" variant="outline" onPress={() => setWriting(false)} style={{ flex: 1 }} />
            <Button title="Save" icon="checkmark" onPress={save} style={{ flex: 1 }} />
          </View>
        </>
      ) : (
        <Button title="I cooked this" icon="restaurant-outline" variant="outline" onPress={() => setWriting(true)} style={{ marginTop: 14 }} />
      )}

      {cooked.map((n) => (
        <Pressable
          key={n.at}
          onLongPress={() => remove(n)}
          style={[styles.note, { borderBottomColor: c.border }]}
          accessibilityHint="Long press to remove"
        >
          <Label muted style={{ fontSize: 13 }}>
            {formatDate(n.at)}
          </Label>
          {n.note ? <Body style={{ marginTop: 2 }}>{n.note}</Body> : <Body muted>Cooked it.</Body>}
        </Pressable>
      ))}
      {cooked.length > 0 && (
        <Body muted style={{ fontSize: 13, marginTop: 8 }}>
          Long press a note to remove it.
        </Body>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stars: { flexDirection: 'row', gap: 8, marginTop: 12 },
  input: {
    marginTop: 14,
    minHeight: 90,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
  note: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
});
