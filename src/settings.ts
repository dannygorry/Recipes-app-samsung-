import * as SecureStore from 'expo-secure-store';

const API_KEY = 'anthropic-api-key';

export async function getApiKey(): Promise<string | null> {
  return SecureStore.getItemAsync(API_KEY);
}

export async function setApiKey(key: string | null): Promise<void> {
  if (key) await SecureStore.setItemAsync(API_KEY, key);
  else await SecureStore.deleteItemAsync(API_KEY);
}
