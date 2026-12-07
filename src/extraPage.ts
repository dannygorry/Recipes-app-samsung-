// Reads recipe-related things out of web pages and API responses: recipe cards on blogs,
// link-in-bio pages, and creators' comments. Pure functions, so they can be tested off the phone.

export type LinkedRecipe = { url: string; text: string };

// Every web link in a piece of text (captions, comments, bios).
export function findUrls(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? [];
  // Bare domains like "myblog.com/pasta" are common in captions too.
  const bare = text.match(/\b(?:www\.)?[a-z0-9-]+\.(?:com|co\.uk|net|org|blog|recipes|kitchen|food|io|me)\/[^\s<>"')\]]*/gi) ?? [];
  const all = [...found, ...bare.map((u) => `https://${u.replace(/^https?:\/\//, '')}`)];
  return [...new Set(all.map((u) => u.replace(/[.,!?;:]+$/, '')))].filter((u) => !isSocialPost(u));
}

// Links back to TikTok / Instagram themselves don't lead to recipes.
function isSocialPost(url: string): boolean {
  return /(?:tiktok\.com|instagram\.com|facebook\.com|youtube\.com|youtu\.be|x\.com|twitter\.com|pinterest\.)/i.test(url);
}

// Link-in-bio services: their pages are lists of links, one of which may be this recipe.
export function isLinkHub(url: string): boolean {
  return /(?:linktr\.ee|beacons\.ai|stan\.store|lnk\.bio|linkin\.bio|campsite\.bio|bio\.link|taplink\.|hoo\.be|msha\.ke|linkpop\.com|snipfeed\.co|koji\.to|withkoji\.com|carrd\.co|flow\.page|direct\.me|later\.com\/linkin|shor\.by|tap\.bio)/i.test(
    url,
  );
}

// The schema.org Recipe that most recipe sites embed, as plain text. Null if the page has none.
export function parseRecipeJsonLd(html: string): string | null {
  const blocks = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const [, raw] of blocks) {
    let data: unknown;
    try {
      data = JSON.parse(raw.trim());
    } catch {
      continue;
    }
    const recipe = findRecipe(data);
    if (recipe) return recipeText(recipe);
  }
  return null;
}

function findRecipe(node: any): any {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findRecipe(n);
      if (r) return r;
    }
    return null;
  }
  const type = node['@type'];
  if (type === 'Recipe' || (Array.isArray(type) && type.includes('Recipe'))) return node;
  return findRecipe(node['@graph']) ?? findRecipe(node.mainEntity);
}

function recipeText(r: any): string | null {
  const ingredients: string[] = (r.recipeIngredient ?? r.ingredients ?? []).map(String).map(clean).filter(Boolean);
  const steps = flattenInstructions(r.recipeInstructions);
  if (!ingredients.length && !steps.length) return null;
  const lines = [
    r.name ? `Recipe: ${clean(String(r.name))}` : '',
    r.recipeYield ? `Makes: ${clean(String(Array.isArray(r.recipeYield) ? r.recipeYield[0] : r.recipeYield))}` : '',
    r.totalTime ? `Total time: ${isoDuration(String(r.totalTime))}` : '',
    'Ingredients:',
    ...ingredients.map((i) => `- ${i}`),
    'Method:',
    ...steps.map((s, i) => `${i + 1}. ${s}`),
  ];
  return lines.filter(Boolean).join('\n');
}

function flattenInstructions(x: any): string[] {
  if (!x) return [];
  if (typeof x === 'string') return clean(x).split(/\n+|(?<=\.)\s+(?=\d+\.\s)/).map(clean).filter(Boolean);
  if (Array.isArray(x)) return x.flatMap(flattenInstructions);
  if (x.itemListElement) return flattenInstructions(x.itemListElement);
  if (x.text) return [clean(String(x.text))];
  if (x.name) return [clean(String(x.name))];
  return [];
}

// "PT1H15M" -> "1 h 15 min"
function isoDuration(d: string): string {
  const m = d.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i);
  if (!m) return d;
  const [, days, h, min] = m;
  return [days && `${days} d`, h && `${h} h`, min && `${min} min`].filter(Boolean).join(' ') || d;
}

// A page's readable text, for recipe pages without a recipe card. Null if it doesn't look like a recipe.
export function pageText(html: string, max = 8000): string | null {
  const body = html
    .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|li|h\d|div)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  const text = decode(body)
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
  if (!/ingredients?/i.test(text)) return null;
  // Start near the ingredients, where the recipe usually is.
  const at = Math.max(0, text.search(/ingredients?/i) - 400);
  return text.slice(at, at + max);
}

