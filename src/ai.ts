// Turns a post into a recipe with Google's Gemini API (free tier), over plain HTTPS.
import * as z from 'zod/v4';
import { CATEGORIES, type ParsedLine } from './shopping';

const SwapSchema = z.object({
  ingredient: z.number().int().describe('Index of the ingredient in the ingredients list, counting from 0.'),
  alternatives: z
    .array(
      z.object({
        name: z.string().describe('The replacement with its amount, e.g. "2 tbsp rapeseed oil".'),
        note: z.string().describe('A few words on how the result changes, e.g. "same result, milder taste".'),
      }),
    )
    .describe('1 to 3 alternatives, best first.'),
});

const SWAPS_DESCRIPTION =
  'Alternatives for ingredients a cook might not have or might want to replace (oils, fats, dairy, flours, sugars, ' +
  'acids, herbs, spices, proteins, sauces). Skip ingredients with no sensible swap, like water or salt, and the ' +
  'main ingredient when swapping it would make a different dish.';

const RecipeSchema = z.object({
  isRecipe: z.boolean().describe('False if the post is not about a dish or drink.'),
  title: z.string(),
  servings: z.string().nullable(),
  totalTime: z.string().nullable().describe('For example "30 min". Null if unknown.'),
  ingredients: z.array(z.string()).describe('One per line, with the amount first, e.g. "2 tbsp olive oil".'),
  steps: z.array(z.string()),
  notes: z.string().nullable().describe('Tips or substitutions from the post. Null if none.'),
  swaps: z.array(SwapSchema).describe(SWAPS_DESCRIPTION),
  tags: z
    .array(z.string())
    .describe('3 to 6 short lowercase tags for finding the recipe later: meal type, cuisine, main ingredient, diet, method.'),
  photoFrame: z
    .number()
    .int()
    .nullable()
    .describe(
      'Number of the video still that best shows the finished dish, cooked and ready to eat. Null if no still clearly shows it.',
    ),
  photoTimeSec: z
    .number()
    .nullable()
    .describe('When you got the video: the second that best shows the finished dish. Null without a video, or if it never shows.'),
  filledGaps: z
    .boolean()
    .describe('True if you had to guess amounts, ingredients or steps that the text did not state.'),
});

export type ExtractedRecipe = z.infer<typeof RecipeSchema>;
export type Swap = z.infer<typeof SwapSchema>;

const SWAP_GUIDE = `For swaps, suggest ingredients that give the same or a very close result in this dish, scaled to
the same amount: for frying, oils with a similar smoke point; for baking, swaps that keep the texture. Say honestly
in the note when the result changes (taste, texture, cooking time). Prefer ingredients found in an ordinary supermarket.`;

// The cook uses metric only.
const METRIC_RULES = `Units: the cook uses the metric system only. Give every amount in metric: grams (g) and kilograms (kg)
for weights and solid ingredients measured by volume (butter, flour, sugar, rice, cheese and so on, converted to
their weight), millilitres (ml) and litres (l) for liquids, centimetres (cm) for sizes, and degrees Celsius (°C)
for oven and oil temperatures (add "fan" for fan ovens when the creator says so; a conventional oven at X °F is
(X − 32) × 5/9 °C, rounded to the nearest 5). Never use cups, ounces, fluid ounces, pounds, quarts, pints, sticks
of butter, inches or Fahrenheit. Teaspoons (tsp) and tablespoons (tbsp) are fine for small amounts of spices,
sauces, oils and baking powder. Round converted amounts to sensible kitchen numbers (e.g. 1 cup of flour is
about 125 g, 1 cup of sugar about 200 g, 1 cup of liquid 240 ml, 1 stick of butter 115 g, 1 lb 450 g, 1 oz 28 g).
Counted items stay counted ("2 eggs", "1 onion"). Apply the same units in steps, notes and swaps.`;

