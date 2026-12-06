// Best-effort download of a TikTok / Instagram video from its link, for transcription.
// These sites don't offer an official way to do this, so it relies on what their pages
// contain today and may stop working when they change. Instagram usually hides videos
// from people who aren't logged in, so expect it to fail more often than TikTok.
import { File, Paths } from 'expo-file-system';
import { findGenericVideoUrl, findTikTokVideoUrl } from './videoPage';

const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';
const MAX_BYTES = 150 * 1024 * 1024;

export class VideoError extends Error {}

// `directUrl` is the video file itself when it's already known (Instagram); otherwise the page is searched.
// `missingNote` explains why there's no video if the page doesn't have one either.
export async function downloadVideo(url: string, directUrl?: string | null, missingNote?: string): Promise<File> {
  let videoUrl = directUrl ?? null;
  let pageUrl = url;
  if (!videoUrl) {
    if (/instagram\.com/i.test(url)) {
      // Instagram's normal page never has the video for apps; the embed page and login were already tried.
      throw new VideoError(missingNote ?? "Instagram didn't share the video. Connect Instagram in Settings to get it.");
    }
    const pageRes = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
    if (!pageRes.ok) throw new VideoError(`The video page returned ${pageRes.status}.`);
    const html = await pageRes.text();
    pageUrl = pageRes.url || url;
    videoUrl = /tiktok\.com/i.test(pageUrl) ? findTikTokVideoUrl(html) : findGenericVideoUrl(html);
    if (!videoUrl) throw new VideoError("Couldn't find the video on that page.");
  }

  // Same client as the page request, so any cookies the site set are sent too.
  const res = await fetch(videoUrl, {
    headers: { 'User-Agent': USER_AGENT, Referer: pageUrl, Range: 'bytes=0-' },
  });
  if (!res.ok) throw new VideoError(`The video download returned ${res.status}.`);
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > MAX_BYTES) throw new VideoError('This video is too large to download.');
  const data = await res.arrayBuffer();
  if (data.byteLength === 0) throw new VideoError('The video download was empty.');

  const file = new File(Paths.cache, `video-${Date.now()}.mp4`);
  try {
    await file.write(data);
  } catch (e) {
    // Don't leave a half-written video behind.
    if (file.exists) file.delete();
    throw e;
  }
  return file;
}
