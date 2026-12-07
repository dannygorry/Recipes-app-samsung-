// Reads Instagram posts: the public embed page (no login) and the app's media API (with login).
// Neither is an official API, so this may need updating when Instagram changes.

export type InstagramPost = {
  caption: string | null;
  author: string | null;
  thumbnailUrl: string | null;
  videoUrl: string | null;
  creatorComments?: string[]; // the creator's own comments, pinned first (needs the login)
  bioLinks?: string[]; // links in the creator's profile (needs the login)
};

// "https://www.instagram.com/reel/C1abcDEF234/?igsh=..." -> "C1abcDEF234"
export function instagramShortcode(url: string): string | null {
  if (isInstagramShareLink(url)) return null; // the code in these isn't the post's
  const m = url.match(/instagram\.com\/(?:[A-Za-z0-9_.]+\/)?(?:reels?|p|tv)\/([A-Za-z0-9_-]+)/i);
  return m ? m[1] : null;
}

// Instagram share links like instagram.com/share/reel/xyz redirect to the real post.
export function isInstagramShareLink(url: string): boolean {
  return /instagram\.com\/share\//i.test(url);
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

// The numeric media ID the API needs, decoded from the shortcode (base 64, first 11 characters).
export function instagramMediaId(shortcode: string): string {
  let id = BigInt(0);
  for (const ch of shortcode.slice(0, 11)) {
    const n = ALPHABET.indexOf(ch);
    if (n < 0) throw new Error(`Not an Instagram shortcode: ${shortcode}`);
    id = id * BigInt(64) + BigInt(n);
  }
  return id.toString();
}

export function embedUrl(shortcode: string): string {
  return `https://www.instagram.com/p/${shortcode}/embed/captioned/`;
}

// The public embed page has the caption, the creator, a thumbnail and sometimes the video address.
export function parseInstagramEmbed(html: string): InstagramPost {
  const author = html.match(/class="CaptionUsername"[^>]*>([^<]+)</)?.[1]?.trim() ?? null;

  let caption: string | null = null;
  const block = html.match(/<div class="Caption">([\s\S]*?)(?:<div class="CaptionComments"|<\/div>)/)?.[1];
  if (block) {
    const text = decodeHtml(
      block
        .replace(/<a[^>]*class="CaptionUsername"[^>]*>[\s\S]*?<\/a>/, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, ''),
    )
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    caption = text || null;
  }

  const thumb = html.match(/<img[^>]+class="EmbeddedMediaImage"[^>]+src="([^"]+)"/)?.[1] ??
    html.match(/<img[^>]+src="([^"]+)"[^>]+class="EmbeddedMediaImage"/)?.[1];

  // The video address sits in JSON inside a script, escaped once or twice.
  const flat = html
    .replace(/\\\\\//g, '/')
    .replace(/\\\//g, '/')
    .replace(/\\\\u0026/gi, '&')
    .replace(/\\u0026/gi, '&')
    .replace(/\\\\"/g, '"')
    .replace(/\\"/g, '"');
  const video = flat.match(/"video_url"\s*:\s*"(https?:\/\/[^"\\]+)"/)?.[1] ?? null;

  return { caption, author, thumbnailUrl: thumb ? decodeHtml(thumb) : null, videoUrl: video };
}

export class InstagramLoginError extends Error {}

// The response of /api/v1/media/{id}/info/, fetched with the user's login.
export function parseInstagramMediaInfo(status: number, body: string): InstagramPost {
  let data: any;
  try {
    data = JSON.parse(body);
  } catch {
    // Logged-out requests get an HTML login page instead of JSON.
    if (status === 200 || status === 401 || status === 403 || /login/i.test(body.slice(0, 2000))) {
      throw new InstagramLoginError('Instagram asked to log in again.');
    }
    throw new Error(`Instagram returned ${status}.`);
  }
  if (data?.require_login || data?.message === 'login_required' || status === 401) {
    throw new InstagramLoginError('Instagram asked to log in again.');
  }
  const item = data?.items?.[0];
  if (!item) throw new Error(`Instagram returned ${status} without the post.`);
  const media = item.video_versions ? item : (item.carousel_media ?? []).find((m: any) => m?.video_versions) ?? item;
  // The smallest version is plenty for listening and stills, and quickest to download.
  const versions: any[] = (media.video_versions ?? []).filter((v: any) => typeof v?.url === 'string');
  versions.sort((a, b) => (a.width ?? 0) * (a.height ?? 0) - (b.width ?? 0) * (b.height ?? 0));
  const usable = versions.find((v) => (v.width ?? 0) >= 480) ?? versions[versions.length - 1];
  const thumb = (media.image_versions2?.candidates ?? item.image_versions2?.candidates ?? [])[0]?.url;
  const caption = typeof item.caption?.text === 'string' && item.caption.text.trim() ? item.caption.text.trim() : null;
  return {
    caption,
    author: item.user?.username ?? null,
    thumbnailUrl: typeof thumb === 'string' ? thumb : null,
    videoUrl: usable?.url ?? null,
  };
}

function decodeHtml(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
