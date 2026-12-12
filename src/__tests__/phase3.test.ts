// Favourites in backups, recipes from websites and photos, what the import notification says, and the meal plan.
import { describe, expect, it } from '@jest/globals';
import { planRestore, readBackup } from '../backup';
import { finishedNotice } from '../import/useImportNotifications';
import { detectSource, photoLink, sourceLabel } from '../links';
import {
  addToDay,
  countNew,
  mergePlans,
  prunePlan,
  readPlan,
  recipesOn,
  removeFromDay,
  removeRecipe,
  weekDays,
} from '../mealPlan';
import type { Recipe } from '../storage';

function recipe(over: Partial<Recipe> = {}): Recipe {
  return { id: 'r1', url: 'https://example.com/pasta', source: 'Other', addedAt: 1, status: 'ready', ...over };
}

describe('recipe sources', () => {
  it('treats any other link as a website, and names it so', () => {
    expect(detectSource('https://www.bbcgoodfood.com/recipes/lasagne')).toBe('Other');
    expect(sourceLabel('Other')).toBe('Website');
    expect(sourceLabel('Photo')).toBe('Photo');
    expect(photoLink('123')).toBe('photo:123');
  });
});

describe('backups', () => {
  it('keeps favourites, ratings, notes and photo recipes', () => {
    const fav = recipe({ favourite: true, rating: 4, cooked: [{ at: 5, note: 'More garlic' }] });
    const photo = recipe({ id: 'p1', url: photoLink('p1'), source: 'Photo' });
    const backup = readBackup(JSON.stringify({ app: 'recipe-reels', version: 1, recipes: [fav, photo], shopping: [] }));
    expect(backup.recipes).toEqual([fav, photo]);
    expect(backup.skipped).toBe(0);
  });
});

describe('import notification', () => {
  it('says what happened when a recipe stops being made', () => {
    expect(finishedNotice(recipe({ recipe: { title: 'Lasagne' } as never }))).toEqual({ title: 'Recipe ready', body: 'Lasagne' });
    expect(finishedNotice(recipe({ status: 'error', error: 'Gemini took too long.' }))?.body).toBe('Gemini took too long.');
    expect(finishedNotice(recipe({ status: 'needs-key' }))?.title).toBe('Recipe needs an AI key');
    expect(finishedNotice(recipe({ status: 'processing' }))).toBeNull();
  });
});

describe('meal plan', () => {
  it('lays out the week Monday first, in local days', () => {
    const sunday = new Date(2026, 11, 13, 23, 30);
    expect(weekDays(sunday)).toEqual([
      '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13',
    ]);
    expect(weekDays(sunday, 1)[0]).toBe('2026-12-14');
    expect(weekDays(new Date(2026, 11, 30), 0)[6]).toBe('2027-01-03');
  });

  it('plans any number of recipes a day, each once', () => {
    let plan = addToDay({}, '2026-12-14', 'a');
    plan = addToDay(plan, '2026-12-14', 'b');
    plan = addToDay(plan, '2026-12-14', 'a');
    plan = addToDay(plan, '2026-12-15', 'a');
    expect(plan).toEqual({ '2026-12-14': ['a', 'b'], '2026-12-15': ['a'] });
    expect(recipesOn(plan, ['2026-12-14', '2026-12-15'])).toEqual(['a', 'b']);
    expect(removeFromDay(plan, '2026-12-15', 'a')).toEqual({ '2026-12-14': ['a', 'b'] });
    expect(removeRecipe(plan, 'a')).toEqual({ '2026-12-14': ['b'] });
  });

  it('drops days over four weeks old and anything that is not a plan', () => {
    const plan = readPlan({ '2026-11-01': ['a'], '2026-12-01': ['b', 'b', 3], nope: ['c'], '2026-12-02': 'd' });
    expect(plan).toEqual({ '2026-11-01': ['a'], '2026-12-01': ['b'] });
    expect(prunePlan(plan, new Date(2026, 11, 12))).toEqual({ '2026-12-01': ['b'] });
    expect(readPlan(null)).toEqual({});
  });

  it('restores planned days only for recipes the app will have, adding to what is planned', () => {
    const backup = readBackup(
      JSON.stringify({
        app: 'recipe-reels',
        version: 1,
        recipes: [recipe({ id: 'new', url: 'u-new' })],
        shopping: [],
        mealPlan: { '2026-12-14': ['have', 'new', 'gone'], '2026-12-15': ['have'] },
      }),
    );
    const mine = { '2026-12-14': ['have'] };
    const plan = planRestore(backup, [recipe({ id: 'have', url: 'u-have' })], [], mine);
    expect(plan.mealPlan).toEqual({ '2026-12-14': ['have', 'new'], '2026-12-15': ['have'] });
    expect(plan.planned).toBe(2);
    expect(countNew(mine, plan.mealPlan)).toBe(2);
    expect(mergePlans(mine, plan.mealPlan)).toEqual({ '2026-12-14': ['have', 'new'], '2026-12-15': ['have'] });
  });

  it('reads backups made before the meal plan', () => {
    const backup = readBackup(JSON.stringify({ app: 'recipe-reels', version: 1, recipes: [], shopping: [] }));
    expect(backup.mealPlan).toEqual({});
  });
});
