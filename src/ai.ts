// Turns a post into a recipe with Google's Gemini (free tier, over plain HTTPS) or Anthropic's Claude Haiku
// (paid, through Anthropic's SDK), whichever is chosen in Settings.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import * as z from 'zod/v4';
import { AI_TIMEOUT_MS, fetchWithTimeout, PAGE_TIMEOUT_MS, TimeoutError } from './net';
import type { AI, Provider } from './settings';
import { CATEGORIES, type ParsedLine } from './shopping';

export const CLAUDE_MODEL = 'claude-haiku-5-5';
export const PROVIDER_NAME: Record<Provider, string> = { gemini: 'Gemini', claude: 'Claude' };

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

const SectionSchema = z.object({
  title: z.string().describe('A short heading for this part, e.g. "Mac and cheese sauce", "Chicken marinade", "Coating".'),
  firstIngredient: z.number().int().describe('Number (counting from 0) of the first ingredient in this part.'),
});
export type Section = z.infer<typeof SectionSchema>;

const SECTIONS_DESCRIPTION =
  'When the dish is made of separate parts (e.g. a sauce, a marinade, a coating, a glaze, a topping), one entry per ' +
  'part in order, with the ingredients listed part by part. Empty when the recipe is one part.';

const RecipeSchema = z.object({
  title: z.string(),
  servings: z.string().nullable(),
  totalTime: z.string().nullable().describe('For example "30 min". Null if unknown.'),
  ingredients: z
    .array(z.string())
    .describe('One per line, with the amount first, e.g. "2 tbsp olive oil". Listed part by part when the dish has parts.'),
  sections: z.array(SectionSchema).describe(SECTIONS_DESCRIPTION),
  steps: z.array(z.string()).describe('Short instructions in order, each naming the amounts of the ingredients it uses.'),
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

// A post can hold several separate dishes (e.g. three kinds of loaded fries): one recipe each.
const PostSchema = z.object({
  isRecipe: z.boolean().describe('False if the post is not about a dish or drink.'),
  recipes: z
    .array(RecipeSchema)
    .describe(
      'One recipe per separate dish shown, in the order shown. Usually just one. A dish made of parts (a sauce, a ' +
        'marinade, a topping) is one recipe with sections, not several.',
    ),
});

export type ExtractedRecipe = z.infer<typeof RecipeSchema>;
export const MAX_RECIPES_PER_POST = 12;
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

const STEP_AMOUNTS = `In the steps, give the amount of each ingredient where it is used, so the cook never has to look
back at the ingredient list: "Whisk in 355 ml evaporated milk", not "Whisk in the milk". When an ingredient's total
is split between steps or parts, say how much goes in each time ("Add half the garlic powder (½ tsp)", "Stir in the
remaining 120 ml stock"). Use the same metric amounts as the ingredient list, and keep the steps short.`;

const SYSTEM = `You turn a cooking video post (TikTok or Instagram Reel) into a clean recipe card.
You get the post's caption and either the video itself (watch it and listen to it: what's said, what's shown,
and any text on screen), or frames taken about every second through the whole video together with an automatic
transcript of what is said (look at every frame in order as if watching the video), or, when neither was possible,
a transcript and a few stills.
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
When you have the video file itself, give photoTimeSec: the second where the finished dish (cooked, plated or served) is
shown most clearly and attractively, for the recipe's photo. Prefer a still moment without big text over it.
Write steps as short, clear instructions.
${STEP_AMOUNTS}
Several recipes in one post: when the post shows separate dishes that are each made and eaten on their own (e.g.
"3 ways to load your fries", "5 sauces for the week", "breakfast, lunch and dinner"), return one recipe for each, in
the order shown, each with its own title, servings, ingredients, steps, tags and photo (the still or second where
that dish is shown finished). Make each one complete on its own: when they share a base (the same fries, dough or
marinade), repeat the base's ingredients and steps in every recipe that uses it, so the cook can make any one of them
without reading the others. Give them titles that tell them apart (e.g. "Loaded fries: chilli cheese"). When the post
shows one dish, or one dish with parts (a sauce, a topping, a side made to go with it), return a single recipe.
When the dish has separate parts (a sauce, a marinade, a coating, a glaze...), list the ingredients part by part and
name each part in sections, so an ingredient used in two parts (e.g. garlic powder in the sauce and in the coating)
clearly belongs to each. Within one part, never list the same ingredient twice: combine the amounts.
${METRIC_RULES}
${SWAP_GUIDE}`;

// `retryable`: false when trying again would fail the same way (not a recipe, a key that isn't accepted,
// a used-up limit), so the app doesn't retry it by itself.
export class RecipeError extends Error {
  constructor(
    message: string,
    readonly retryable = true,
  ) {
    super(message);
  }
}

type Frame = { base64: string; timeMs?: number; mediaType: string };
export type GeminiVideo = { name: string; uri: string; mimeType: string };

export async function extractRecipe(
  ai: AI,
  post: {
    url: string;
    caption: string | null;
    transcript: string | null;
    author: string | null;
    frames?: Frame[];
    photoPost?: boolean; // the frames are a slideshow's photos, not stills from a video
    video?: GeminiVideo | null; // the whole video, uploaded to Gemini
    watchedFrames?: boolean; // the frames run through the whole video, about one a second (for Claude)
    existingTags?: string[];
    creatorComments?: string[]; // the creator's own comments on the post
    linkedRecipe?: { url: string; text: string } | null; // a recipe page the creator linked to
    origin?: 'page' | 'photos'; // a recipe website shared directly, or photos the cook took; missing: a Reel
  },
): Promise<ExtractedRecipe[]> {
  if (post.video && ai.provider !== 'gemini') throw new RecipeError('Only Gemini can take the video file itself.');
  // Keep the request under the size limit for pictures sent with it.
  const frames: Frame[] = [];
  let budget = ai.provider === 'gemini' ? MAX_INLINE_CHARS : MAX_CLAUDE_CHARS;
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
        post.origin === 'page'
          ? 'This is a recipe website shared directly, not a video: the recipe is in linked_recipe_page.'
          : post.origin === 'photos'
          ? `These are ${frames.length} photos the cook took of a recipe (a cookbook page, a recipe card or a ` +
            'screenshot), numbered from 0. Read all the text on every photo; the recipe may run across several. ' +
            'For photoFrame, pick a photo that shows the finished dish, or null if none does.'
          : post.photoPost
          ? `This is a photo post (a slideshow of ${frames.length} photos, numbered from 0), not a video. ` +
            'The recipe is often written on the photos: read the text on every photo. ' +
            'For photoFrame, pick the photo that best shows the finished dish.'
          : post.video
            ? 'The video is attached: watch and listen to all of it, and read every piece of text shown on screen.'
            : post.watchedFrames && frames.length
              ? `The ${frames.length} frames above (numbered from 0) were taken about every ` +
                `${frameSpacing(frames)} seconds through the whole video, in order, so together they show all of it. ` +
                'Go through them in order like watching the video: read every piece of text shown on screen (overlays ' +
                'often show ingredients, amounts, temperatures and times, sometimes in only one or two frames), and ' +
                "follow what's done. The transcript is what's said. For photoFrame, pick the frame that best shows the " +
                'finished dish.'
              : frames.length
              ? `Stills: ${frames.length}, numbered from 0.`
              : 'No stills.',
        `Tags already in the cook's book: ${post.existingTags?.length ? post.existingTags.join(', ') : '(none yet)'}`,
      ].join('\n\n'),
    },
  ];
  const post_ = await generate(ai, SYSTEM, parts, PostSchema, 'medium');
  const recipes = post_.recipes.filter((r) => r.title?.trim() && r.ingredients.length + r.steps.length > 0);
  if (!post_.isRecipe || !recipes.length) throw new RecipeError("This post doesn't look like a recipe.", false);
  return recipes.slice(0, MAX_RECIPES_PER_POST).map((out) => ({
    ...out,
    photoFrame: out.photoFrame != null && out.photoFrame >= 0 && out.photoFrame < frames.length ? out.photoFrame : null,
    photoTimeSec: post.video && out.photoTimeSec != null && out.photoTimeSec >= 0 ? out.photoTimeSec : null,
    swaps: cleanSwaps(out.swaps, out.ingredients.length),
    sections: cleanSections(out.sections, out.ingredients.length),
  }));
}

