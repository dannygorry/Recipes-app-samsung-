// When a recipe that failed is tried again by itself: a few times, further apart each time, and never for
// failures that would fail the same way again (not a recipe, a key that isn't accepted, a used-up limit).
// After that it waits for the user to tap Try again.
import type { Recipe } from './storage';

export const MAX_ATTEMPTS = 4;
// The wait before the 2nd, 3rd and 4th tries.
const BACKOFF_MS = [60_000, 10 * 60_000, 60 * 60_000];

// What to save after a failed try.
export function afterFailure(
  attempts: number | undefined,
  retryable: boolean,
  now: number,
): { attempts: number; nextRetryAt: number | undefined } {
  const tried = (attempts ?? 0) + 1;
  return { attempts: tried, nextRetryAt: retryable && tried < MAX_ATTEMPTS ? now + BACKOFF_MS[tried - 1] : undefined };
}

// True if the app should try this recipe again by itself now.
export function dueForRetry(r: Recipe, now: number): boolean {
  if (r.status !== 'error' && r.status !== 'needs-caption') return false;
  if (r.attempts === undefined) return true; // failed before retry limits existed: one more try
  return r.nextRetryAt !== undefined && r.nextRetryAt <= now;
}
