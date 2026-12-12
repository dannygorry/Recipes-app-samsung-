// Saving recipes one key each, and moving books saved by older versions to that layout.
/* eslint-disable @typescript-eslint/no-require-imports -- each test re-requires the modules to start the app fresh */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Recipe } from '../storage';

type Storage = typeof import('../storage');
type Async = typeof import('@react-native-async-storage/async-storage').default;

let storage: Storage;
let async: Async;
let asyncModule: unknown;

function asyncFrom(m: { default?: Async } & Async): Async {
  asyncModule = m;
  return m.default ?? m;
}

// A fresh app start: module state and the phone's storage both reset.
beforeEach(() => {
  jest.resetModules();
  storage = require('../storage');
  async = asyncFrom(require('@react-native-async-storage/async-storage'));
  return async.clear();
});

// The app starting again, with the phone's storage kept.
function restart() {
  const keep = asyncModule;
  jest.resetModules();
  jest.doMock('@react-native-async-storage/async-storage', () => keep);
  storage = require('../storage');
}

function recipe(id: string, over: Partial<Recipe> = {}): Recipe {
  return { id, url: `u-${id}`, source: 'TikTok', addedAt: Number(id.replace(/\D/g, '')) || 1, status: 'ready', ...over };
}

async function allKeys() {
  return [...(await async.getAllKeys())].sort();
}

describe('moving an older book', () => {
  it('copies every recipe, keeps the old list and removes the old key', async () => {
    const old = [recipe('b2'), recipe('a1')];
    await async.setItem('recipes:v1', JSON.stringify(old));
    expect(await storage.loadRecipes()).toEqual(old);
    expect(await allKeys()).toEqual(['recipe:a1', 'recipe:b2', 'recipes:index', 'recipes:v1:migrated', 'storage:version']);
    expect(await async.getItem('recipes:v1:migrated')).toBe(JSON.stringify(old));
    restart();
    expect(await storage.loadRecipes()).toEqual(old);
  });

  it('starts an empty book on a new phone', async () => {
    expect(await storage.loadRecipes()).toEqual([]);
    expect(await async.getItem('storage:version')).toBe('2');
  });

  it('leaves a damaged old list where it is', async () => {
    await async.setItem('recipes:v1', '{not json');
    await expect(storage.loadRecipes()).rejects.toThrow('damaged');
    expect(await async.getItem('recipes:v1')).toBe('{not json');
    expect(await async.getItem('storage:version')).toBeNull();
  });

  it('keeps the old list if a copy reads back wrong', async () => {
    await async.setItem('recipes:v1', JSON.stringify([recipe('a1')]));
    const real = async.multiGet;
    async.multiGet = (async (keys: readonly string[]) =>
      (await real(keys)).map(([k, v]) => [k, k === 'recipe:a1' ? 'garbled' : v])) as typeof real;
    try {
      await expect(storage.loadRecipes()).rejects.toThrow("couldn't be moved");
    } finally {
      async.multiGet = real;
    }
    expect(await async.getItem('recipes:v1')).toBe(JSON.stringify([recipe('a1')]));
    expect(await async.getItem('storage:version')).toBeNull();
  });
});

describe('saving', () => {
  it('writes only what changed and removes deleted recipes', async () => {
    await storage.loadRecipes();
    await storage.saveRecipes([recipe('a1'), recipe('b2')]);
    const setItem = jest.spyOn(async, 'multiSet');
    await storage.saveRecipes([recipe('a1', { tags: ['dinner'] })]);
    expect(setItem).toHaveBeenCalledWith([['recipe:a1', JSON.stringify(recipe('a1', { tags: ['dinner'] }))]]);
    expect(await allKeys()).toEqual(['recipe:a1', 'recipes:index', 'storage:version']);
    restart();
    expect(await storage.loadRecipes()).toEqual([recipe('a1', { tags: ['dinner'] })]);
  });

  it('keeps the book order, and shows recipes missing from it first', async () => {
    await storage.loadRecipes();
    await storage.saveRecipes([recipe('a1'), recipe('c3'), recipe('b2')]);
    await async.setItem('recipe:d4', JSON.stringify(recipe('d4'))); // saved, but the app closed before the order
    restart();
    expect((await storage.loadRecipes()).map((r) => r.id)).toEqual(['d4', 'a1', 'c3', 'b2']);
  });

  it('marks a recipe being made when the app closed as interrupted', async () => {
    await storage.loadRecipes();
    await storage.saveRecipes([recipe('a1', { status: 'processing', progress: 'Reading…' })]);
    restart();
    const [r] = await storage.loadRecipes();
    expect(r.status).toBe('error');
    expect(r.progress).toBeUndefined();
  });
});

describe('damaged recipes', () => {
  it('refuses to load, and setting them aside leaves an empty book', async () => {
    await storage.loadRecipes();
    await storage.saveRecipes([recipe('a1')]);
    await async.setItem('recipe:b2', '{broken');
    restart();
    await expect(storage.loadRecipes()).rejects.toThrow('damaged');
    await storage.setAsideSavedRecipes();
    const aside = (await async.getAllKeys()).find((k) => k.startsWith('recipes:set-aside-'))!;
    expect(Object.keys(JSON.parse((await async.getItem(aside))!)).sort()).toEqual(['recipe:a1', 'recipe:b2', 'recipes:index']);
    await storage.saveRecipes([recipe('c3')]);
    restart();
    expect((await storage.loadRecipes()).map((r) => r.id)).toEqual(['c3']);
  });
});
