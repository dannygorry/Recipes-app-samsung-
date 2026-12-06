import * as SecureStore from 'expo-secure-store';

const API_KEY = 'gemini-api-key'; // the old Claude key ("anthropic-api-key") is no longer used

export async function getApiKey(): Promise<string | null> {
  return SecureStore.getItemAsync(API_KEY);
}

export async function setApiKey(key: string | null): Promise<void> {
  if (key) await SecureStore.setItemAsync(API_KEY, key);
  else await SecureStore.deleteItemAsync(API_KEY);
}
