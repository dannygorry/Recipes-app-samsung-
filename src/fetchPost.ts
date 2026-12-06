// Gets what we can about a TikTok / Instagram post without logging in:
// the caption, the creator and a thumbnail.

export type PostInfo = {
  caption: string | null;
  author: string | null;
  thumbnailUrl: string | null;
};

// A phone browser user agent: Instagram serves its share tags to these.
const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';

export async function fetchPostInfo(url: string): Promise<PostInfo> {
  if (/tiktok\.com/i.test(url)) {
    const fromOembed = await fetchTikTokOembed(url).catch(() => null);
    if (fromOembed?.caption) return fromOembed;
  }
  return fetchPageMeta(url);
}

async function fetchTikTokOembed(url: string): Promise<PostInfo> {
  // Short links (vm.tiktok.com/...) redirect to the full video URL, which oEmbed needs.
  const resolved = /vm\.tiktok\.com|vt\.tiktok\.com|tiktok\.com\/t\//i.test(url)
    ? (await fetch(url, { headers: { 'User-Agent': USER_AGENT } })).url || url
    : url;
  const res = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(resolved)}`);
  if (!res.ok) throw new Error(`TikTok returned ${res.status}`);
  const data = await res.json();
  return {
    caption: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : null,
    author: typeof data.author_name === 'string' ? data.author_name : null,
    thumbnailUrl: typeof data.thumbnail_url === 'string' ? data.thumbnail_url : null,
  };
}

async function fetchPageMeta(url: string): Promise<PostInfo> {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`The site returned ${res.status}`);
  const html = await res.text();
  const meta = (name: string) => {
    const re = new RegExp(
      `<meta[^>]+(?:property|name)=["']${name}["'][^>]+content=["']([^"']*)["']|<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${name}["']`,
      'i',
    );
    const m = html.match(re);
    const value = m ? decodeEntities(m[1] ?? m[2] ?? '').trim() : '';
    return value || null;
  };
  const description = meta('og:description') ?? meta('description');
  return {
    caption: description ? cleanInstagramDescription(description) : meta('og:title'),
    author: meta('og:title')?.replace(/\s*(on Instagram|•\s*Instagram.*|\|\s*TikTok)\s*$/i, '') ?? null,
    thumbnailUrl: meta('og:image'),
  };
}

// Instagram descriptions look like: `1,234 likes, 56 comments - chef on May 1, 2026: "The caption..."`.
function cleanInstagramDescription(text: string): string {
  const m = text.match(/^[\d,.\s\wKM]+likes?,.*?:\s*["“]([\s\S]*)["”]\.?\s*$/i);
  return (m ? m[1] : text).trim();
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
