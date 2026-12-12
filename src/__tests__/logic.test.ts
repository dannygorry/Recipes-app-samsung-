// Search, retries, AI output clean-up, backups and recipe groups.
import { describe, expect, it } from '@jest/globals';
import { chooseFlashModel, cleanSections, cleanSwaps, toGeminiSchema } from '../ai';
import { planRestore, readBackup } from '../backup';
import { afterFailure, dueForRetry, MAX_ATTEMPTS } from '../retry';
import { EMPTY_FILTER, matchRecipe, normalizeTags, parseTerms, tagCounts } from '../search';
import { groupOf, type Recipe } from '../storage';

function recipe(over: Partial<Recipe> = {}): Recipe {
  return { id: 'r1', url: 'https://www.tiktok.com/@a/video/1', source: 'TikTok', addedAt: 1, status: 'ready', ...over };
}

const pasta = recipe({
  tags: ['dinner', 'italian'],
  recipe: {
    title: 'Chicken pasta',
    servings: '2',
    totalTime: null,
    ingredients: ['200 g chicken thighs', '150 g rice noodles'],
    steps: [],
    notes: null,
    filledGaps: false,
  },
});

describe('search', () => {
  it('splits a list of ingredients', () => {
    expect(parseTerms('chicken, rice and garlic')).toEqual(['chicken', 'rice', 'garlic']);
  });

  it('needs every term, at the start of a word', () => {
    expect(matchRecipe(pasta, { ...EMPTY_FILTER, query: 'chick, rice' })?.ingredientHits).toEqual([
      '200 g chicken thighs',
      '150 g rice noodles',
    ]);
    expect(matchRecipe(pasta, { ...EMPTY_FILTER, query: 'ice' })).toBeNull();
    expect(matchRecipe(pasta, { ...EMPTY_FILTER, query: 'chicken, beef' })).toBeNull();
  });

  it('filters by source and by every chosen tag', () => {
    expect(matchRecipe(pasta, { ...EMPTY_FILTER, source: 'Instagram' })).toBeNull();
    expect(matchRecipe(pasta, { ...EMPTY_FILTER, tags: ['dinner', 'italian'] })).not.toBeNull();
    expect(matchRecipe(pasta, { ...EMPTY_FILTER, tags: ['dinner', 'vegan'] })).toBeNull();
  });

  it('filters to favourites and searches your cooked-it notes', () => {
    expect(matchRecipe(pasta, { ...EMPTY_FILTER, favourites: true })).toBeNull();
    const loved = { ...pasta, favourite: true, cooked: [{ at: 1, note: 'Double the parmesan' }] };
    expect(matchRecipe(loved, { ...EMPTY_FILTER, favourites: true })).not.toBeNull();
    expect(matchRecipe(loved, { ...EMPTY_FILTER, query: 'parmesan' })).not.toBeNull();
  });

  it('cleans tags and counts them', () => {
    expect(normalizeTags(['#Dinner', 'dinner', ' Air  Fryer! '])).toEqual(['dinner', 'air fryer']);
    expect(tagCounts([pasta, recipe({ tags: ['dinner'] })])).toEqual([
      { tag: 'dinner', count: 2 },
      { tag: 'italian', count: 1 },
    ]);
  });
});

describe('retries', () => {
  const now = 1_000_000;

  it('waits longer each time and stops after the last try', () => {
    let state: { attempts?: number; nextRetryAt?: number } = {};
    const waits: (number | null)[] = [];
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      state = afterFailure(state.attempts, true, now);
      waits.push(state.nextRetryAt === undefined ? null : state.nextRetryAt - now);
    }
    expect(waits).toEqual([60_000, 600_000, 3_600_000, null]);
  });

  it("doesn't retry failures that would repeat", () => {
    expect(afterFailure(0, false, now).nextRetryAt).toBeUndefined();
  });

  it('is due only once the wait is over', () => {
    expect(dueForRetry(recipe({ status: 'error', attempts: 1, nextRetryAt: now + 1 }), now)).toBe(false);
    expect(dueForRetry(recipe({ status: 'error', attempts: 1, nextRetryAt: now }), now)).toBe(true);
    expect(dueForRetry(recipe({ status: 'error', attempts: 4 }), now)).toBe(false);
    expect(dueForRetry(recipe({ status: 'ready' }), now)).toBe(false);
  });

  it('gives recipes that failed before the limits one more try', () => {
    expect(dueForRetry(recipe({ status: 'error' }), now)).toBe(true);
  });
});

