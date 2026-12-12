// Gets what we can about a TikTok / Instagram post: the caption, the creator, a thumbnail and,
// for Instagram, the video's address.
import {
  embedUrl,
  instagramShortcode,
  isInstagramShareLink,
  parseInstagramEmbed,
  type InstagramPost,
} from './instagramPage';
import { parseTikTokPage, tryReadTikTokInBrowser } from './videoPage';
import { fetchWithTimeout, PAGE_TIMEOUT_MS } from './net';

export type PostInfo = {
  caption: string | null;
  author: string | null;
  thumbnailUrl: string | null;
  videoUrl?: string | null; // a direct video file, when the post gave one
  creatorComments?: string[]; // Instagram with login: the creator's own comments
  bioLinks?: string[]; // Instagram with login: links in the creator's profile
  note?: string; // why something is missing
};

export type InstagramLogin = {
  connected: () => Promise<boolean>;
  fetch: (shortcode: string) => Promise<InstagramPost>;
};

// A phone browser user agent: Instagram serves its share tags to these.
const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';

export async function fetchPostInfo(url: string, instagram?: InstagramLogin): Promise<PostInfo> {
  if (/instagram\.com/i.test(url)) return fetchInstagram(url, instagram);
  if (/tiktok\.com/i.test(url)) {
    const fromOembed = await fetchTikTokOembed(url).catch(() => null);
    if (fromOembed?.caption) return fromOembed;
    // oEmbed doesn't cover every post (e.g. some photo posts); the page itself has the caption too.
    const fromPage = await fetchTikTokPageInfo(url).catch(() => null);
    if (fromPage?.caption) return { ...fromPage, thumbnailUrl: fromPage.thumbnailUrl ?? fromOembed?.thumbnailUrl ?? null };
    // Last resort (often needed for slideshows): open the post in the hidden browser.
    const seen = await tryReadTikTokInBrowser(fromPage?.resolvedUrl ?? url);
    if (seen?.caption) {
      return {
        caption: seen.caption,
        author: seen.author ?? fromOembed?.author ?? fromPage?.author ?? null,
        thumbnailUrl: fromPage?.thumbnailUrl ?? fromOembed?.thumbnailUrl ?? seen.imageUrls[0] ?? null,
      };
    }
  }
  return fetchPageMeta(url);
}

// The public embed page first (no login), then the user's login for whatever is still missing.
async function fetchInstagram(url: string, login?: InstagramLogin): Promise<PostInfo> {
  let shortcode = instagramShortcode(url);
  if (!shortcode && isInstagramShareLink(url)) {
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, PAGE_TIMEOUT_MS).catch(() => null);
    shortcode = res?.url ? instagramShortcode(res.url) : null;
  }
  if (!shortcode) return fetchPageMeta(url);

  let post: PostInfo = { caption: null, author: null, thumbnailUrl: null, videoUrl: null };
  try {
    const res = await fetchWithTimeout(embedUrl(shortcode), { headers: { 'User-Agent': USER_AGENT } }, PAGE_TIMEOUT_MS);
    if (res.ok) post = parseInstagramEmbed(await res.text());
  } catch {
    // Try the login next.
  }
  if (post.caption && post.videoUrl) return post;

  if (login && (await login.connected().catch(() => false))) {
    try {
      const full = await login.fetch(shortcode);
      return {
        caption: full.caption ?? post.caption,
        author: full.author ?? post.author,
        thumbnailUrl: post.thumbnailUrl ?? full.thumbnailUrl,
        videoUrl: full.videoUrl ?? post.videoUrl,
        creatorComments: full.creatorComments,
        bioLinks: full.bioLinks,
        note: full.videoUrl ? undefined : "Instagram didn't give the video.",
      };
    } catch (e) {
      return { ...post, note: e instanceof Error ? e.message : "Couldn't read the post with your Instagram login." };
    }
  }
  if (!post.caption && !post.thumbnailUrl) {
    // The embed page failed entirely; the normal page sometimes still has share tags.
    const meta = await fetchPageMeta(url).catch(() => null);
    if (meta) post = { ...meta, videoUrl: null };
  }
  return { ...post, note: post.videoUrl ? undefined : 'Connect Instagram in Settings to get the video.' };
}

async function fetchTikTokPageInfo(url: string): Promise<PostInfo & { resolvedUrl: string }> {
  const res = await fetchWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, PAGE_TIMEOUT_MS);
  const resolvedUrl = res.url || url;
  if (!res.ok) return { caption: null, author: null, thumbnailUrl: null, resolvedUrl };
  const html = await res.text();
  const post = parseTikTokPage(html);
  const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1];
  return { caption: post.caption, author: post.author, thumbnailUrl: og ? decodeEntities(og) : null, resolvedUrl };
}

async function fetchTikTokOembed(url: string): Promise<PostInfo> {
  // Short links (vm.tiktok.com/...) redirect to the full video URL, which oEmbed needs.
  const resolved = /vm\.tiktok\.com|vt\.tiktok\.com|tiktok\.com\/t\//i.test(url)
    ? (await fetchWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, PAGE_TIMEOUT_MS)).url || url
    : url;
  const res = await fetchWithTimeout(`https://www.tiktok.com/oembed?url=${encodeURIComponent(resolved)}`, {}, PAGE_TIMEOUT_MS);
  if (!res.ok) throw new Error(`TikTok returned ${res.status}`);
  const data = await res.json();
  return {
    caption: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : null,
    author: typeof data.author_name === 'string' ? data.author_name : null,
    thumbnailUrl: typeof data.thumbnail_url === 'string' ? data.thumbnail_url : null,
  };
}

async function fetchPageMeta(url: string): Promise<PostInfo> {
  const res = await fetchWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, PAGE_TIMEOUT_MS);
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