const StepsOnly = z.object({
  steps: z.array(z.string()).describe('The same steps, in the same order and the same number, with amounts added.'),
});

// Adds the amounts to the steps of a recipe made before steps had them ("Add the milk" -> "Add 240 ml milk").
// Keeps the number and order of steps.
export async function addAmountsToSteps(
  ai: AI,
  recipe: { title: string; ingredients: string[]; steps: string[]; sections?: Section[] },
): Promise<string[]> {
  const ingredientLines = recipe.ingredients.map((x, i) => {
    const part = recipe.sections?.find((s) => s.firstIngredient === i);
    return `${part ? `[${part.title}]\n` : ''}- ${x}`;
  });
  const text = [
    `Recipe: ${recipe.title}`,
    `Ingredients:\n${ingredientLines.join('\n')}`,
    `Steps (numbered from 1):\n${recipe.steps.map((x, i) => `${i + 1}. ${x}`).join('\n')}`,
  ].join('\n\n');
  const out = await generate(
    ai,
    'You add ingredient amounts to a recipe\'s steps. Return the same steps, in the same order and the same number, ' +
      'with the same wording apart from the amounts. Only use amounts from the ingredient list; when an ingredient ' +
      `appears in several parts, use the amount from the part the step is about.\n${STEP_AMOUNTS}\n${METRIC_RULES}`,
    [{ text }],
    StepsOnly,
  );
  if (out.steps.length !== recipe.steps.length) {
    throw new RecipeError(`${PROVIDER_NAME[ai.provider]} changed the number of steps. Try again.`);
  }
  return out.steps;
}