describe('AI output clean-up', () => {
  it('keeps parts that point at real ingredients, in order, and only when there are 2 or more', () => {
    expect(
      cleanSections(
        [
          { title: 'Coating', firstIngredient: 3 },
          { title: 'Sauce ', firstIngredient: 0 },
          { title: 'Bad', firstIngredient: 9 },
          { title: 'Repeat', firstIngredient: 3 },
        ],
        5,
      ),
    ).toEqual([
      { title: 'Sauce', firstIngredient: 0 },
      { title: 'Coating', firstIngredient: 3 },
    ]);
    expect(cleanSections([{ title: 'All', firstIngredient: 0 }], 5)).toEqual([]);
  });

  it('drops swaps for missing ingredients and merges repeats, 3 at most', () => {
    const alt = (name: string) => ({ name, note: '' });
    expect(
      cleanSwaps(
        [
          { ingredient: 1, alternatives: [alt('a'), alt('b')] },
          { ingredient: 7, alternatives: [alt('x')] },
          { ingredient: 1, alternatives: [alt('c'), alt('d')] },
          { ingredient: 0, alternatives: [] },
        ],
        3,
      ),
    ).toEqual([{ ingredient: 1, alternatives: [alt('a'), alt('b'), alt('c')] }]);
  });

  it("turns a JSON schema into Gemini's form", () => {
    expect(
      toGeminiSchema({
        $schema: 'x',
        type: 'object',
        additionalProperties: false,
        properties: { a: { anyOf: [{ type: 'string' }, { type: 'null' }] }, b: { type: ['number', 'null'] } },
        required: ['a', 'b'],
      }),
    ).toEqual({
      type: 'object',
      properties: { a: { type: 'string', nullable: true }, b: { type: 'number', nullable: true } },
      propertyOrdering: ['a', 'b'],
      required: ['a', 'b'],
    });
  });

  it('picks the latest Flash model the key can use', () => {
    const m = (name: string) => ({ name: `models/${name}`, supportedGenerationMethods: ['generateContent'] });
    expect(chooseFlashModel([m('gemini-2.5-flash'), m('gemini-3.0-flash'), m('gemini-3.0-pro')])).toBe('gemini-3.0-flash');
    expect(chooseFlashModel([m('gemini-flash-latest'), m('gemini-3.0-flash')])).toBe('gemini-flash-latest');
    expect(chooseFlashModel([m('gemini-3.0-pro')])).toBeNull();
  });
});

describe('backups', () => {
  it('rejects files that are not backups', () => {
    expect(() => readBackup('not json')).toThrow("isn't a Recipe Reels backup");
    expect(() => readBackup('{"app":"other","recipes":[]}')).toThrow("isn't a Recipe Reels backup");
  });

  it('only adds recipes and items that are not already here', () => {
    const backup = readBackup(
      JSON.stringify({
        app: 'recipe-reels',
        version: 1,
        recipes: [recipe({ id: 'a', url: 'u1' }), recipe({ id: 'b', url: 'u2' }), recipe({ id: 'c', url: 'u3' })],
        shopping: [{ id: 's1', name: 'onion' }, { id: 's2', name: 'garlic' }],
        photos: {},
      }),
    );
    const plan = planRestore(backup, [recipe({ id: 'a', url: 'u1' }), recipe({ id: 'z', url: 'u3' })], [{ id: 's1' } as never]);
    expect(plan.recipes.map((r) => r.id)).toEqual(['b']);
    expect(plan.shopping.map((i) => i.id)).toEqual(['s2']);
  });

  it('leaves out damaged entries and counts them', () => {
    const item = { id: 's1', name: 'onion', category: 'Not a category' };
    const backup = readBackup(
      JSON.stringify({
        app: 'recipe-reels',
        version: 1,
        recipes: [recipe({ id: 'a', url: 'u1' }), { id: 'b' }, recipe({ id: 'c', url: 'u3', recipe: { title: 'x' } as never })],
        shopping: [item, { id: 's2' }],
        photos: { a: 'abc', b: 5 },
      }),
    );
    expect(backup.recipes.map((r) => r.id)).toEqual(['a']);
    expect(backup.shopping).toEqual([
      { id: 's1', name: 'onion', line: 'onion', amount: null, unit: null, category: 'Other', checked: false, addedAt: 0 },
    ]);
    expect(backup.photos).toEqual({ a: 'abc' });
    expect(backup.skipped).toBe(3);
  });

  it('refuses a backup from a newer version of the app', () => {
    expect(() => readBackup('{"app":"recipe-reels","version":2,"recipes":[]}')).toThrow('newer version');
  });

  it('skips a video already in the app with all its dishes', () => {
    const backup = readBackup(
      JSON.stringify({
        app: 'recipe-reels',
        version: 1,
        recipes: [
          recipe({ id: 'g', url: 'v', groupIndex: 0 }),
          recipe({ id: 'g-1', url: 'v', groupId: 'g', groupIndex: 1 }),
          recipe({ id: 'h', url: 'w', groupIndex: 0 }),
          recipe({ id: 'h-1', url: 'w', groupId: 'h', groupIndex: 1 }),
        ],
        shopping: [],
      }),
    );
    const plan = planRestore(backup, [recipe({ id: 'g2', url: 'v' })], []);
    expect(plan.recipes.map((r) => r.id)).toEqual(['h', 'h-1']);
  });
});

describe('recipe groups', () => {
  it('lists every dish from the same video in order', () => {
    const first = recipe({ id: 'g', groupIndex: 0 });
    const third = recipe({ id: 'g-2', groupId: 'g', groupIndex: 2 });
    const second = recipe({ id: 'g-1', groupId: 'g', groupIndex: 1 });
    const other = recipe({ id: 'x' });
    const all = [third, other, first, second];
    expect(groupOf(all, second).map((r) => r.id)).toEqual(['g', 'g-1', 'g-2']);
    expect(groupOf(all, other)).toEqual([other]);
  });
});
