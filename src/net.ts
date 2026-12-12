// fetch with a time limit. React Native's fetch has none, so a stalled connection would otherwise wait forever
// and leave a recipe "making" until the app restarts.

export class TimeoutError extends Error {}

export async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const t = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (e) {
    if (timedOut) throw new TimeoutError(`No answer after ${Math.round(timeoutMs / 1000)} seconds.`);
    throw e;
  } finally {
    clearTimeout(t);
  }
}

// Time limits, by what's being asked.
export const PAGE_TIMEOUT_MS = 20_000; // a web page or a small API answer
export const MEDIA_TIMEOUT_MS = 3 * 60_000; // a whole video
export const AI_TIMEOUT_MS = 4 * 60_000; // an AI writing a recipe, possibly after watching a video
