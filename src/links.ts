export type Source = 'TikTok' | 'Instagram' | 'Other';

export function detectSource(url: string): Source {
  if (/tiktok\.com/i.test(url)) return 'TikTok';
  if (/instagram\.com/i.test(url)) return 'Instagram';
  return 'Other';
}

// Shared text from TikTok/Instagram often wraps the link in a sentence,
// e.g. "Check out this video! https://vm.tiktok.com/ZM123/". Pull out the first link.
export function extractUrl(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  return match ? match[0].replace(/[).,!?]+$/, '') : null;
}
