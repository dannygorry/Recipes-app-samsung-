// Link -> video file -> transcript + still frames, all on the phone. The video is deleted afterwards.
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { AudioExtract } from '../modules/audio-extract';
import { TranscribeError } from './errors';
import { downloadPhotos, downloadVideo, findMedia, VideoError } from './video';

const MAX_SECONDS = 10 * 60;
// Where to take stills: the start (many videos open on the finished dish) and the end.
const FRAME_POSITIONS = [0.03, 0.2, 0.6, 0.78, 0.9, 0.98];
const FRAME_SIZE = 768;

// A still from a video, or one of a photo post's pictures.
export type VideoFrame = { file: File; timeMs?: number; mediaType: string };

export type VideoResult = {
  kind: 'video' | 'photos';
  transcript?: string; // '' when the video has no speech
  transcriptNote?: string; // why there's no transcript
  frames: VideoFrame[]; // cache files: the caller keeps one and deletes the rest
};

export function canListen(): boolean {
  return Platform.OS === 'android' && AudioExtract != null;
}

// Throws only if the video can't be downloaded; other failures are reported in the result.
export async function processVideo(
  url: string,
  onStep: (step: string) => void,
  findVideo?: () => Promise<{ url: string | null; note?: string }>,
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
  const wav = new File(Paths.cache, `audio-${Date.now()}.wav`);
  const result: VideoResult = { kind: 'video', frames: [] };
  try {
    onStep('Getting the audio…');
    try {
      const { frames } = await AudioExtract.extractFramesAsync(video.uri, Paths.cache.uri, FRAME_POSITIONS, FRAME_SIZE);
      result.frames = frames.map((f) => ({ file: new File(f.uri), timeMs: f.timeMs, mediaType: 'image/jpeg' }));
    } catch {
      // No stills: the recipe keeps the post's thumbnail.
    }

    let extracted;
    try {
      extracted = await AudioExtract.extractWavAsync(video.uri, wav.uri, MAX_SECONDS);
    } catch (e) {
      result.transcriptNote = /no audio track/i.test(String(e))
        ? 'This video has no sound.'
        : "Couldn't read the video's audio.";
      return result;
    }

    onStep('Listening to the video…');
    try {
      // Loaded here, not at the top, so the app still starts where the speech module is missing.
      const { transcribeWav } = require('./transcribe') as typeof import('./transcribe');
      result.transcript = await transcribeWav(extracted.uri, extracted.durationMs);
      if (!result.transcript) result.transcriptNote = 'No speech in this video.';
    } catch (e) {
      result.transcriptNote = listenErrorMessage(e);
    }
    return result;
  } finally {
    deleteQuietly(video, wav);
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

// Deletes videos, audio and stills left behind if the app was closed while processing.
// Only call this when nothing is being processed (e.g. at startup).
export function deleteLeftoverMedia(): void {
  try {
    for (const item of new Directory(Paths.cache).list()) {
      if (item instanceof File && /^(video-\d+\.mp4|audio-\d+\.wav|frame-\d+-\d+\.jpg)$/.test(item.name)) {
        item.delete();
      }
    }
  } catch {
    // Nothing to clean up, or the cache isn't readable; Android clears it eventually.
  }
}

// Keeps a still as the recipe's photo, in the app's permanent storage. Returns its URI.
export async function keepAsPhoto(frame: File, recipeId: string): Promise<string> {
  const dir = new Directory(Paths.document, 'photos');
  if (!dir.exists) dir.create();
  const dest = new File(dir, `${recipeId}-${Date.now()}.jpg`);
  await frame.copy(dest);
  deleteQuietly(frame);
  return dest.uri;
}

export function deletePhoto(uri: string | undefined): void {
  if (uri?.startsWith('file:')) deleteQuietly(new File(uri));
}

export function listenErrorMessage(e: unknown): string {
  if (e instanceof TranscribeError || e instanceof VideoError) return e.message;
  return "Couldn't download the video.";
}
