import { useColorScheme } from 'react-native';

// Neutral palette: warm off-white / stone greys / near-black. No brand colour on purpose.
const light = {
  bg: '#F4F3F0',
  surface: '#FFFFFF',
  surfaceAlt: '#E8E6E1',
  text: '#111111',
  textMuted: '#6B6862',
  textFaint: '#A8A59F',
  border: '#DEDBD4',
  inverse: '#111111', // primary buttons, selected chips
  onInverse: '#F4F3F0',
  danger: '#A63D2F',
  noteBg: '#EAE7E0',
};

const dark: typeof light = {
  bg: '#0E0E0D',
  surface: '#1A1A18',
  surfaceAlt: '#262522',
  text: '#F2F1EE',
  textMuted: '#9C9991',
  textFaint: '#5F5C56',
  border: '#2E2D2A',
  inverse: '#F2F1EE',
  onInverse: '#0E0E0D',
  danger: '#E08372',
  noteBg: '#22211E',
};

export type Palette = typeof light;

export const fonts = {
  display: 'BarlowCondensed_800ExtraBold_Italic', // big sporty headlines
  displayUpright: 'BarlowCondensed_700Bold', // numbers and stats
  label: 'BarlowCondensed_600SemiBold', // small uppercase labels
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemi: 'Inter_600SemiBold',
};

export const radius = { card: 20, pill: 999, input: 16 };

export function useTheme() {
  const dark_ = useColorScheme() === 'dark';
  return { c: dark_ ? dark : light, dark: dark_ };
}
