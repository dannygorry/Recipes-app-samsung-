import { describe, expect, it } from '@jest/globals';
import {
  addFromRecipe,
  addOwnItem,
  hasRepeatedIngredients,
  itemsLeft,
  linesToAdd,
  mergeShopping,
  nameKey,
  parseLineLocally,
  shoppingSections,
  totalText,
  type ShoppingEntry,
} from '../shopping';

describe('parseLineLocally', () => {
  it('reads amount, unit and a plain name', () => {
    expect(parseLineLocally('900 g chicken thighs, diced')).toMatchObject({
      name: 'chicken thighs',
      amount: 900,
      unit: 'g',
      category: 'Meat & fish',
    });
  });

  it('multiplies "2 x 400 g" packs', () => {
    expect(parseLineLocally('2 x 400 g tins chopped tomatoes')).toMatchObject({ amount: 800, unit: 'g' });
  });

  it('buys the larger end of a range', () => {
    expect(parseLineLocally('2-3 onions')).toMatchObject({ name: 'onions', amount: 3, unit: null });
  });

  it('reads fractions', () => {
    expect(parseLineLocally('½ tsp ground cumin')).toMatchObject({ amount: 0.5, unit: 'tsp' });
    expect(parseLineLocally('1 1/2 tbsp soy sauce')).toMatchObject({ amount: 1.5, unit: 'tbsp' });
  });

  it('reads an amount typed at the end', () => {
    expect(parseLineLocally('chicken thighs 200g')).toMatchObject({ name: 'chicken thighs', amount: 200, unit: 'g' });
  });

  it('treats "3 garlic cloves" like "3 cloves garlic"', () => {
    expect(parseLineLocally('3 garlic cloves')).toMatchObject({ name: 'garlic', amount: 3, unit: 'cloves' });
  });

  it('has no amount for "to taste"', () => {
    expect(parseLineLocally('salt to taste')).toMatchObject({ name: 'salt', amount: null, unit: null });
  });
});

describe('totalText', () => {
  it('adds weights and moves up to kg', () => {
    expect(totalText([{ amount: 900, unit: 'g' }, { amount: 500, unit: 'g' }])).toBe('1.4 kg');
  });

  it('adds counts', () => {
    expect(totalText([{ amount: 2, unit: null }, { amount: 1, unit: null }])).toBe('3');
  });

  it('adds spoons as tablespoons and teaspoons', () => {
    expect(totalText([{ amount: 1, unit: 'tsp' }, { amount: 1, unit: 'tsp' }, { amount: 1, unit: 'tsp' }])).toBe('1 tbsp');
    expect(totalText([{ amount: 1, unit: 'tbsp' }, { amount: 2, unit: 'tsp' }])).toBe('1 tbsp + 2 tsp');
  });

  it('keeps kinds that do not add up apart', () => {
    expect(totalText([{ amount: 200, unit: 'g' }, { amount: 2, unit: 'can' }])).toBe('200 g + 2 cans');
  });

  it('ignores missing amounts', () => {
    expect(totalText([{ amount: null, unit: null }])).toBe('');
  });
});

function entry(over: Partial<ShoppingEntry>): ShoppingEntry {
  return {
    line: '1 onion',
    name: 'onion',
    amount: 1,
    unit: null,
    category: 'Fruit & veg',
    id: Math.random().toString(),
    checked: false,
    addedAt: 0,
    ...over,
  };
}

describe('the list', () => {
  const pasta = { id: 'r1', title: 'Pasta' };
  const curry = { id: 'r2', title: 'Curry' };

  it('joins the same thing from different recipes', () => {
    let { items } = addFromRecipe([], pasta, [parseLineLocally('900 g chicken thighs')]);
    ({ items } = addFromRecipe(items, curry, [parseLineLocally('500 g chicken thigh')]));
    const rows = mergeShopping(items);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'Chicken thighs', amountText: '1.4 kg' });
    expect(rows[0].recipes.map((r) => r.title)).toEqual(['Pasta', 'Curry']);
  });

  it("doesn't add the same recipe twice", () => {
    const first = addFromRecipe([], pasta, [parseLineLocally('1 onion')]);
    const again = addFromRecipe(first.items, pasta, [parseLineLocally('1 onion')]);
    expect(again.added).toBe(0);
    expect(again.items).toHaveLength(1);
  });

  it('counts a line the recipe uses twice', () => {
    const items = [entry({ line: '1 tsp garlic powder', recipeId: 'r1' })];
    expect(linesToAdd(items, 'r1', ['1 tsp garlic powder', '1 tsp garlic powder'])).toEqual(['1 tsp garlic powder']);
  });

  it('replaces ticked lines from the same recipe', () => {
    const items = [entry({ line: '1 onion', recipeId: 'r1', checked: true })];
    const out = addFromRecipe(items, pasta, [parseLineLocally('1 onion')]);
    expect(out.items).toHaveLength(1);
    expect(out.items[0].checked).toBe(false);
  });

  it('joins a typed item to the same thing from a recipe', () => {
    const { items } = addFromRecipe([], pasta, [parseLineLocally('900 g chicken thighs')]);
    const rows = mergeShopping(addOwnItem(items, 'Chicken thigh 200g'));
    expect(rows).toHaveLength(1);
    expect(rows[0].amountText).toBe('1.1 kg');
  });

  it('counts only rows left to buy', () => {
    expect(itemsLeft([entry({ name: 'onion' }), entry({ name: 'milk', checked: true })])).toBe(1);
  });

  it('sorts by aisle with ticked rows last', () => {
    const sections = shoppingSections([
      entry({ name: 'milk', category: 'Dairy & eggs' }),
      entry({ name: 'carrot', category: 'Fruit & veg', checked: true }),
      entry({ name: 'apple', category: 'Fruit & veg' }),
    ]);
    expect(sections.map((s) => s.category)).toEqual(['Fruit & veg', 'Dairy & eggs']);
    expect(sections[0].rows.map((r) => r.name)).toEqual(['Apple', 'Carrot']);
  });
});

describe('names', () => {
  it('matches singular and plural', () => {
    expect(nameKey('Chicken Thighs')).toBe(nameKey('chicken thigh'));
    expect(nameKey('tomatoes')).toBe(nameKey('tomato'));
  });

  it('spots an ingredient listed twice', () => {
    expect(hasRepeatedIngredients(['1 tsp garlic powder', '200 g flour', '½ tsp garlic powder'])).toBe(true);
    expect(hasRepeatedIngredients(['1 tsp garlic powder', '200 g flour'])).toBe(false);
  });
});