const SectionsOnly = z.object({ sections: z.array(SectionSchema).describe(SECTIONS_DESCRIPTION) });

// Parts for a recipe made before the app grouped ingredients (only asked for recipes with repeated ingredients).
export async function findSections(
  ai: AI,
  recipe: { title: string; ingredients: string[]; steps: string[] },
): Promise<Section[]> {
  const text = [
    `Recipe: ${recipe.title}`,
    `Ingredients (numbered from 0, in order):\n${recipe.ingredients.map((x, i) => `${i}. ${x}`).join('\n')}`,
    `Method:\n${recipe.steps.join('\n')}`,
  ].join('\n\n');
  const out = await generate(
    ai,
    'You find the separate parts of a recipe (e.g. a sauce, a marinade, a coating, a glaze, a topping) from its ' +
      'ingredient list, which is already in order part by part, and its method. Give each part a short heading and ' +
      'the number of its first ingredient. If the ingredients are not grouped by part, or the recipe is one part, ' +
      'return no sections.',
    [{ text }],
    SectionsOnly,
  );
  return cleanSections(out.sections, recipe.ingredients.length);
}

// Keeps parts that point at real ingredients, in order. A single part covering everything isn't worth a heading.
export function cleanSections(sections: Section[], ingredientCount: number): Section[] {
  const seen = new Set<number>();
  const ok = sections
    .filter((s) => s.title.trim() && s.firstIngredient >= 0 && s.firstIngredient < ingredientCount)
    .sort((a, b) => a.firstIngredient - b.firstIngredient)
    .filter((s) => !seen.has(s.firstIngredient) && seen.add(s.firstIngredient))
    .map((s) => ({ title: s.title.trim(), firstIngredient: s.firstIngredient }));
  return ok.length >= 2 ? ok : [];
}

const SwapsOnly = z.object({ swaps: z.array(SwapSchema).describe(SWAPS_DESCRIPTION) });

