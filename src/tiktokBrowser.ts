// Reads a TikTok post from inside TikTok's own web page, in the hidden in-app browser.
// Used when the page downloaded directly doesn't include the post, which is common for photo posts
// (slideshows): TikTok's page then loads the post with its own scripts, which only run in a browser.
import { runInHiddenPage } from './pageBridge';
import { parseTikTokItem, type TikTokPost } from './videoPage';

// TikTok's full (computer) site shows slideshows; its phone site often just says to open the app.
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';

const SCRIPT = `(function () {
  var sent = false;
  function send(o) { if (sent) return; sent = true; window.ReactNativeWebView.postMessage(JSON.stringify(o)); }
  function hasMedia(item) {
    return !!item && ((item.imagePost && item.imagePost.images && item.imagePost.images.length) ||
      (item.video && (item.video.playAddr || item.video.downloadAddr)));
  }
  function fromPage() {
    try {
      var el = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');
      var data = el ? JSON.parse(el.textContent) : window.__UNIVERSAL_DATA_FOR_REHYDRATION__;
      var s = (data && data.__DEFAULT_SCOPE__) || {};
      var d = s['webapp.video-detail'] || s['webapp.photo-detail'] || s['webapp.reflow.video.detail'];
      return (d && d.itemInfo && d.itemInfo.itemStruct) || null;
    } catch (e) { return null; }
  }
  function pictures() {
    var seen = {}, out = [];
    var imgs = document.querySelectorAll('img');
    for (var i = 0; i < imgs.length; i++) {
      var src = imgs[i].currentSrc || imgs[i].src || '';
      if (/photomode/i.test(src) && !seen[src]) { seen[src] = 1; out.push(src); }
    }
    return out;
  }
  function meta(name) {
    var m = document.querySelector('meta[property="' + name + '"], meta[name="' + name + '"]');
    return m ? m.getAttribute('content') : null;
  }
  function giveUp() {
    var item = fromPage();
    send({ item: item, pictures: pictures(), caption: meta('og:description') || meta('description'), url: location.href });
  }
  var askedApi = false;
  function attempt(n) {
    var item = fromPage();
    if (hasMedia(item)) return send({ item: item, url: location.href });
    var id = (location.href.match(/\\/(?:video|photo)\\/(\\d+)/) || [])[1];
    if (id && !askedApi) {
      askedApi = true;
      // The page's own scripts add what TikTok checks for to requests made from the page.
      var x = new XMLHttpRequest();
      x.open('GET', '/api/item/detail/?aid=1988&itemId=' + id);
      x.withCredentials = true;
      x.onload = function () {
        try {
          var it = JSON.parse(x.responseText).itemInfo.itemStruct;
          if (hasMedia(it)) return send({ item: it, url: location.href });
        } catch (e) {}
        later(n);
      };
      x.onerror = function () { later(n); };
      x.send();
      return;
    }
    later(n);
  }
  function later(n) { if (n < 6) setTimeout(function () { attempt(n + 1); }, 1500); else giveUp(); }
  setTimeout(function () { attempt(0); }, 2500);
})();
true;`;

const cache = new Map<string, Promise<TikTokPost>>();

// The post's pictures (or video), caption and creator. Loaded at most once per link while the app is open.
export function readTikTokInBrowser(url: string): Promise<TikTokPost> {
  let job = cache.get(url);
  if (!job) {
    job = (async () => {
      const raw = await runInHiddenPage(url, SCRIPT, 30000, DESKTOP_UA);
      const msg = JSON.parse(raw);
      const post = parseTikTokItem(msg.item);
      if (!post.imageUrls.length && !post.videoUrl && Array.isArray(msg.pictures)) {
        post.imageUrls = msg.pictures.filter((u: unknown) => typeof u === 'string' && /^https?:/.test(u));
      }
      if (!post.caption && typeof msg.caption === 'string' && msg.caption.trim()) post.caption = msg.caption.trim();
      return post;
    })();
    cache.set(url, job);
    job.catch(() => cache.delete(url)); // let a later retry load it again
    setTimeout(() => cache.delete(url), 10 * 60 * 1000);
  }
  return job;
}