const SYSTEM = `You turn a cooking video post (TikTok or Instagram Reel) into a clean recipe card.
You get the post's caption and either the video itself (watch it and listen to it: what's said, what's shown,
and any text on screen) or, when the video couldn't be sent, an automatic transcript of what is said in it.
The caption may be short, full of hashtags and emojis, or written casually. The transcript comes from
speech recognition, so expect misheard words (especially ingredient names and numbers), no speaker labels,
and lyrics from background music; use common sense and the caption to correct them.
When the caption and transcript disagree, prefer the caption for amounts and the transcript for method.
You may also get numbered stills from the video. Use them to check ingredients and steps, and pick the still
that best shows the finished dish (cooked, plated or served) for the recipe's photo. Don't pick a still of raw
ingredients, a half-cooked pan, someone talking, or one that is mostly text or blurry; return null instead.
For tags, use one or two words each, like "dinner", "breakfast", "dessert", "italian", "chicken", "vegetarian",
"air fryer", "one pot" or "quick". Reuse the cook's existing tags when they fit, so their book stays consistent.
Use every source together, and read carefully:
- The caption: often has the full ingredient list and amounts, sometimes after a story or a list of hashtags.
- Text shown in the video or on the photos: creators often put ingredients, amounts, temperatures and times
  on screen as overlays or captions, sometimes only for a second. Read all of it, frame by frame if needed.
- What's said in the video, and what's shown being done (for steps and anything not written down).
- The creator's own comments on the post, when given: a pinned comment often holds the full recipe.
- A recipe page the creator linked to (from the caption, a comment or their bio), when given. First check it
  is the same dish as the video; if it isn't, ignore it completely. If it is, it's usually the most exact source.
When sources disagree, prefer exact written amounts (linked recipe page, on-screen text, caption, creator's
comments) over spoken ones.
Ignore hashtags, promotions and calls to follow or like.
Keep the creator's amounts and steps when they are given. When the caption leaves things out, fill them in
with sensible, standard amounts and steps for that dish, and set filledGaps to true so the cook knows to check.
When you have the video, give photoTimeSec: the second where the finished dish (cooked, plated or served) is
shown most clearly and attractively, for the recipe's photo. Prefer a still moment without big text over it.
Write steps as short, clear instructions.
${METRIC_RULES}
${SWAP_GUIDE}`;

export class RecipeError extends Error {}

type Frame = { base64: string; timeMs?: number; mediaType: string };
export type GeminiVideo = { name: string; uri: string; mimeType: string };

export async function extractRecipe(
  apiKey: string,
  post: {
    url: string;
    caption: string | null;
    transcript: string | null;
    author: string | null;
    frames?: Frame[];
    photoPost?: boolean; // the frames are a slideshow's photos, not stills from a video
    video?: GeminiVideo | null; // the whole video, uploaded to Gemini
    existingTags?: string[];
    creatorComments?: string[]; // the creator's own comments on the post
    linkedRecipe?: { url: string; text: string } | null; // a recipe page the creator linked to
  },
): Promise<ExtractedRecipe> {
  // Keep the request under Gemini's size limit for pictures sent inline.
  const frames: Frame[] = [];
  let budget = MAX_INLINE_CHARS;
  for (const f of post.frames ?? []) {
    if (f.base64.length > budget) break;
    budget -= f.base64.length;
    frames.push(f);
  }
  const parts: Part[] = [
    ...(post.video ? [{ fileData: { mimeType: post.video.mimeType, fileUri: post.video.uri } }] : []),
    ...frames.flatMap((f, i): Part[] => [
      { text: post.photoPost ? `Photo ${i} of the post:` : `Still ${i} (at ${Math.round((f.timeMs ?? 0) / 1000)}s):` },
      { inlineData: { mimeType: f.mediaType, data: f.base64 } },
    ]),
    {
      text: [
        `Link: ${post.url}`,
        `Creator: ${post.author ?? 'unknown'}`,
        `<caption>\n${post.caption ?? '(none)'}\n</caption>`,
        `<transcript>\n${post.transcript ?? '(not available)'}\n</transcript>`,
        ...(post.creatorComments?.length
          ? [`<creator_comments>\n${post.creatorComments.join('\n---\n')}\n</creator_comments>`]
          : []),
        ...(post.linkedRecipe
          ? [`<linked_recipe_page url="${post.linkedRecipe.url}">\n${post.linkedRecipe.text.slice(0, 12000)}\n</linked_recipe_page>`]
          : []),
        post.photoPost
          ? `This is a photo post (a slideshow of ${frames.length} photos, numbered from 0), not a video. ` +
            'The recipe is often written on the photos: read the text on every photo. ' +
            'For photoFrame, pick the photo that best shows the finished dish.'
          : post.video
            ? 'The video is attached: watch and listen to all of it, and read every piece of text shown on screen.'
            : frames.length
              ? `Stills: ${frames.length}, numbered from 0.`
              : 'No stills.',
        `Tags already in the cook's book: ${post.existingTags?.length ? post.existingTags.join(', ') : '(none yet)'}`,
      ].join('\n\n'),
    },
  ];
  const out = await generate(apiKey, SYSTEM, parts, RecipeSchema);
  if (!out.isRecipe) throw new RecipeError("This post doesn't look like a recipe.");
  const photoFrame = out.photoFrame != null && out.photoFrame >= 0 && out.photoFrame < frames.length ? out.photoFrame : null;
  const photoTimeSec = post.video && out.photoTimeSec != null && out.photoTimeSec >= 0 ? out.photoTimeSec : null;
  return { ...out, photoFrame, photoTimeSec, swaps: cleanSwaps(out.swaps, out.ingredients.length) };
}

