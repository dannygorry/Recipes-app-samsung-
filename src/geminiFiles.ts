// Sends a downloaded video to Gemini (its Files API) so it can watch it, and deletes it afterwards.
// Uploaded files also expire on Google's side by themselves after a while.
import type { File } from 'expo-file-system';
import { FileSystemUploadType, uploadAsync } from 'expo-file-system/legacy';
import { API, withNetworkRetry, type GeminiVideo } from './ai';
import { fetchWithTimeout, PAGE_TIMEOUT_MS } from './net';

const UPLOAD = 'https://generativelanguage.googleapis.com/upload/v1beta/files';
const MAX_UPLOAD_BYTES = 150 * 1024 * 1024;
const READY_TIMEOUT_MS = 3 * 60 * 1000;

export class UploadError extends Error {}

export async function uploadVideo(apiKey: string, video: File, onStep?: (s: string) => void): Promise<GeminiVideo> {
  const size = video.size;
  if (!size) throw new UploadError('The video file is empty.');
  if (size > MAX_UPLOAD_BYTES) throw new UploadError('The video is too large to send.');

  // 1. Ask for an upload address.
  const start = await withNetworkRetry(() => fetchWithTimeout(UPLOAD, {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(size),
      'X-Goog-Upload-Header-Content-Type': 'video/mp4',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: `recipe-video-${Date.now()}` } }),
  }, PAGE_TIMEOUT_MS));
  const uploadUrl = start.headers.get('x-goog-upload-url');
  if (!start.ok || !uploadUrl) throw new UploadError(`Gemini didn't accept the upload (${start.status}).`);

  // 2. Send the file straight from disk.
  onStep?.('Sending the video to Gemini…');
  const sent = await uploadAsync(uploadUrl, video.uri, {
    httpMethod: 'POST',
    uploadType: FileSystemUploadType.BINARY_CONTENT,
    headers: {
      'x-goog-api-key': apiKey,
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
      'Content-Type': 'video/mp4',
    },
  });
  if (sent.status < 200 || sent.status >= 300) throw new UploadError(`The video upload failed (${sent.status}).`);
  let file: any = JSON.parse(sent.body || '{}')?.file;
  if (!file?.name || !file?.uri) throw new UploadError('Gemini did not confirm the upload.');

  // 3. Gemini processes videos before they can be used.
  onStep?.('Gemini is watching the video…');
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (file.state === 'PROCESSING') {
    if (Date.now() > deadline) {
      deleteVideo(apiKey, file.name);
      throw new UploadError('Gemini took too long to process the video.');
    }
    await new Promise((r) => setTimeout(r, 2000));
    const res = await fetchWithTimeout(`${API}/${file.name}`, { headers: { 'x-goog-api-key': apiKey } }, PAGE_TIMEOUT_MS).catch(
      () => null,
    );
    if (res?.ok) file = await res.json();
  }
  if (file.state && file.state !== 'ACTIVE') {
    deleteVideo(apiKey, file.name);
    throw new UploadError("Gemini couldn't read the video.");
  }
  return { name: file.name, uri: file.uri, mimeType: file.mimeType ?? 'video/mp4' };
}

// Removes the uploaded copy from Google's side. Fire and forget.
export function deleteVideo(apiKey: string, name: string): void {
  fetchWithTimeout(`${API}/${name}`, { method: 'DELETE', headers: { 'x-goog-api-key': apiKey } }, PAGE_TIMEOUT_MS).catch(
    () => {},
  );
}
