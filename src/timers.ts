// Cooking timers: finds the times in a step ("simmer for 20 minutes") and sets a phone alert for when one ends,
// so it goes off even with the screen locked or the app closed.

export type FoundTimer = { seconds: number; label: string };

const WORD_NUMS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, sixty: 60, ninety: 90,
};
const NUM = `(?:\\d+(?:[.,]\\d+)?\\s*½?|½|${Object.keys(WORD_NUMS).sort((a, b) => b.length - a.length).join('|')})`;
const HOUR = '(?:hours?|hrs?|h)';
const MIN = '(?:minutes?|mins?|m)';
const SEC = '(?:seconds?|secs?|s)';
const UNIT = `(?:${HOUR}|${MIN}|${SEC})`;

function num(s: string): number {
  s = s.trim().toLowerCase();
  if (WORD_NUMS[s] !== undefined) return WORD_NUMS[s];
  if (s === '½') return 0.5;
  const half = s.endsWith('½');
  return parseFloat(s.replace('½', '').replace(',', '.')) + (half ? 0.5 : 0);
}

function unitSeconds(u: string): number {
  if (new RegExp(`^${HOUR}$`, 'i').test(u)) return 3600;
  if (new RegExp(`^${MIN}$`, 'i').test(u)) return 60;
  return 1;
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.round(seconds % 60);
  if (h) return m ? `${h} h ${m} min` : `${h} h`;
  if (m) return s ? `${m} min ${s} s` : `${m} min`;
  return `${s} s`;
}

export function formatClock(seconds: number): string {
  const t = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0');
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}

// Every time in a step. Ranges ("25-30 minutes") use the shorter time, so you check before it's overdone;
// "1 hour 15 minutes" is one timer. Overnight or "a few minutes" have no number and are skipped.
export function findTimers(step: string): FoundTimer[] {
  const found: FoundTimer[] = [];
  const re = new RegExp(
    `(?<![\\w.])(${NUM})(?:\\s*(?:-|–|to)\\s*(${NUM}))?\\s*(${UNIT})(?:\\s*(?:and\\s*)?(${NUM})\\s*(${MIN}|${SEC}))?(?![\\w])`,
    'gi',
  );
  for (const m of step.replace(/\bhalf an hour\b/gi, '30 minutes').matchAll(re)) {
    let seconds: number;
    {
      // "for an h" isn't a time; single letters only count straight after a number ("20m", "1h").
      if (/^[hms]$/i.test(m[3]) && !/\d\s*$/.test(m[0].slice(0, m[0].length - m[3].length))) continue;
      if (/^(a|an|one)$/i.test(m[1].trim()) && /^[hms]$/i.test(m[3])) continue;
      seconds = num(m[1]) * unitSeconds(m[3]);
      if (m[4] && m[5]) seconds += num(m[4]) * unitSeconds(m[5]);
    }
    if (!(seconds >= 5 && seconds <= 24 * 3600)) continue;
    seconds = Math.round(seconds);
    if (found.some((f) => f.seconds === seconds)) continue;
    found.push({ seconds, label: formatDuration(seconds) });
  }
  return found;
}

// --- Phone alerts (expo-notifications is loaded only when a timer starts, so tests and the web don't need it) ---

let ready: Promise<boolean> | null = null;

function notifications(): typeof import('expo-notifications') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when needed, on purpose
    return require('expo-notifications');
  } catch {
    return null;
  }
}

// Asks once for permission to show alerts and sets up a loud "Cooking timers" channel.
function prepare(): Promise<boolean> {
  if (ready) return ready;
  ready = (async () => {
    const N = notifications();
    if (!N) return false;
    try {
      N.setNotificationHandler({
        // In the app, the cook screen shows and buzzes the finished timer itself.
        handleNotification: async () => ({
          shouldShowBanner: false,
          shouldShowList: true,
          shouldPlaySound: false,
          shouldSetBadge: false,
        }),
      });
      await N.setNotificationChannelAsync('timers', {
        name: 'Cooking timers',
        importance: N.AndroidImportance.MAX,
        vibrationPattern: [0, 600, 400, 600, 400, 600],
        sound: 'default',
        lockscreenVisibility: N.AndroidNotificationVisibility.PUBLIC,
        bypassDnd: false,
      });
      const current = await N.getPermissionsAsync();
      if (current.granted) return true;
      const asked = await N.requestPermissionsAsync();
      return asked.granted;
    } catch {
      return false;
    }
  })();
  return ready;
}

// Sets the alert for when a timer ends. Returns its id to cancel it, or null if alerts aren't allowed.
export async function scheduleTimerAlert(seconds: number, title: string, body: string): Promise<string | null> {
  if (!(await prepare())) return null;
  const N = notifications()!;
  try {
    return await N.scheduleNotificationAsync({
      content: { title, body, sound: 'default', priority: N.AndroidNotificationPriority.MAX },
      trigger: { type: N.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: Math.max(1, Math.round(seconds)), channelId: 'timers' },
    });
  } catch {
    return null;
  }
}

export function cancelTimerAlert(id: string | null | undefined): void {
  if (!id) return;
  notifications()
    ?.cancelScheduledNotificationAsync(id)
    .catch(() => {});
}
