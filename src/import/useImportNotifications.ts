// A notification while a recipe is being made, so you can see progress from outside the app, and one when it
// finishes while the app is in the background. Tapping either opens the recipe.
// It follows the recipes' status, so the import code doesn't need to know about it.
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { notifications, prepareNotifications } from '../notify';
import type { Recipe } from '../storage';

const idFor = (recipeId: string) => `import-${recipeId}`;

type Seen = { status: Recipe['status']; progress?: string };

// What to show for a recipe that just stopped being made, or null to show nothing.
export function finishedNotice(r: Recipe): { title: string; body: string } | null {
  const title = r.recipe?.title;
  switch (r.status) {
    case 'ready':
      return { title: 'Recipe ready', body: title ?? 'Your recipe is in your book.' };
    case 'error':
      return { title: "Couldn't make the recipe", body: r.error ?? 'Open it to try again.' };
    case 'needs-caption':
      return { title: 'Recipe needs a hand', body: "The post couldn't be read. Open it to add the caption." };
    case 'needs-key':
      return { title: 'Recipe needs an AI key', body: 'Add a key in Settings and it will be made.' };
    default:
      return null;
  }
}

function show(recipeId: string, channelId: 'imports' | 'recipes', title: string, body: string, ongoing: boolean) {
  const N = notifications();
  if (!N) return;
  prepareNotifications()
    .then((allowed) =>
      allowed
        ? N.scheduleNotificationAsync({
            identifier: idFor(recipeId),
            content: { title, body, sticky: ongoing, autoDismiss: !ongoing, data: { recipeId, ongoing } },
            trigger: { channelId },
          })
        : undefined,
    )
    .catch(() => {});
}

function dismiss(recipeId: string) {
  notifications()
    ?.dismissNotificationAsync(idFor(recipeId))
    .catch(() => {});
}

export function useImportNotifications(recipes: Recipe[], onOpen: (recipeId: string) => void): void {
  const seen = useRef(new Map<string, Seen>());

  // A progress notification left from when the app was closed while making a recipe: that recipe is no longer
  // being made, so it goes.
  useEffect(() => {
    const N = notifications();
    N?.getPresentedNotificationsAsync()
      .then((shown) =>
        shown
          .filter((n) => n.request.identifier.startsWith('import-') && n.request.content.data?.ongoing === true)
          .forEach((n) => N.dismissNotificationAsync(n.request.identifier)),
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    const now = new Map<string, Seen>();
    for (const r of recipes) {
      const before = seen.current.get(r.id);
      now.set(r.id, { status: r.status, progress: r.progress });
      if (r.status === 'processing') {
        if (before?.status !== 'processing' || before.progress !== r.progress) {
          show(r.id, 'imports', 'Making a recipe', r.progress ?? 'Working on it…', true);
        }
      } else if (before?.status === 'processing') {
        const notice = AppState.currentState === 'active' ? null : finishedNotice(r);
        if (notice) show(r.id, 'recipes', notice.title, notice.body, false);
        else dismiss(r.id);
      }
    }
    // Deleted while being made.
    for (const [id, s] of seen.current) if (!now.has(id) && s.status === 'processing') dismiss(id);
    seen.current = now;
  }, [recipes]);

  useEffect(() => {
    const N = notifications();
    if (!N) return;
    const sub = N.addNotificationResponseReceivedListener((response) => {
      const id = response.notification.request.content.data?.recipeId;
      if (typeof id === 'string') onOpen(id);
    });
    return () => sub.remove();
  }, [onOpen]);
}
