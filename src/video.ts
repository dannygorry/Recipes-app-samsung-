// Best-effort download of a TikTok / Instagram video (or a TikTok photo post's pictures) from its link.
// These sites don't offer an official way to do this, so it relies on what their pages
// contain today and may stop working when they change. Instagram usually hides videos
// from people who aren't logged in, so expect it to fail more often than TikTok.
import { File, Paths } from 'expo-file-system';
import { fetchWithTimeout, MEDIA_TIMEOUT_MS, PAGE_TIMEOUT_MS } from './net';
import { findGenericVideoUrl, imageType, parseTikTokPage, tryReadTikTokInBrowser } from './videoPage';

const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';
const MAX_BYTES = 150 * 1024 * 1024;
const MAX_PHOTOS = 20;
const MAX_PHOTO_BYTES = 3.5 * 1024 * 1024; // keeps each picture a sensible size to send to Gemini

export class VideoError extends Error {}

export type Media =
  | { kind: 'video'; url: string; referer: string }
  | { kind: 'photos'; urls: string[]; referer: string }; // TikTok photo posts (slideshows)

// Works out where the post's video, or pictures, are.
// `directUrl` is the video file itself when it's already known (Instagram); otherwise the page is searched.
// `missingNote` explains why there's no video if the page doesn't have one either.
export async function findMedia(url: string, directUrl?: string | null, missingNote?: string): Promise<Media> {
  if (directUrl) return { kind: 'video', url: directUrl, referer: url };
  if (/instagram\.com/i.test(url)) {
    // Instagram's normal page never has the video for apps; the embed page and login were already tried.
    throw new VideoError(missingNote ?? "Instagram didn't share the video. Connect Instagram in Settings to get it.");
  }
  const pageRes = await fetchWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, PAGE_TIMEOUT_MS).catch(() => null);
  const pageUrl = pageRes?.url || url;
  if (/tiktok\.com/i.test(pageUrl)) {
    const html = pageRes?.ok ? await pageRes.text() : '';
    const post = parseTikTokPage(html);
    if (post.imageUrls.length) return { kind: 'photos', urls: post.imageUrls.slice(0, MAX_PHOTOS), referer: pageUrl };
    if (post.videoUrl) return { kind: 'video', url: post.videoUrl, referer: pageUrl };
    // TikTok often leaves the post out of the page (especially slideshows): read it in the hidden browser.
    const seen = await tryReadTikTokInBrowser(pageUrl);
    if (seen?.imageUrls.length) {
      return { kind: 'photos', urls: seen.imageUrls.slice(0, MAX_PHOTOS), referer: 'https://www.tiktok.com/' };
    }
    if (seen?.videoUrl) return { kind: 'video', url: seen.videoUrl, referer: 'https://www.tiktok.com/' };
    throw new VideoError("Couldn't find the video or photos in that TikTok.");
  }
  if (!pageRes) throw new VideoError("Couldn't open the post's page.");
  if (!pageRes.ok) throw new VideoError(`The post's page returned ${pageRes.status}.`);
  const html = await pageRes.text();
  const videoUrl = findGenericVideoUrl(html);
  if (!videoUrl) throw new VideoError("Couldn't find the video on that page.");
  return { kind: 'video', url: videoUrl, referer: pageUrl };
}

export async function downloadVideo(media: { url: string; referer: string }): Promise<File> {
  // Same client as the page request, so any cookies the site set are sent too.
  const res = await fetchWithTimeout(
    media.url,
    { headers: { 'User-Agent': USER_AGENT, Referer: media.referer, Range: 'bytes=0-' } },
    MEDIA_TIMEOUT_MS,
  ).catch((e) => {
    throw new VideoError(e instanceof Error && e.message ? `The video download failed: ${e.message}` : 'The video download failed.');
  });
  if (!res.ok) throw new VideoError(`The video download returned ${res.status}.`);
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > MAX_BYTES) throw new VideoError('This video is too large to download.');
  const data = await res.arrayBuffer();
  if (data.byteLength === 0) throw new VideoError('The video download was empty.');
  return writeCacheFile(`video-${Date.now()}.mp4`, data);
}

export type Photo = { file: File; mediaType: string };

// Downloads a photo post's pictures into the cache, skipping any that fail or that Gemini can't read.
export async function downloadPhotos(media: { urls: string[]; referer: string }): Promise<Photo[]> {
  const stamp = Date.now();
  const photos: (Photo | null)[] = await Promise.all(
    media.urls.map(async (url, i) => {
      try {
        const res = await fetchWithTimeout(url, { headers: { 'User-Agent': USER_AGENT, Referer: media.referer } }, PAGE_TIMEOUT_MS);
        if (!res.ok) return null;
        const data = await res.arrayBuffer();
        if (data.byteLength === 0 || data.byteLength > MAX_PHOTO_BYTES) return null;
        const mediaType = imageType(new Uint8Array(data.slice(0, 16)));
        if (!mediaType) return null;
        // Named like video stills, so leftovers are cleaned up the same way.
        return { file: await writeCacheFile(`frame-${stamp}-${i}.jpg`, data), mediaType };
      } catch {
        return null;
      }
    }),
  );
  const got = photos.filter((p): p is Photo => p !== null);
  if (!got.length) throw new VideoError("Couldn't download the post's photos.");
  return got;
}

async function writeCacheFile(name: string, data: ArrayBuffer): Promise<File> {
  const file = new File(Paths.cache, name);
  try {
    await file.write(data);
  } catch (e) {
    // Don't leave a half-written file behind.
    if (file.exists) file.delete();
    throw e;
  }
  return file;
}
