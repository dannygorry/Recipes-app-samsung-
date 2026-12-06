import { StyleSheet } from 'react-native';

export const colors = {
  accent: '#e4572e',
  text: '#1d1d1f',
  muted: '#888',
  card: '#f5f5f5',
  border: '#ccc',
  error: '#c00',
  ok: '#2a7d2a',
  warnBg: '#fff4e0',
};

export const common = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff', padding: 16, paddingTop: 48 },
  title: { fontSize: 28, fontWeight: '700', color: colors.text },
  heading: { fontSize: 18, fontWeight: '700', marginTop: 20, marginBottom: 8, color: colors.text },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 10 },
  button: {
    backgroundColor: colors.accent,
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: '#fff', fontWeight: '600' },
  link: { color: colors.accent, fontWeight: '600', fontSize: 16 },
  muted: { color: colors.muted },
  error: { color: colors.error },
});
