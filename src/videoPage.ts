// Finds the video file's address in a TikTok / Instagram page.

export function findTikTokVideoUrl(html: string): string | null {
  const json =
    html.match(/<script[^>]+id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/)?.[1] ??
    html.match(/<script[^>]+id="SIGI_STATE"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (json) {
    try {
      const data = JSON.parse(json);
      const video =
        data?.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct?.video ??
        (Object.values(data?.ItemModule ?? {})[0] as any)?.video;
      const candidates = [
        video?.playAddr,
        video?.downloadAddr,
        ...(video?.bitrateInfo ?? []).flatMap((b: any) => b?.PlayAddr?.UrlList ?? []),
      ];
      const found = candidates.find((u) => typeof u === 'string' && u.startsWith('http'));
      if (found) return found;
    } catch {
      // Fall through to the plain-text search.
    }
  }
  const m = html.match(/"(?:playAddr|downloadAddr)"\s*:\s*"(https?:[^"]+)"/);
  return m ? unescapeJson(m[1]) : null;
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
