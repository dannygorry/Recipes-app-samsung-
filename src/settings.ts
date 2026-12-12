// The AI keys (in Android's encrypted storage) and which AI writes the recipes.
// Loaded when first needed, so the choice logic below can be used (and tested) outside the app.
function store(): typeof import('expo-secure-store') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when needed, on purpose
  return require('expo-secure-store');
}

export type Provider = 'gemini' | 'claude';
// 'both': Gemini first (free), and Claude when Gemini fails or hits its free limit.
export type AIChoice = 'gemini' | 'claude' | 'both';
export type AI = { provider: Provider; key: string };

const KEY_NAMES: Record<Provider, string> = { gemini: 'gemini-api-key', claude: 'claude-api-key' };
const CHOICE = 'ai-choice';

export async function getKey(provider: Provider): Promise<string | null> {
  return store().getItemAsync(KEY_NAMES[provider]);
}

export async function setKey(provider: Provider, key: string | null): Promise<void> {
  if (key) await store().setItemAsync(KEY_NAMES[provider], key);
  else await store().deleteItemAsync(KEY_NAMES[provider]);
}

export async function getAIChoice(): Promise<AIChoice> {
  const v = await store().getItemAsync(CHOICE);
  return v === 'claude' || v === 'both' ? v : 'gemini';
}

export async function setAIChoice(choice: AIChoice): Promise<void> {
  await store().setItemAsync(CHOICE, choice);
}

// The AIs to use, in the order to try them. If the chosen one has no key, the other is used.
// Empty when no key is set.
export async function getAIs(): Promise<AI[]> {
  const [choice, gemini, claude] = await Promise.all([getAIChoice(), getKey('gemini'), getKey('claude')]);
  return orderAIs(choice, gemini, claude);
}

export function orderAIs(choice: AIChoice, gemini: string | null, claude: string | null): AI[] {
  const g: AI[] = gemini ? [{ provider: 'gemini', key: gemini }] : [];
  const c: AI[] = claude ? [{ provider: 'claude', key: claude }] : [];
  if (choice === 'both') return [...g, ...c];
  const [first, other] = choice === 'claude' ? [c, g] : [g, c];
  return first.length ? first : other;
}