const SwapsOnly = z.object({ swaps: z.array(SwapSchema).describe(SWAPS_DESCRIPTION) });

// Swaps for a recipe made before swaps existed.
export async function suggestSwaps(
  apiKey: string,
  recipe: { title: string; ingredients: string[]; steps: string[] },
): Promise<Swap[]> {
  const text = [
    `Recipe: ${recipe.title}`,
    `Ingredients (numbered from 0):\n${recipe.ingredients.map((x, i) => `${i}. ${x}`).join('\n')}`,
    `Method:\n${recipe.steps.join('\n')}`,
  ].join('\n\n');
  const out = await generate(
    apiKey,
    `You help a home cook swap ingredients in a recipe.\n${SWAP_GUIDE}\n${METRIC_RULES}`,
    [{ text }],
    SwapsOnly,
  );
  return cleanSwaps(out.swaps, recipe.ingredients.length);
}

const MetricSchema = z.object({
  ingredients: z.array(z.string()).describe('The same ingredients, in the same order, with metric amounts.'),
  steps: z.array(z.string()),
  notes: z.string().nullable(),
  swapNames: z
    .array(z.array(z.string()))
    .describe('For each swap group given, the alternative names with metric amounts, in the same order.'),
});

// Rewrites an existing recipe's amounts in metric. Keeps the ingredient order, so swaps still line up.
export async function convertToMetric(
  apiKey: string,
  recipe: { title: string; ingredients: string[]; steps: string[]; notes: string | null; swaps?: Swap[] },
): Promise<{ ingredients: string[]; steps: string[]; notes: string | null; swaps?: Swap[] }> {
  const swaps = recipe.swaps ?? [];
  const text = JSON.stringify({
    title: recipe.title,
    ingredients: recipe.ingredients,
    steps: recipe.steps,
    notes: recipe.notes,
    swapGroups: swaps.map((s) => s.alternatives.map((a) => a.name)),
  });
  const out = await generate(
    apiKey,
    `You convert a recipe to metric units without changing anything else: same ingredients in the same order, ` +
      `same steps, same wording apart from the units. Leave lines that are already metric or counted as they are.\n${METRIC_RULES}`,
    [{ text }],
    MetricSchema,
  );
  if (out.ingredients.length !== recipe.ingredients.length) {
    throw new RecipeError('Gemini changed the ingredient list while converting. Try again.');
  }
  const converted = swaps.map((s, i) => ({
    ...s,
    alternatives: s.alternatives.map((a, k) => ({ ...a, name: out.swapNames[i]?.[k] ?? a.name })),
  }));
  return { ingredients: out.ingredients, steps: out.steps, notes: out.notes, swaps: recipe.swaps ? converted : undefined };
}

const SHOP_UNITS = ['g', 'ml', 'tsp', 'tbsp', 'clove', 'can', 'jar', 'bunch', 'pinch', 'sprig', 'slice', 'pack', 'handful', 'stick', 'head'] as const;

const ShoppingSchema = z.object({
  items: z
    .array(
      z.object({
        name: z.string(),
        amount: z.number().nullable(),
        unit: z.enum(SHOP_UNITS).nullable(),
        category: z.enum(CATEGORIES),
      }),
    )
    .describe('One item per ingredient line, in the same order.'),
});

