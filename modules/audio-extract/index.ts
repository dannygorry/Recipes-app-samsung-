import { requireOptionalNativeModule } from 'expo';

type AudioExtractModule = {
  extractWavAsync(
    inputUri: string,
    outputUri: string,
    maxSeconds: number,
  ): Promise<{ uri: string; durationMs: number; sourceSampleRate: number; sourceChannels: number }>;
};

// Null in Expo Go and on platforms without the native module.
export const AudioExtract = requireOptionalNativeModule<AudioExtractModule>('AudioExtract');
