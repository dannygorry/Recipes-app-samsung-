import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import * as z from 'zod/v4';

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
  filledGaps: z
    .boolean()
    .describe('True if you had to guess amounts, ingredients or steps that the text did not state.'),
});

export type ExtractedRecipe = z.infer<typeof RecipeSchema>;
export type Swap = z.infer<typeof SwapSchema>;

const SWAP_GUIDE = `For swaps, suggest ingredients that give the same or a very close result in this dish, scaled to
the same amount: for frying, oils with a similar smoke point; for baking, swaps that keep the texture. Say honestly
in the note when the result changes (taste, texture, cooking time). Prefer ingredients found in an ordinary supermarket.`;

const SYSTEM = `You turn a cooking video post (TikTok or Instagram Reel) into a clean recipe card.
You get the post's caption and, when available, an automatic transcript of what is said in the video.
The caption may be short, full of hashtags and emojis, or written casually. The transcript comes from
speech recognition, so expect misheard words (especially ingredient names and numbers), no speaker labels,
and lyrics from background music; use common sense and the caption to correct them.
When the caption and transcript disagree, prefer the caption for amounts and the transcript for method.
You may also get numbered stills from the video. Use them to check ingredients and steps, and pick the still
that best shows the finished dish (cooked, plated or served) for the recipe's photo. Don't pick a still of raw
ingredients, a half-cooked pan, someone talking, or one that is mostly text or blurry; return null instead.
For tags, use one or two words each, like "dinner", "breakfast", "dessert", "italian", "chicken", "vegetarian",
"air fryer", "one pot" or "quick". Reuse the cook's existing tags when they fit, so their book stays consistent.
Ignore hashtags, promotions and calls to follow or like.
Keep the creator's amounts and steps when they are given. When the caption leaves things out, fill them in
with sensible, standard amounts and steps for that dish, and set filledGaps to true so the cook knows to check.
Write steps as short, clear instructions. Use the units the creator used.
${SWAP_GUIDE}`;

export class RecipeError extends Error {}

export async function extractRecipe(
  apiKey: string,
  post: {
    url: string;
    caption: string | null;
    transcript: string | null;
    author: string | null;
    frames?: { base64: string; timeMs?: number; mediaType: string }[];
    photoPost?: boolean; // the frames are a slideshow's photos, not stills from a video
    existingTags?: string[];
  },
): Promise<ExtractedRecipe> {
  const client = new Anthropic({ apiKey });
  let response;
  try {
    response = await client.beta.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: betaZodOutputFormat(RecipeSchema) },
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: [
            ...(post.frames ?? []).flatMap((f, i) => [
              {
                type: 'text' as const,
                text: post.photoPost
                  ? `Photo ${i} of the post:`
                  : `Still ${i} (at ${Math.round((f.timeMs ?? 0) / 1000)}s):`,
              },
              {
                type: 'image' as const,
                source: {
                  type: 'base64' as const,
                  media_type: f.mediaType as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
                  data: f.base64,
                },
              },
            ]),
            {
              type: 'text' as const,
              text: [
                `Link: ${post.url}`,
                `Creator: ${post.author ?? 'unknown'}`,
                `<caption>\n${post.caption ?? '(none)'}\n</caption>`,
                `<transcript>\n${post.transcript ?? '(not available)'}\n</transcript>`,
                post.photoPost
                  ? `This is a photo post (a slideshow of ${post.frames?.length ?? 0} photos, numbered from 0), not a video. ` +
                    'The recipe is often written on the photos: read the text on every photo. ' +
                    'For photoFrame, pick the photo that best shows the finished dish.'
                  : post.frames?.length
                    ? `Stills: ${post.frames.length}, numbered from 0.`
                    : 'No stills.',
                `Tags already in the cook's book: ${post.existingTags?.length ? post.existingTags.join(', ') : '(none yet)'}`,
              ].join('\n\n'),
            },
          ],
        },
      ],
    });
  } catch (error) {
    throw friendlyError(error);
  }
  if (response.stop_reason === 'refusal') {
    throw new RecipeError('Claude declined to process this post.');
  }
  if (response.stop_reason === 'max_tokens' || !response.parsed_output) {
    throw new RecipeError('Claude did not return a complete recipe. Try again.');
  }
  if (!response.parsed_output.isRecipe) {
    throw new RecipeError("This post doesn't look like a recipe.");
  }
  const out = response.parsed_output;
  return { ...out, swaps: cleanSwaps(out.swaps, out.ingredients.length) };
}

function friendlyError(error: unknown): unknown {
  if (error instanceof Anthropic.AuthenticationError) {
    return new RecipeError('Your Anthropic API key was not accepted. Check it in Settings.');
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new RecipeError('Too many requests right now. Try again in a minute.');
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new RecipeError('Could not reach Claude. Check your internet connection.');
  }
  if (error instanceof Anthropic.APIError) {
    return new RecipeError(`Claude returned an error (${error.status ?? 'unknown'}): ${error.message}`);
  }
  return error;
}

const SwapsOnly = z.object({ swaps: z.array(SwapSchema).describe(SWAPS_DESCRIPTION) });

// Swaps for a recipe made before swaps existed.
export async function suggestSwaps(
  apiKey: string,
  recipe: { title: string; ingredients: string[]; steps: string[] },
): Promise<Swap[]> {
  const client = new Anthropic({ apiKey });
  let response;
  try {
    response = await client.beta.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 8000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: betaZodOutputFormat(SwapsOnly) },
      system: `You help a home cook swap ingredients in a recipe.\n${SWAP_GUIDE}`,
      messages: [
        {
          role: 'user',
          content: [
            `Recipe: ${recipe.title}`,
            `Ingredients (numbered from 0):\n${recipe.ingredients.map((x, i) => `${i}. ${x}`).join('\n')}`,
            `Method:\n${recipe.steps.join('\n')}`,
          ].join('\n\n'),
        },
      ],
    });
  } catch (error) {
    throw friendlyError(error);
  }
  if (response.stop_reason === 'refusal' || !response.parsed_output) {
    throw new RecipeError("Couldn't find swaps. Try again.");
  }
  return cleanSwaps(response.parsed_output.swaps, recipe.ingredients.length);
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