// Swaps for a recipe made before swaps existed.
export async function suggestSwaps(
  ai: AI,
  recipe: { title: string; ingredients: string[]; steps: string[] },
): Promise<Swap[]> {
  const text = [
    `Recipe: ${recipe.title}`,
    `Ingredients (numbered from 0):\n${recipe.ingredients.map((x, i) => `${i}. ${x}`).join('\n')}`,
    `Method:\n${recipe.steps.join('\n')}`,
  ].join('\n\n');
  const out = await generate(
    ai,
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
  ai: AI,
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
    ai,
    `You convert a recipe to metric units without changing anything else: same ingredients in the same order, ` +
      `same steps, same wording apart from the units. Leave lines that are already metric or counted as they are.\n${METRIC_RULES}`,
    [{ text }],
    MetricSchema,
  );
  if (out.ingredients.length !== recipe.ingredients.length) {
    throw new RecipeError(`${PROVIDER_NAME[ai.provider]} changed the ingredient list while converting. Try again.`);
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
export async function shoppingItems(ai: AI, lines: string[], knownNames: string[]): Promise<ParsedLine[]> {
  const text = [
    `Ingredient lines (numbered from 0):\n${lines.map((l, i) => `${i}. ${l}`).join('\n')}`,
    `Names already on the shopping list: ${knownNames.length ? knownNames.join('; ') : '(none)'}`,
  ].join('\n\n');
  const out = await generate(
    ai,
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
  if (out.items.length !== lines.length) throw new RecipeError('The AI returned a different number of items.');
  return out.items.map((item, i) => ({
    line: lines[i].trim(),
    name: item.name.trim().toLowerCase() || lines[i].trim(),
    amount: item.amount != null && item.amount > 0 ? item.amount : null,
    unit: item.amount != null ? item.unit : null,
    category: item.category,
  }));
}

// Roughly how many seconds apart the frames are.
function frameSpacing(frames: Frame[]): number {
  const times = frames.map((f) => f.timeMs ?? 0);
  if (times.length < 2) return 1;
  const gap = (times[times.length - 1] - times[0]) / (times.length - 1) / 1000;
  return Math.max(1, Math.round(gap * 10) / 10);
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
const MAX_CLAUDE_CHARS = 24 * 1024 * 1024; // Claude's request limit is 32 MB
let model = PREFERRED_MODEL;

type Effort = 'low' | 'medium';

async function generate<T extends z.ZodType>(
  ai: AI,
  system: string,
  parts: Part[],
  schema: T,
  effort: Effort = 'low',
): Promise<z.infer<T>> {
  return ai.provider === 'claude'
    ? generateClaude(ai.key, system, parts, schema, effort)
    : generateGemini(ai.key, system, parts, schema);
}

// Tries each AI in turn (the order chosen in Settings) until one works.
export async function withEachAI<T>(ais: AI[], fn: (ai: AI) => Promise<T>): Promise<T> {
  if (!ais.length) throw new RecipeError('Add an AI key in Settings first.', false);
  let last: unknown;
  for (const ai of ais) {
    try {
      return await fn(ai);
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

// ---------- Claude (Haiku) ----------

async function generateClaude<T extends z.ZodType>(
  apiKey: string,
  system: string,
  parts: Part[],
  schema: T,
  effort: Effort,
): Promise<z.infer<T>> {
  const content: Anthropic.ContentBlockParam[] = parts.map((p): Anthropic.ContentBlockParam => {
    if ('text' in p) return { type: 'text', text: p.text };
    if ('inlineData' in p) {
      return {
        type: 'image',
        source: {
          type: 'base64',
          media_type: p.inlineData.mimeType as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp',
          data: p.inlineData.data,
        },
      };
    }
    throw new RecipeError("Claude can't take a video file.");
  });
  // Only the key from Settings (never a token from elsewhere), and a long timeout for videos with many frames.
  const client = new Anthropic({ apiKey, authToken: null, timeout: 5 * 60 * 1000 });
  let response;
  try {
    response = await withNetworkRetry(
      () =>
        client.messages.parse({
          model: CLAUDE_MODEL,
          max_tokens: 16000,
          system,
          messages: [{ role: 'user', content }],
          output_config: { effort, format: zodOutputFormat(schema) },
        }),
      (e) => e instanceof Anthropic.APIConnectionError,
    );
  } catch (e) {
    throw claudeError(e);
  }
  if (response.stop_reason === 'refusal') throw new RecipeError('Claude declined to process this post.', false);
  if (response.stop_reason === 'max_tokens') throw new RecipeError('Claude ran out of room writing the recipe. Try again.');
  if (response.parsed_output == null) throw new RecipeError('Claude did not return a recipe. Try again.');
  return response.parsed_output as z.infer<T>;
}

function claudeError(e: unknown): RecipeError {
  if (e instanceof RecipeError) return e;
  if (e instanceof Anthropic.AuthenticationError) return new RecipeError('Your Claude API key was not accepted. Check it in Settings.', false);
  if (e instanceof Anthropic.PermissionDeniedError) return new RecipeError("Your Claude API key isn't allowed to use Claude Haiku.", false);
  if (e instanceof Anthropic.RateLimitError) return new RecipeError('Claude is getting too many requests. Try again in a minute.');
  if (e instanceof Anthropic.APIConnectionError) {
    return new RecipeError("Could not reach Claude. It'll try again when you next open the app.");
  }
  if (e instanceof Anthropic.InternalServerError) return new RecipeError('Claude is busy right now. Try again in a minute.');
  if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message)) {
    return new RecipeError('Your Claude credit has run out. Add more at platform.claude.com.', false);
  }
  if (e instanceof Anthropic.APIError) return new RecipeError(`Claude returned an error (${e.status}): ${e.message}`);
  if (e instanceof Anthropic.AnthropicError) return new RecipeError('Claude returned a recipe the app could not read. Try again.');
  return new RecipeError('Something went wrong asking Claude.');
}

// ---------- Gemini ----------

async function generateGemini<T extends z.ZodType>(apiKey: string, system: string, parts: Part[], schema: T): Promise<z.infer<T>> {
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
  if (!res.ok) throw geminiError(res.status, data);

  if (data?.promptFeedback?.blockReason) throw new RecipeError('Gemini declined to process this post.', false);
  const candidate = data?.candidates?.[0];
  const text = (candidate?.content?.parts ?? [])
    .map((p: any) => (typeof p?.text === 'string' && !p.thought ? p.text : ''))
    .join('');
  if (candidate?.finishReason === 'SAFETY' || candidate?.finishReason === 'PROHIBITED_CONTENT') {
    throw new RecipeError('Gemini declined to process this post.', false);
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
export async function withNetworkRetry<T>(fn: () => Promise<T>, isNetworkError: (e: unknown) => boolean = () => true): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt >= NETWORK_TRIES - 1 || !isNetworkError(e)) throw e;
      await waitForNetwork();
    }
  }
}

async function call(apiKey: string, modelId: string, body: string): Promise<Response> {
  let last: unknown;
  for (let attempt = 0; attempt < NETWORK_TRIES; attempt++) {
    if (attempt > 0) await waitForNetwork();
    try {
      const res = await fetchWithTimeout(
        `${API}/models/${modelId}:generateContent`,
        { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body },
        AI_TIMEOUT_MS,
      );
      // Overloaded: worth another go after a pause.
      if ((res.status === 503 || res.status === 500) && attempt < NETWORK_TRIES - 1) {
        await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (e) {
      // A request that ran out of time isn't sent again straight away: it would likely take as long.
      if (e instanceof TimeoutError) throw new RecipeError("Gemini took too long to answer. It'll try again later.");
      last = e;
    }
  }
  const why = last instanceof Error && last.message ? ` (${last.message})` : '';
  throw new RecipeError(`Could not reach Gemini${why}. It'll try again when you next open the app.`);
}

// Asks which models this key can use, and picks the newest general Flash model.
async function pickModel(apiKey: string): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': apiKey } }, PAGE_TIMEOUT_MS);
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

function geminiError(status: number, data: any): RecipeError {
  const reason: string = data?.error?.status ?? '';
  const message: string = data?.error?.message ?? '';
  if (/api key not valid|API_KEY_INVALID/i.test(message) || status === 401 || (status === 403 && /key/i.test(message))) {
    return new RecipeError('Your Gemini API key was not accepted. Check it in Settings.', false);
  }
  if (status === 429 || reason === 'RESOURCE_EXHAUSTED') {
    return new RecipeError(
      "You've reached Gemini's free limit for now. Try again in a minute, or tomorrow if it keeps happening.",
      false,
    );
  }
  if (status === 503 || status === 500) return new RecipeError('Gemini is busy right now. Try again in a minute.');
  if (/location is not supported|FAILED_PRECONDITION/i.test(message + reason)) {
    return new RecipeError("Gemini's free tier isn't available in your country.", false);
  }
  return new RecipeError(`Gemini returned an error (${status})${message ? `: ${message}` : ''}`);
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