// Turns ingredient lines into shopping items with a plain name, so the same thing from different recipes
// can be added together. `knownNames` are the names already on the list, to reuse for the same thing.
export async function shoppingItems(apiKey: string, lines: string[], knownNames: string[]): Promise<ParsedLine[]> {
  const text = [
    `Ingredient lines (numbered from 0):\n${lines.map((l, i) => `${i}. ${l}`).join('\n')}`,
    `Names already on the shopping list: ${knownNames.length ? knownNames.join('; ') : '(none)'}`,
  ].join('\n\n');
  const out = await generate(
    apiKey,
    [
      'You turn recipe ingredient lines into shopping list items. Return exactly one item per line, in the same order.',
      'name: what to buy, lowercase, plural where natural ("chicken thighs", "red onions", "garlic", "plain flour"). ' +
        'Leave out preparation and sizes (diced, chopped, softened, large, boneless). Keep what matters when buying: ' +
        'the cut or variety (chicken thighs vs chicken breasts, red onions vs onions, ground cumin vs cumin seeds). ' +
        'If a name already on the list is the same thing to buy, use that exact name.',
      'amount and unit: the total to buy for that line. Weights in g (1 kg = 1000 g), liquids in ml (1 l = 1000 ml), ' +
        'small amounts in tsp or tbsp as written. "2 x 400 g cans chopped tomatoes" is 800 g. A plain count ("2 onions") ' +
        'has unit null. For a range, use the larger number. No amount given ("salt to taste") means amount null and unit null.',
      'category: the supermarket aisle.',
    ].join('\n'),
    [{ text }],
    ShoppingSchema,
  );
  if (out.items.length !== lines.length) throw new RecipeError('Gemini returned a different number of items.');
  return out.items.map((item, i) => ({
    line: lines[i].trim(),
    name: item.name.trim().toLowerCase() || lines[i].trim(),
    amount: item.amount != null && item.amount > 0 ? item.amount : null,
    unit: item.amount != null ? item.unit : null,
    category: item.category,
  }));
}

// Drops swaps that point at an ingredient that doesn't exist, and merges repeats.
export function cleanSwaps(swaps: Swap[], ingredientCount: number): Swap[] {
  const byIndex = new Map<number, Swap>();
  for (const s of swaps) {
    if (s.ingredient < 0 || s.ingredient >= ingredientCount || !s.alternatives.length) continue;
    const prev = byIndex.get(s.ingredient);
    byIndex.set(s.ingredient, {
      ingredient: s.ingredient,
      alternatives: [...(prev?.alternatives ?? []), ...s.alternatives].slice(0, 3),
    });
  }
  return [...byIndex.values()].sort((a, b) => a.ingredient - b.ingredient);
}

// ---- Gemini ----

type Part =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } }
  | { fileData: { mimeType: string; fileUri: string } };

export const API = 'https://generativelanguage.googleapis.com/v1beta';
// "Latest Flash" alias, so the app keeps working as Google releases new models. If Google ever
// doesn't recognise it, the app asks which models the key can use and picks a Flash one.
const PREFERRED_MODEL = 'gemini-flash-latest';
const MAX_INLINE_CHARS = 14 * 1024 * 1024; // the whole request must stay under about 20 MB
let model = PREFERRED_MODEL;

async function generate<T extends z.ZodType>(apiKey: string, system: string, parts: Part[], schema: T): Promise<z.infer<T>> {
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: toGeminiSchema(z.toJSONSchema(schema)),
      maxOutputTokens: 16384,
      temperature: 0.4,
    },
  });

  let res = await call(apiKey, model, body);
  if (res.status === 404) {
    const other = await pickModel(apiKey);
    if (other && other !== model) {
      model = other;
      res = await call(apiKey, model, body);
    }
  }
  const data: any = await res.json().catch(() => null);
  if (!res.ok) throw new RecipeError(errorMessage(res.status, data));

  if (data?.promptFeedback?.blockReason) throw new RecipeError('Gemini declined to process this post.');
  const candidate = data?.candidates?.[0];
  const text = (candidate?.content?.parts ?? [])
    .map((p: any) => (typeof p?.text === 'string' && !p.thought ? p.text : ''))
    .join('');
  if (candidate?.finishReason === 'SAFETY' || candidate?.finishReason === 'PROHIBITED_CONTENT') {
    throw new RecipeError('Gemini declined to process this post.');
  }
  if (!text) throw new RecipeError('Gemini did not return a recipe. Try again.');

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new RecipeError(
      candidate?.finishReason === 'MAX_TOKENS'
        ? 'Gemini ran out of room writing the recipe. Try again.'
        : 'Gemini returned a recipe the app could not read. Try again.',
    );
  }
  const checked = schema.safeParse(parsed);
  if (!checked.success) throw new RecipeError('Gemini returned an incomplete recipe. Try again.');
  return checked.data;
}

