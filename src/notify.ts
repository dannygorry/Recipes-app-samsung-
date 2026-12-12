// Phone notifications, shared by cooking timers and recipe imports. expo-notifications is loaded only when first
// needed, so tests and the web don't need it.
export function notifications(): typeof import('expo-notifications') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when needed, on purpose
    return require('expo-notifications');
  } catch {
    return null;
  }
}

let ready: Promise<boolean> | null = null;

// Asks once for permission to show notifications and sets up the channels:
// - "Cooking timers": loud, for a timer going off.
// - "Recipes being made": silent, shows progress while the app makes a recipe.
// - "Recipes ready": a normal notification when a recipe finishes while the app is in the background.
export function prepareNotifications(): Promise<boolean> {
  if (ready) return ready;
  ready = (async () => {
    const N = notifications();
    if (!N) return false;
    try {
      N.setNotificationHandler({
        // In the app, its own screens show finished timers and recipes, so no banner on top.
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
      await N.setNotificationChannelAsync('imports', {
        name: 'Recipes being made',
        importance: N.AndroidImportance.LOW,
        sound: null,
        enableVibrate: false,
      });
      await N.setNotificationChannelAsync('recipes', {
        name: 'Recipes ready',
        importance: N.AndroidImportance.DEFAULT,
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
