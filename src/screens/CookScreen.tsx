import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  BackHandler,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Vibration,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scaleRecipe } from '../scale';
import type { Recipe } from '../storage';
import { cancelTimerAlert, findTimers, formatClock, scheduleTimerAlert } from '../timers';
import { fonts, radius, useTheme } from '../theme';
import { Body, Button, Display, Icon, IconButton, Label, tap } from '../ui';

type Timer = {
  id: string;
  step: number; // 1-based step it came from
  seconds: number;
  label: string;
  endAt: number | null; // when it ends, while running
  left: number; // seconds left, while paused
  alertId: string | null;
  done: boolean;
};

const ALARM = [0, 700, 500, 700, 500, 700, 1500];

// One step at a time, big enough to read from across the kitchen. The screen stays on, and times in a step
// become timers that go off even if the phone locks.
export function CookScreen({ recipe, scale, onClose }: { recipe: Recipe; scale: number; onClose: () => void }) {
  useKeepAwake();
  const { c, dark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const r = useMemo(() => scaleRecipe(recipe.recipe!, scale), [recipe.recipe, scale]);
  const pages = r.steps.length + 1; // "Get ready" + every step
  const [page, setPage] = useState(0);
  const [have, setHave] = useState<Set<number>>(new Set());
  const [timers, setTimers] = useState<Timer[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const list = useRef<FlatList<number>>(null);
  const timersRef = useRef(timers); // for the clock, leaving and closing
  useEffect(() => {
    timersRef.current = timers;
  }, [timers]);

  // Tick while a timer runs. Finished timers buzz until you tap them.
  const running = timers.some((t) => t.endAt !== null && !t.done);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      const finished = new Set(
        timersRef.current.filter((x) => x.endAt !== null && !x.done && x.endAt <= t).map((x) => x.id),
      );
      if (!finished.size) return;
      setTimers((prev) => prev.map((x) => (finished.has(x.id) ? { ...x, done: true, endAt: null, left: 0 } : x)));
      Vibration.vibrate(ALARM, true);
    }, 250);
    return () => clearInterval(id);
  }, [running]);
  const ringing = timers.some((t) => t.done);
  useEffect(() => {
    if (!ringing) Vibration.cancel();
  }, [ringing]);
  useEffect(
    () => () => {
      Vibration.cancel();
      timersRef.current.forEach((t) => cancelTimerAlert(t.alertId));
    },
    [],
  );

  const goTo = useCallback(
    (i: number) => {
      const next = Math.max(0, Math.min(pages - 1, i));
      list.current?.scrollToIndex({ index: next, animated: true });
      setPage(next);
    },
    [pages],
  );

  const requestClose = useCallback(() => {
    const active = timersRef.current.filter((t) => !t.done);
    if (!active.length) {
      onClose();
      return;
    }
    Alert.alert(
      active.length === 1 ? 'A timer is still running' : `${active.length} timers are still running`,
      'Leaving cook mode stops them.',
      [
        { text: 'Keep cooking', style: 'cancel' },
        { text: 'Stop and leave', style: 'destructive', onPress: onClose },
      ],
    );
  }, [onClose]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      requestClose();
      return true;
    });
    return () => sub.remove();
  }, [requestClose]);

  async function startTimer(step: number, seconds: number, label: string) {
    tap();
    const id = `${step}-${seconds}-${Date.now()}`;
    const timer: Timer = { id, step, seconds, label, endAt: Date.now() + seconds * 1000, left: seconds, alertId: null, done: false };
    setTimers((prev) => [...prev, timer]);
    setNow(Date.now());
    const alertId = await scheduleTimerAlert(seconds, `${label} timer done`, `Step ${step} of ${r.title}`);
    setTimers((prev) => {
      if (prev.some((t) => t.id === id)) return prev.map((t) => (t.id === id ? { ...t, alertId } : t));
      cancelTimerAlert(alertId); // cancelled while the alert was being set
      return prev;
    });
  }

  // `at`: when the button was tapped.
  async function togglePause(t: Timer, at: number) {
    tap();
    if (t.endAt !== null) {
      cancelTimerAlert(t.alertId);
      const left = Math.max(1, (t.endAt - at) / 1000);
      setTimers((prev) => prev.map((x) => (x.id === t.id ? { ...x, endAt: null, left, alertId: null } : x)));
    } else {
      const endAt = at + t.left * 1000;
      setTimers((prev) => prev.map((x) => (x.id === t.id ? { ...x, endAt } : x)));
      setNow(at);
      const alertId = await scheduleTimerAlert(t.left, `${t.label} timer done`, `Step ${t.step} of ${r.title}`);
      setTimers((prev) => prev.map((x) => (x.id === t.id && x.endAt === endAt ? { ...x, alertId } : x)));
    }
  }

  function removeTimer(t: Timer) {
    tap();
    cancelTimerAlert(t.alertId);
    setTimers((prev) => prev.filter((x) => x.id !== t.id));
  }

  const toggleHave = (i: number) => {
    tap();
    setHave((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  };

  const last = page === pages - 1;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <View style={styles.top}>
        <IconButton name="close" label="Leave cook mode" onPress={requestClose} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Label muted style={{ fontSize: 14 }}>
            {page === 0 ? 'Get ready' : `Step ${page} of ${r.steps.length}`}
          </Label>
          <Body numberOfLines={1} style={{ fontSize: 13, color: c.textFaint, marginTop: 1 }}>
            {r.title}
          </Body>
        </View>
        <View style={{ width: 44 }} />
      </View>
      <View style={styles.progress}>
        {Array.from({ length: pages }, (_, i) => (
          <View key={i} style={[styles.segment, { backgroundColor: i <= page ? c.text : c.border }]} />
        ))}
      </View>

      <FlatList
        ref={list}
        data={Array.from({ length: pages }, (_, i) => i)}
        keyExtractor={(i) => String(i)}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
        renderItem={({ item: i }) =>
          i === 0 ? (
            <ScrollView style={{ width }} contentContainerStyle={styles.page}>
              <Display size={56}>Get ready</Display>
              <Body muted style={{ marginTop: 6 }}>
                {[r.servings && `Serves ${r.servings}`, r.totalTime].filter(Boolean).join('  ·  ') ||
                  'Get everything out before you start.'}
              </Body>
              <Body muted style={{ fontSize: 14, marginTop: 4 }}>
                Tick things off as you get them out.
              </Body>
              <View style={{ marginTop: 12 }}>
                {r.ingredients.map((line, k) => {
                  const done = have.has(k);
                  const part = r.sections?.find((s) => s.firstIngredient === k);
                  return (
                    <Fragment key={k}>
                      {part && (
                        <Label style={[styles.partTitle, { color: c.textMuted }]} accessibilityRole="header">
                          {part.title}
                        </Label>
                      )}
                      <Pressable
                        onPress={() => toggleHave(k)}
                        style={[styles.ingredient, { borderBottomColor: c.border }]}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: done }}
                      >
                        <View
                          style={[
                            styles.check,
                            { borderColor: done ? c.inverse : c.textFaint, backgroundColor: done ? c.inverse : 'transparent' },
                          ]}
                        >
                          {done && <Icon name="checkmark" size={18} color={c.onInverse} />}
                        </View>
                        <Body
                          style={{
                            flex: 1,
                            fontSize: 19,
                            lineHeight: 26,
                            color: done ? c.textFaint : c.text,
                            textDecorationLine: done ? 'line-through' : 'none',
                          }}
                        >
                          {line}
                        </Body>
                      </Pressable>
                    </Fragment>
                  );
                })}
              </View>
            </ScrollView>
          ) : (
            <StepPage
              width={width}
              number={i}
              text={r.steps[i - 1]}
              timers={timers}
              onStart={(seconds, label) => startTimer(i, seconds, label)}
            />
          )
        }
      />

      {timers.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tray}
          style={{ flexGrow: 0, borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth }}
        >
          {timers.map((t) => {
            const left = t.done ? 0 : t.endAt !== null ? (t.endAt - now) / 1000 : t.left;
            return (
              <View
                key={t.id}
                style={[
                  styles.timer,
                  t.done ? { backgroundColor: c.danger, borderColor: c.danger } : { backgroundColor: c.surface, borderColor: c.border },
                ]}
              >
                <Pressable
                  onPress={() => {
                    if (t.done) removeTimer(t);
                    else togglePause(t, Date.now());
                  }}
                  style={styles.timerMain}
                  accessibilityLabel={t.done ? 'Stop alarm' : t.endAt !== null ? 'Pause timer' : 'Resume timer'}
                >
                  <Icon
                    name={t.done ? 'alarm' : t.endAt !== null ? 'pause' : 'play'}
                    size={20}
                    color={t.done ? '#fff' : c.text}
                  />
                  <View>
                    <Display size={26} style={{ fontFamily: fonts.displayUpright, lineHeight: 30, color: t.done ? '#fff' : c.text }}>
                      {t.done ? 'Done' : formatClock(left)}
                    </Display>
                    <Label style={{ fontSize: 11, lineHeight: 14, color: t.done ? '#fff' : c.textMuted }}>
                      {t.done ? `Step ${t.step} · tap to stop` : `Step ${t.step} · ${t.label}`}
                    </Label>
                  </View>
                </Pressable>
                {!t.done && (
                  <Pressable onPress={() => removeTimer(t)} hitSlop={10} accessibilityLabel="Cancel timer">
                    <Icon name="close" size={18} color={c.textMuted} />
                  </Pressable>
                )}
              </View>
            );
          })}
        </ScrollView>
      )}

      <View style={[styles.nav, { paddingBottom: insets.bottom + 12 }]}>
        <Button
          title="Back"
          icon="chevron-back"
          variant="outline"
          onPress={() => goTo(page - 1)}
          disabled={page === 0}
          style={{ flex: 1 }}
        />
        <Button
          title={last ? 'Finish' : page === 0 ? 'Start' : 'Next'}
          icon={last ? 'checkmark' : 'chevron-forward'}
          onPress={() => (last ? requestClose() : goTo(page + 1))}
          style={{ flex: 1.6 }}
        />
      </View>
    </View>
  );
}

