// Link -> video file -> transcript + still frames, all on the phone. The video is deleted afterwards.
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { AudioExtract } from '../modules/audio-extract';
import { TranscribeError } from './errors';
import type { GeminiVideo } from './ai';
import { downloadPhotos, downloadVideo, findMedia, VideoError } from './video';

const MAX_SECONDS = 10 * 60;
// Spread through the video, so on-screen text (ingredients, amounts) is likely to be caught when the
// video itself can't be sent to Gemini.
const FRAME_POSITIONS = [0.03, 0.1, 0.18, 0.26, 0.34, 0.42, 0.5, 0.58, 0.66, 0.74, 0.82, 0.9, 0.98];
const FRAME_SIZE = 768;

// A still from a video, or one of a photo post's pictures.
export type VideoFrame = { file: File; timeMs?: number; mediaType: string };

export type VideoResult = {
  kind: 'video' | 'photos';
  // When Gemini got the whole video: its copy, plus the local file and length for taking the photo still.
  // The caller deletes both once the recipe is made.
  gemini?: GeminiVideo;
  video?: { file: File; durationMs: number };
  transcript?: string; // '' when the video has no speech
  transcriptNote?: string; // why there's no transcript
  frames: VideoFrame[]; // cache files: the caller keeps one and deletes the rest
};

export function canListen(): boolean {
  return Platform.OS === 'android' && AudioExtract != null;
}

// Throws only if the video can't be downloaded; other failures are reported in the result.
// `geminiKey`: send the whole video to Gemini. `forClaude`: keep the video, so frames about a second apart can
// be taken from it for Claude (see watchVideo), which can't take video files.
export async function processVideo(
  url: string,
  onStep: (step: string) => void,
  findVideo?: () => Promise<{ url: string | null; note?: string }>,
  opts: { geminiKey?: string | null; forClaude?: boolean } = {},
): Promise<VideoResult> {
  if (!canListen() || !AudioExtract) {
    throw new TranscribeError('Listening to videos needs the installed app (not Expo Go) on Android.');
  }
  onStep('Downloading video…');
  const direct = findVideo ? await findVideo().catch(() => ({ url: null, note: undefined })) : undefined;
  const media = await findMedia(url, direct?.url, direct?.note);
  if (media.kind === 'photos') {
    // A slideshow: the recipe is usually written on the pictures, and the sound is just music.
    onStep(`Downloading ${media.urls.length} photos…`);
    const photos = await downloadPhotos(media);
    return {
      kind: 'photos',
      transcript: '',
      transcriptNote: 'This is a photo post, so the recipe was read from its photos.',
      frames: photos.map((p) => ({ file: p.file, mediaType: p.mediaType })),
    };
  }
  const video = await downloadVideo(media);
  const result: VideoResult = { kind: 'video', frames: [] };
  let keepVideo = false;
  try {
    let durationMs = 0;
    try {
      const out = await AudioExtract.extractFramesAsync(video.uri, Paths.cache.uri, FRAME_POSITIONS, FRAME_SIZE);
      durationMs = out.durationMs;
      result.frames = out.frames.map((f) => ({ file: new File(f.uri), timeMs: f.timeMs, mediaType: 'image/jpeg' }));
    } catch {
      // No stills: the recipe keeps the post's thumbnail.
    }
    const keep = () => {
      result.video = { file: video, durationMs };
      keepVideo = true;
    };

    // Best: Gemini watches and listens to the whole video, including any text on screen.
    if (opts.geminiKey) {
      try {
        // Loaded here so the rest of the app (and its tests) don't need the upload module.
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when needed, on purpose
        const { uploadVideo } = require('./geminiFiles') as typeof import('./geminiFiles');
        result.gemini = await uploadVideo(opts.geminiKey, video, onStep);
        keep();
        return result; // listened to on the phone later only if Claude is needed after all
      } catch {
        // Fall back to listening on the phone.
      }
    }
    if (opts.forClaude && durationMs) keep();
    Object.assign(result, await listenToVideo(video, onStep));
    return result;
  } finally {
    if (!keepVideo) deleteQuietly(video);
  }
}

