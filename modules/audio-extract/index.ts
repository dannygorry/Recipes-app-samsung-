import { requireOptionalNativeModule } from 'expo';

type AudioExtractModule = {
  extractWavAsync(
    inputUri: string,
    outputUri: string,
    maxSeconds: number,
  ): Promise<{ uri: string; durationMs: number; sourceSampleRate: number; sourceChannels: number }>;
  extractFramesAsync(
    inputUri: string,
    outputDirUri: string,
    fractions: number[],
    maxSize: number,
  ): Promise<{ durationMs: number; frames: { uri: string; timeMs: number }[] }>;
  extractExactFramesAsync(
    inputUri: string,
    outputDirUri: string,
    fractions: number[],
    maxSize: number,
  ): Promise<{ durationMs: number; frames: { uri: string; timeMs: number }[] }>;
  cookieNames(url: string): string[];
  clearCookiesAsync(): Promise<boolean>;
};

// Null in Expo Go and on platforms without the native module.
export const AudioExtract = requireOptionalNativeModule<AudioExtractModule>('AudioExtract');