function StepPage({
  width,
  number,
  text,
  timers,
  onStart,
}: {
  width: number;
  number: number;
  text: string;
  timers: Timer[];
  onStart: (seconds: number, label: string) => void;
}) {
  const { c } = useTheme();
  const found = useMemo(() => findTimers(text), [text]);
  return (
    <ScrollView style={{ width }} contentContainerStyle={styles.page}>
      <Display size={96} style={{ color: c.textFaint, fontFamily: fonts.displayUpright }}>
        {String(number).padStart(2, '0')}
      </Display>
      <Body style={{ fontSize: 26, lineHeight: 37, fontFamily: fonts.bodyMedium, marginTop: 4 }}>{text}</Body>
      {found.map((f) => {
        const on = timers.some((t) => t.step === number && t.seconds === f.seconds && !t.done);
        return (
          <Button
            key={f.seconds}
            title={on ? `${f.label} timer running` : `Start ${f.label} timer`}
            icon="timer-outline"
            variant="outline"
            disabled={on}
            onPress={() => onStart(f.seconds, f.label)}
            style={{ marginTop: 20 }}
          />
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, gap: 8 },
  progress: { flexDirection: 'row', gap: 4, paddingHorizontal: 20, marginTop: 14 },
  segment: { flex: 1, height: 4, borderRadius: 2 },
  page: { paddingHorizontal: 24, paddingTop: 20, paddingBottom: 32 },
  partTitle: { fontSize: 14, letterSpacing: 1.2, textTransform: 'uppercase', marginTop: 22, marginBottom: 2 },
  ingredient: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  check: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  tray: { gap: 10, paddingHorizontal: 16, paddingVertical: 12 },
  timer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: radius.input,
    borderWidth: 1.5,
    paddingLeft: 14,
    paddingRight: 12,
    paddingVertical: 10,
  },
  timerMain: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  nav: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingTop: 12 },
});