// What's said in the video, using the phone's own speech recognition.
export async function listenToVideo(
  video: File,
  onStep: (step: string) => void,
): Promise<{ transcript?: string; transcriptNote?: string }> {
  if (!AudioExtract) return { transcriptNote: "Couldn't read the video's audio." };
  const wav = new File(Paths.cache, `audio-${Date.now()}.wav`);
  try {
    onStep('Getting the audio…');
    let extracted;
    try {
      extracted = await AudioExtract.extractWavAsync(video.uri, wav.uri, MAX_SECONDS);
    } catch (e) {
      return {
        transcriptNote: /no audio track/i.test(String(e)) ? 'This video has no sound.' : "Couldn't read the video's audio.",
      };
    }
    onStep('Listening to the video…');
    try {
      // Loaded here, not at the top, so the app still starts where the speech module is missing.
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when needed, on purpose
      const { transcribeWav } = require('./transcribe') as typeof import('./transcribe');
      const transcript = await transcribeWav(extracted.uri, extracted.durationMs);
      return transcript ? { transcript } : { transcript: '', transcriptNote: 'No speech in this video.' };
    } catch (e) {
      return { transcriptNote: listenErrorMessage(e) };
    }
  } finally {
    deleteQuietly(wav);
  }
}

// For Claude, which can't take video files: frames about one a second through the whole video (at most 60),
// so it can follow everything that's shown and read every bit of text on screen.
export const MAX_WATCH_FRAMES = 60;
export async function watchVideo(
  video: { file: File; durationMs: number },
  onStep: (step: string) => void,
): Promise<VideoFrame[]> {
  if (!AudioExtract || !video.durationMs) return [];
  const count = Math.min(Math.max(Math.round(video.durationMs / 1000), FRAME_POSITIONS.length), MAX_WATCH_FRAMES);
  const fractions = Array.from({ length: count }, (_, i) => (i + 0.5) / count);
  onStep(`Watching the video (${count} frames)…`);
  try {
    let out;
    try {
      out = await AudioExtract.extractExactFramesAsync(video.file.uri, Paths.cache.uri, fractions, FRAME_SIZE);
    } catch {
      // Older app builds only have the faster (nearest keyframe) version.
      out = await AudioExtract.extractFramesAsync(video.file.uri, Paths.cache.uri, fractions, FRAME_SIZE);
    }
    return out.frames.map((f) => ({ file: new File(f.uri), timeMs: f.timeMs, mediaType: 'image/jpeg' }));
  } catch {
    return [];
  }
}

// One still from the video at a moment in time, for the recipe's photo.
export async function stillAt(video: File, timeMs: number, durationMs: number): Promise<VideoFrame | null> {
  if (!AudioExtract || !durationMs) return null;
  const fraction = Math.min(Math.max(timeMs / durationMs, 0), 0.999);
  try {
    const { frames } = await AudioExtract.extractFramesAsync(video.uri, Paths.cache.uri, [fraction], FRAME_SIZE);
    return frames[0] ? { file: new File(frames[0].uri), timeMs: frames[0].timeMs, mediaType: 'image/jpeg' } : null;
  } catch {
    return null;
  }
}

export function deleteQuietly(...files: File[]): void {
  for (const f of files) {
    try {
      if (f.exists) f.delete();
    } catch {
      // Cache files; Android clears them eventually.
    }
  }
}

// Deletes videos, audio and stills left behind if the app was closed while processing, and backup files made
// for sharing (they hold every recipe).
// Only call this when nothing is being processed (e.g. at startup).
export function deleteLeftoverMedia(): void {
  try {
    for (const item of new Directory(Paths.cache).list()) {
      if (
        item instanceof File &&
        /^(video-\d+\.mp4|audio-\d+\.wav|frame-\d+-\d+\.jpg|Recipe Reels backup .+\.json)$/.test(item.name)
      ) {
        item.delete();
      }
    }
  } catch {
    // Nothing to clean up, or the cache isn't readable; Android clears it eventually.
  }
}

// Keeps a still as the recipe's photo, in the app's permanent storage. Returns its URI.
export async function keepAsPhoto(frame: File, recipeId: string, opts: { keepFrame?: boolean } = {}): Promise<string> {
  const dir = new Directory(Paths.document, 'photos');
  if (!dir.exists) dir.create();
  const dest = new File(dir, `${recipeId}-${Date.now()}.jpg`);
  await frame.copy(dest);
  if (!opts.keepFrame) deleteQuietly(frame);
  return dest.uri;
}

export function deletePhoto(uri: string | undefined): void {
  if (uri?.startsWith('file:')) deleteQuietly(new File(uri));
}

export function listenErrorMessage(e: unknown): string {
  if (e instanceof TranscribeError || e instanceof VideoError) return e.message;
  return "Couldn't download the video.";
}
