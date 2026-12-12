// Extra places a creator puts the recipe: their own comments (often a pinned "full recipe" comment),
// and links in the caption, comments or bio (a blog post, or a link-in-bio page that lists it).
// All best effort: anything that fails is skipped, and the whole search is time-limited.
import {
  creatorComments,
  findUrls,
  hubLinks,
  isLinkHub,
  matchScore,
  pageText,
  parseRecipeJsonLd,
  parseTikTokBioLinks,
  parseTikTokComments,
  type LinkedRecipe,
} from './extraPage';
import { fetchWithTimeout as fetchLimited } from './net';
import { BROWSER_UA, runInHiddenPage } from './pageBridge';

export type Extras = { creatorComments: string[]; linkedRecipe: LinkedRecipe | null };

const FETCH_TIMEOUT_MS = 8000;
const TOTAL_TIMEOUT_MS = 45000;
const MAX_PAGES = 6;

export async function gatherExtras(input: {
  url: string;
  source: string;
  caption?: string | null;
  title?: string | null;
  // Already known for Instagram (from the login): the creator's comments and bio links.
  comments?: string[];
  bioLinks?: string[];
}): Promise<Extras> {
  const work = (async (): Promise<Extras> => {
    let comments = input.comments ?? [];
    let bioLinks = input.bioLinks ?? [];
    if (input.source === 'TikTok') {
      const page = await resolve(input.url);
      const handle = page.match(/tiktok\.com\/@([^/?#]+)/i)?.[1] ?? null;
      const id = page.match(/\/(?:video|photo)\/(\d+)/)?.[1] ?? null;
      const [c, b] = await Promise.all([
        id && handle ? tiktokComments(page, id, handle).catch(() => []) : [],
        handle ? tiktokBioLinks(handle).catch(() => []) : [],
      ]);
      comments = c;
      bioLinks = b;
    }
    const hint = [input.title, input.caption, ...comments].filter(Boolean).join(' ');
    // Most specific first: links in the caption and comments point at this recipe; bio links are general.
    const candidates = [...findUrls(input.caption ?? ''), ...comments.flatMap(findUrls), ...bioLinks];
    const linkedRecipe = await findLinkedRecipe([...new Set(candidates)], hint);
    return { creatorComments: comments, linkedRecipe };
  })();
  const timeout = new Promise<Extras>((r) => setTimeout(() => r({ creatorComments: [], linkedRecipe: null }), TOTAL_TIMEOUT_MS));
  return Promise.race([work.catch(() => ({ creatorComments: [], linkedRecipe: null })), timeout]);
}

// Short links (vm.tiktok.com/...) -> the full post address.
async function resolve(url: string): Promise<string> {
  try {
    const res = await fetchWithTimeout(url);
    return res.url || url;
  } catch {
    return url;
  }
}

// TikTok only answers comment requests made by its own page, so ask from inside it.
async function tiktokComments(pageUrl: string, id: string, handle: string): Promise<string[]> {
  const script = `(function () {
  function ask() {
    var x = new XMLHttpRequest();
    x.open('GET', '/api/comment/list/?aid=1988&aweme_id=${id}&count=50&cursor=0');
    x.withCredentials = true;
    x.onload = function () { window.ReactNativeWebView.postMessage(JSON.stringify({ status: x.status, body: x.responseText })); };
    x.onerror = function () { window.ReactNativeWebView.postMessage(JSON.stringify({ error: 'network' })); };
    x.send();
  }
  // Give the page's own scripts a moment to start (they add what TikTok checks for).
  setTimeout(ask, 3000);
})();
true;`;
  const raw = await runInHiddenPage(pageUrl, script, 25000);
  const msg = JSON.parse(raw);
  if (msg.error || !msg.body) return [];
  return creatorComments(parseTikTokComments(msg.body), handle);
}

async function tiktokBioLinks(handle: string): Promise<string[]> {
  const res = await fetchWithTimeout(`https://www.tiktok.com/@${handle}`);
  return res.ok ? parseTikTokBioLinks(await res.text()) : [];
}

// A recipe site's page, for a link shared straight to the app: its recipe card, or else its text.
export async function readRecipePage(url: string): Promise<LinkedRecipe | null> {
  try {
    const res = await fetchWithTimeout(url);
    if (!res.ok) return null;
    const finalUrl = res.url || url;
    const html = await res.text();
    const text = parseRecipeJsonLd(html) ?? pageText(html);
    return text ? { url: finalUrl, text } : null;
  } catch {
    return null;
  }
}

// Follows links until one leads to this recipe. Link-in-bio pages and blog home pages are searched for the
// link whose title best matches the recipe.
export async function findLinkedRecipe(urls: string[], hint: string): Promise<LinkedRecipe | null> {
  let pages = 0;
  const visit = async (url: string, depth: number): Promise<LinkedRecipe | null> => {
    if (pages >= MAX_PAGES) return null;
    pages += 1;
    let html: string;
    let finalUrl = url;
    try {
      const res = await fetchWithTimeout(url);
      if (!res.ok || !/html/i.test(res.headers.get('content-type') ?? 'text/html')) return null;
      finalUrl = res.url || url;
      html = await res.text();
    } catch {
      return null;
    }
    const card = parseRecipeJsonLd(html);
    if (card) return { url: finalUrl, text: card };
    if (depth > 0) {
      // Not a recipe itself: look for the link to this recipe on it.
      const hub = isLinkHub(finalUrl);
      const links = hubLinks(html, finalUrl, !hub)
        .map((l) => ({ l, score: matchScore(l, hint) }))
        .filter((x) => x.score >= (hub ? 1 : 2))
        .sort((a, b) => b.score - a.score)
        .slice(0, 2);
      for (const { l } of links) {
        const found = await visit(l.url, depth - 1);
        if (found) return found;
      }
    }
    // A recipe page without a recipe card: use its text, if it's clearly about this dish.
    const text = pageText(html);
    if (text && matchScore({ url: finalUrl, label: text.slice(0, 600) }, hint) >= 2) return { url: finalUrl, text };
    return null;
  };
  for (const url of urls.slice(0, 4)) {
    const found = await visit(url, 1);
    if (found) return found;
  }
  return null;
}

function fetchWithTimeout(url: string): Promise<Response> {
  return fetchLimited(url, { headers: { 'User-Agent': BROWSER_UA } }, FETCH_TIMEOUT_MS);
}
