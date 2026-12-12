// Finds the video (or, for photo posts, the pictures) in a TikTok / Instagram page.

export type TikTokPost = {
  videoUrl: string | null;
  imageUrls: string[]; // photo posts (slideshows) have pictures instead of a video
  caption: string | null;
  author: string | null;
};

// Reads the post data embedded in a TikTok page.
export function parseTikTokPage(html: string): TikTokPost {
  const post: TikTokPost = { videoUrl: null, imageUrls: [], caption: null, author: null };
  const json =
    html.match(/<script[^>]+id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/)?.[1] ??
    html.match(/<script[^>]+id="SIGI_STATE"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (json) {
    try {
      const data = JSON.parse(json);
      const scope = data?.__DEFAULT_SCOPE__ ?? {};
      const item =
        scope['webapp.video-detail']?.itemInfo?.itemStruct ??
        scope['webapp.photo-detail']?.itemInfo?.itemStruct ??
        scope['webapp.reflow.video.detail']?.itemInfo?.itemStruct ??
        (Object.values(data?.ItemModule ?? {})[0] as any);
      Object.assign(post, parseTikTokItem(item));
    } catch {
      // Fall through to the plain-text search.
    }
  }
  if (!post.videoUrl && !post.imageUrls.length) {
    const m = html.match(/"(?:playAddr|downloadAddr)"\s*:\s*"(https?:[^"]+)"/);
    if (m) post.videoUrl = unescapeJson(m[1]);
  }
  return post;
}

// Reads one post's data ("itemStruct"), as found in the page or returned by TikTok's own item API.
export function parseTikTokItem(item: any): TikTokPost {
  const video = item?.video;
  const candidates = [
    video?.playAddr,
    video?.downloadAddr,
    ...(video?.bitrateInfo ?? []).flatMap((b: any) => b?.PlayAddr?.UrlList ?? []),
  ];
  return {
    videoUrl: candidates.find((u) => typeof u === 'string' && u.startsWith('http')) ?? null,
    imageUrls: (item?.imagePost?.images ?? [])
      .map((img: any) =>
        pickImageUrl([...(img?.imageURL?.urlList ?? []), ...(img?.displayImage?.urlList ?? []), ...(img?.originImage?.urlList ?? [])]),
      )
      .filter((u: string | null): u is string => !!u),
    caption: typeof item?.desc === 'string' && item.desc.trim() ? item.desc.trim() : null,
    author: item?.author?.uniqueId ?? (typeof item?.author === 'string' ? item.author : null),
  };
}

// TikTok lists each picture in several formats; prefer JPEG, which every tool reads.
function pickImageUrl(list: unknown[]): string | null {
  const urls = list.filter((u): u is string => typeof u === 'string' && u.startsWith('http'));
  return urls.find((u) => /jpe?g/i.test(u)) ?? urls.find((u) => !/heic|heif/i.test(u)) ?? null;
}

export function findTikTokVideoUrl(html: string): string | null {
  return parseTikTokPage(html).videoUrl;
}

// What kind of picture a file is, from its first bytes. Null for formats the app doesn't send to Gemini (e.g. HEIC).
export function imageType(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | null {
  const b = bytes;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function findGenericVideoUrl(html: string): string | null {
  const meta = html.match(
    /<meta[^>]+property=["']og:video(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video(?::secure_url|:url)?["']/i,
  );
  if (meta) return decodeHtml(meta[1] ?? meta[2]);
  const m = html.match(/"video_url"\s*:\s*"(https?:[^"]+)"/) ?? html.match(/"contentUrl"\s*:\s*"(https?:[^"]+\.mp4[^"]*)"/);
  return m ? unescapeJson(m[1]) : null;
}

function unescapeJson(s: string): string {
  try {
    return JSON.parse(`"${s}"`);
  } catch {
    return s.replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
  }
}

function decodeHtml(s: string): string {
  return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

// Loaded lazily so code that runs outside the app (and its tests) doesn't need the in-app browser.
export function tryReadTikTokInBrowser(url: string): Promise<TikTokPost | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when needed, on purpose
    const mod = require('./tiktokBrowser') as typeof import('./tiktokBrowser');
    return mod.readTikTokInBrowser(url).catch(() => null);
  } catch {
    return Promise.resolve(null);
  }
}
