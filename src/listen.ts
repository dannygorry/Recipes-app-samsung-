// Link -> video file -> 16 kHz WAV -> transcript, all on the phone.
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { AudioExtract } from '../modules/audio-extract';
import { TranscribeError } from './errors';
import { downloadVideo, VideoError } from './video';

const MAX_SECONDS = 10 * 60;

export function canListen(): boolean {
  return Platform.OS === 'android' && AudioExtract != null;
}

export async function transcribeVideo(url: string, onStep: (step: string) => void): Promise<string> {
  if (!canListen() || !AudioExtract) {
    throw new TranscribeError('Listening to videos needs the installed app (not Expo Go) on Android.');
  }
  onStep('Downloading video…');
  const video = await downloadVideo(url);
  const wav = new File(Paths.cache, `audio-${Date.now()}.wav`);
  try {
    onStep('Getting the audio…');
    let extracted;
    try {
      extracted = await AudioExtract.extractWavAsync(video.uri, wav.uri, MAX_SECONDS);
    } catch (e) {
      throw new TranscribeError(
        /no audio track/i.test(String(e)) ? 'This video has no sound.' : "Couldn't read the video's audio.",
      );
    }
    onStep('Listening to the video…');
    // Loaded here, not at the top, so the app still starts where the speech module is missing.
    const { transcribeWav } = require('./transcribe') as typeof import('./transcribe');
    return await transcribeWav(extracted.uri, extracted.durationMs);
  } finally {
    for (const f of [video, wav]) {
      try {
        if (f.exists) f.delete();
      } catch {
        // Cache files; Android clears them eventually.
      }
    }
  }
}

// Deletes videos and audio left behind if the app was closed while listening.
// Only call this when nothing is being listened to (e.g. at startup).
export function deleteLeftoverMedia(): void {
  try {
    for (const item of new Directory(Paths.cache).list()) {
      if (item instanceof File && /^(video-\d+\.mp4|audio-\d+\.wav)$/.test(item.name)) item.delete();
    }
  } catch {
    // Nothing to clean up, or the cache isn't readable; Android clears it eventually.
  }
}

export function listenErrorMessage(e: unknown): string {
  if (e instanceof TranscribeError || e instanceof VideoError) return e.message;
  return "Couldn't download the video.";
}
