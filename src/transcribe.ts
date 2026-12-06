// Transcribes a 16 kHz mono WAV file with Android's on-device speech recognizer.
// Only import this file once canListen() is true: the speech library throws on import
// where its native code is missing (e.g. Expo Go).
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { TranscribeError } from './errors';

const FALLBACK_LOCALE = 'en-US';

// The recognizer handles one file at a time, so calls wait their turn.
let queue: Promise<unknown> = Promise.resolve();

export function transcribeWav(uri: string, durationMs: number): Promise<string> {
  const run = queue.then(() => transcribeNow(uri, durationMs));
  queue = run.catch(() => undefined);
  return run;
}

async function pickLocale(): Promise<string> {
  const device = Intl.DateTimeFormat().resolvedOptions().locale || FALLBACK_LOCALE;
  const { installedLocales } = await ExpoSpeechRecognitionModule.getSupportedLocales({});
  const lower = installedLocales.map((l) => l.toLowerCase());
  for (const want of [device, FALLBACK_LOCALE]) {
    const i = lower.indexOf(want.toLowerCase());
    if (i >= 0) return installedLocales[i];
    const sameLanguage = lower.findIndex((l) => l.split('-')[0] === want.toLowerCase().split('-')[0]);
    if (sameLanguage >= 0) return installedLocales[sameLanguage];
  }
  if (installedLocales.length > 0) return installedLocales[0];

  // No offline speech model yet: ask Android to download one, then try again later.
  try {
    await ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload({ locale: device });
  } catch {
    // Ignore: the message below explains what to do.
  }
  throw new TranscribeError(
    "The phone's offline speech model isn't installed yet. Android has been asked to download it; try again once it's done.",
  );
}

async function transcribeNow(uri: string, durationMs: number): Promise<string> {
  if (!ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) {
    throw new TranscribeError("This phone doesn't support on-device speech recognition (needs Android 13 or newer).");
  }
  const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
  if (!permission.granted) {
    throw new TranscribeError('Speech recognition needs the microphone permission, even for videos. Allow it in Settings.');
  }
  const lang = await pickLocale();

  return new Promise<string>((resolve, reject) => {
    const finals: string[] = [];
    let done = false;
    const finish = (error?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      subs.forEach((s) => s.remove());
      if (error) reject(error);
      else resolve(finals.join(' ').replace(/\s+/g, ' ').trim());
    };
    const subs = [
      ExpoSpeechRecognitionModule.addListener('result', (e) => {
        if (e.isFinal && e.results[0]?.transcript) finals.push(e.results[0].transcript);
      }),
      ExpoSpeechRecognitionModule.addListener('error', (e) => {
        // "no-speech": the video has only music. Treat as an empty transcript.
        if (e.error === 'no-speech' || e.error === 'speech-timeout') finish();
        else if (e.error === 'audio-capture') {
          finish(new TranscribeError("This phone's speech recognizer can't read audio files."));
        } else finish(new TranscribeError(`Speech recognition failed: ${e.message || e.error}`));
      }),
      ExpoSpeechRecognitionModule.addListener('end', () => finish()),
    ];
    // Safety net in case the recognizer never reports back.
    const timer = setTimeout(() => {
      ExpoSpeechRecognitionModule.abort();
      finish(finals.length ? undefined : new TranscribeError('Speech recognition took too long.'));
    }, durationMs * 3 + 30_000);

    ExpoSpeechRecognitionModule.start({
      lang,
      interimResults: false,
      continuous: true,
      addsPunctuation: true,
      requiresOnDeviceRecognition: true,
      audioSource: { uri, audioChannels: 1, sampleRate: 16000 },
    });
  });
}