// Android may cut an app off the internet while it's in the background (e.g. after sharing a post and
// going back to Instagram). The app sets this to wait until it's open again; by default it waits briefly.
let waitForNetwork: () => Promise<void> = () => new Promise((r) => setTimeout(r, 3000));
export function setNetworkWaiter(fn: () => Promise<void>): void {
  waitForNetwork = fn;
}

const NETWORK_TRIES = 4;

// Runs a request, and if the phone couldn't reach the server, waits (see above) and tries again.
export async function withNetworkRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt >= NETWORK_TRIES - 1) throw e;
      await waitForNetwork();
    }
  }
}

async function call(apiKey: string, modelId: string, body: string): Promise<Response> {
  let last: unknown;
  for (let attempt = 0; attempt < NETWORK_TRIES; attempt++) {
    if (attempt > 0) await waitForNetwork();
    try {
      const res = await fetch(`${API}/models/${modelId}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body,
      });
      // Overloaded: worth another go after a pause.
      if ((res.status === 503 || res.status === 500) && attempt < NETWORK_TRIES - 1) {
        await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (e) {
      last = e;
    }
  }
  const why = last instanceof Error && last.message ? ` (${last.message})` : '';
  throw new RecipeError(`Could not reach Gemini${why}. It'll try again when you next open the app.`);
}

// Asks which models this key can use, and picks the newest general Flash model.
async function pickModel(apiKey: string): Promise<string | null> {
  try {
    const res = await fetch(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': apiKey } });
    if (!res.ok) return null;
    const data: any = await res.json();
    return chooseFlashModel(data?.models ?? []);
  } catch {
    return null;
  }
}

export function chooseFlashModel(models: { name?: string; supportedGenerationMethods?: string[] }[]): string | null {
  const ids = models
    .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
    .map((m) => (m.name ?? '').replace(/^models\//, ''))
    .filter((id) => /^gemini-[\d.]+-flash(-\d+)?$/.test(id) || id === 'gemini-flash-latest');
  if (ids.includes('gemini-flash-latest')) return 'gemini-flash-latest';
  const version = (id: string) => parseFloat(id.match(/gemini-([\d.]+)/)?.[1] ?? '0');
  return ids.sort((a, b) => version(b) - version(a))[0] ?? null;
}

function errorMessage(status: number, data: any): string {
  const reason: string = data?.error?.status ?? '';
  const message: string = data?.error?.message ?? '';
  if (/api key not valid|API_KEY_INVALID/i.test(message) || status === 401 || (status === 403 && /key/i.test(message))) {
    return 'Your Gemini API key was not accepted. Check it in Settings.';
  }
  if (status === 429 || reason === 'RESOURCE_EXHAUSTED') {
    return "You've reached Gemini's free limit for now. Try again in a minute, or tomorrow if it keeps happening.";
  }
  if (status === 503 || status === 500) return 'Gemini is busy right now. Try again in a minute.';
  if (/location is not supported|FAILED_PRECONDITION/i.test(message + reason)) {
    return "Gemini's free tier isn't available in your country.";
  }
  return `Gemini returned an error (${status})${message ? `: ${message}` : ''}`;
}

// Gemini reads a subset of OpenAPI schemas: no "anyOf", "additionalProperties" or "$schema",
// and optional values are marked "nullable".
export function toGeminiSchema(json: any): any {
  if (Array.isArray(json)) return json.map(toGeminiSchema);
  if (!json || typeof json !== 'object') return json;
  const variants = json.anyOf ?? json.oneOf;
  if (variants) {
    const real = variants.filter((v: any) => v?.type !== 'null');
    const merged = toGeminiSchema({ ...real[0], description: json.description ?? real[0]?.description });
    return real.length < variants.length ? { ...merged, nullable: true } : merged;
  }
  let type = json.type;
  let nullable = false;
  if (Array.isArray(type)) {
    nullable = type.includes('null');
    type = type.find((t: string) => t !== 'null');
  }
  const out: any = {};
  if (type) out.type = type;
  if (nullable) out.nullable = true;
  if (json.description) out.description = json.description;
  if (json.enum) out.enum = json.enum;
  if (json.items) out.items = toGeminiSchema(json.items);
  if (json.properties) {
    out.properties = Object.fromEntries(Object.entries(json.properties).map(([k, v]) => [k, toGeminiSchema(v)]));
    out.propertyOrdering = Object.keys(json.properties);
    if (json.required?.length) out.required = json.required;
  }
  return out;
}
