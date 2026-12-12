// 'Other': any other web page (usually a recipe site). 'Photo': photos of a recipe picked from the phone.
export type Source = 'TikTok' | 'Instagram' | 'Other' | 'Photo';

// How a source is named on screen.
export function sourceLabel(source: Source): string {
  return source === 'Other' ? 'Website' : source;
}

// Recipes from photos have no web link; this stands in for one, so "already in your book" still works.
export function photoLink(id: string): string {
  return `photo:${id}`;
}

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