// The links on a link-in-bio page, with their labels.
// `sameHostToo`: also keep links within the same site (for a blog's home page).
export function hubLinks(html: string, baseUrl: string, sameHostToo = false): { url: string; label: string }[] {
  const out: { url: string; label: string }[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let url: string;
    try {
      url = new URL(decode(m[1]), baseUrl).toString();
    } catch {
      continue;
    }
    if (!/^https?:/i.test(url) || isSocialPost(url) || (!sameHostToo && sameHost(url, baseUrl))) continue;
    out.push({ url, label: clean(decode(m[2].replace(/<[^>]+>/g, ' '))) });
  }
  // Some hubs (e.g. Linktree) only list links in their page data.
  for (const m of html.matchAll(/"url"\s*:\s*"(https?:[^"]+)"[^{}]*?"title"\s*:\s*"([^"]*)"/g)) {
    const url = m[1].replace(/\\\//g, '/');
    if (!isSocialPost(url) && (sameHostToo || !sameHost(url, baseUrl))) out.push({ url, label: m[2] });
  }
  for (const m of html.matchAll(/"title"\s*:\s*"([^"]*)"[^{}]*?"url"\s*:\s*"(https?:[^"]+)"/g)) {
    const url = m[2].replace(/\\\//g, '/');
    if (!isSocialPost(url) && (sameHostToo || !sameHost(url, baseUrl))) out.push({ url, label: m[1] });
  }
  const seen = new Set<string>([baseUrl]);
  return out.filter((l) => !seen.has(l.url) && seen.add(l.url));
}

function sameHost(a: string, b: string): boolean {
  try {
    return new URL(a).host === new URL(b).host;
  } catch {
    return false;
  }
}

// How well a link matches this recipe, from words in the caption / title. 0 = no match.
export function matchScore(link: { url: string; label: string }, hint: string): number {
  const words = new Set(
    hint
      .toLowerCase()
      .replace(/#\w+/g, ' ')
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 3 && !STOP.has(w)),
  );
  const target = `${link.label} ${decodeURIComponent(link.url)}`.toLowerCase();
  let score = 0;
  for (const w of words) if (target.includes(w)) score += 1;
  if (/recipe/i.test(target)) score += 0.5;
  return score;
}

const STOP = new Set([
  'this', 'that', 'with', 'from', 'your', 'have', 'just', 'make', 'made', 'easy', 'best', 'link', 'recipe',
  'recipes', 'full', 'here', 'bio', 'comment', 'comments', 'follow', 'like', 'save', 'these', 'they', 'what',
  'when', 'will', 'into', 'only', 'minutes', 'quick',
]);

// ---- Creators' own comments ----

export type Comment = { author: string; text: string; pinned?: boolean };

// TikTok's /api/comment/list response.
export function parseTikTokComments(body: string): Comment[] {
  try {
    const data = JSON.parse(body);
    return (data?.comments ?? []).map((c: any) => ({
      author: String(c?.user?.unique_id ?? c?.user?.uniqueId ?? ''),
      text: String(c?.text ?? c?.share_info?.desc ?? ''),
      pinned: !!(c?.stick_position || c?.is_comment_pinned),
    }));
  } catch {
    return [];
  }
}

// Instagram's /api/v1/media/{id}/comments/ response.
export function parseInstagramComments(body: string): Comment[] {
  try {
    const data = JSON.parse(body);
    return (data?.comments ?? []).map((c: any) => ({
      author: String(c?.user?.username ?? ''),
      text: String(c?.text ?? ''),
      pinned: !!c?.is_pinned || !!c?.pinned,
    }));
  } catch {
    return [];
  }
}

// The creator's own comments, pinned first. Other people's comments are left out: they're opinions, not the recipe.
export function creatorComments(comments: Comment[], creator: string | null | undefined): string[] {
  const who = (creator ?? '').replace(/^@/, '').toLowerCase();
  if (!who) return [];
  return comments
    .filter((c) => c.author.toLowerCase() === who && c.text.trim())
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
    .map((c) => c.text.trim())
    .slice(0, 5);
}

// The bio link(s) on a TikTok profile page.
export function parseTikTokBioLinks(html: string): string[] {
  const json = html.match(/<script[^>]+id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!json) return [];
  try {
    const user = JSON.parse(json)?.__DEFAULT_SCOPE__?.['webapp.user-detail']?.userInfo?.user;
    const links = [user?.bioLink?.link, ...findUrls(String(user?.signature ?? ''))].filter(
      (u): u is string => typeof u === 'string' && !!u,
    );
    return links.map((u) => (/^https?:/i.test(u) ? u : `https://${u}`));
  } catch {
    return [];
  }
}

// The bio link(s) in Instagram's /api/v1/users/{id}/info/ response.
export function parseInstagramBioLinks(body: string): string[] {
  try {
    const user = JSON.parse(body)?.user;
    const links = [
      user?.external_url,
      ...(user?.bio_links ?? []).map((l: any) => l?.url),
      ...findUrls(String(user?.biography ?? '')),
    ];
    return [...new Set(links.filter((u: unknown): u is string => typeof u === 'string' && !!u))];
  } catch {
    return [];
  }
}

function clean(s: string): string {
  return decode(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function decode(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
