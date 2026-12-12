import { describe, expect, it } from '@jest/globals';
import { baseServings, countedWords, scaleIngredient, scaleRecipe, scaleServings, scaleStep } from '../scale';

describe('scaleIngredient', () => {
  it('leaves the line alone at 1×', () => {
    expect(scaleIngredient('900 g chicken thighs', 1)).toBe('900 g chicken thighs');
  });

  it('moves up to a bigger unit', () => {
    expect(scaleIngredient('900 g chicken thighs', 1.5)).toBe('1.35 kg chicken thighs');
    expect(scaleIngredient('800 ml stock', 2)).toBe('1.6 l stock');
  });

  it('moves down to a smaller unit', () => {
    expect(scaleIngredient('1 kg potatoes', 0.5)).toBe('500 g potatoes');
  });

  it('writes spoons in kitchen fractions', () => {
    expect(scaleIngredient('2 tbsp olive oil', 1.5)).toBe('3 tbsp olive oil');
    expect(scaleIngredient('1 tsp salt', 0.5)).toBe('½ tsp salt');
  });

  it('scales a leading count without a unit', () => {
    expect(scaleIngredient('2 onions, diced', 2)).toBe('4 onions, diced');
  });

  it('only scales the count in "2 x 400 g tins"', () => {
    expect(scaleIngredient('2 x 400 g tins chopped tomatoes', 2)).toBe('4 x 400 g tins chopped tomatoes');
  });

  it('rounds eggs and garlic cloves to whole ones, at least 1', () => {
    expect(scaleIngredient('3 eggs', 0.5)).toBe('2 eggs');
    expect(scaleIngredient('1 egg', 0.5)).toBe('1 egg');
    expect(scaleIngredient('3 garlic cloves', 0.5)).toBe('2 garlic cloves');
    expect(scaleIngredient('2 cloves garlic', 0.5)).toBe('1 clove garlic');
  });

  it('keeps sizes and temperatures in the middle of a line', () => {
    expect(scaleIngredient('500 g beef, cut into 2 cm cubes', 2)).toBe('1 kg beef, cut into 2 cm cubes');
  });

  it('scales both ends of a range', () => {
    expect(scaleIngredient('2-3 tbsp honey', 2)).toBe('4-6 tbsp honey');
  });
});

describe('scaleStep', () => {
  const counted = countedWords(['3 eggs', '2 chicken breasts', '200 g rice']);

  it('scales measured amounts and counted ingredients', () => {
    expect(scaleStep('Whisk the 3 eggs with 100 ml milk', 2, counted)).toBe('Whisk the 6 eggs with 200 ml milk');
  });

  it('never changes times, temperatures or other counts', () => {
    const step = 'Bake at 180 °C for 25 minutes, turning 2 times';
    expect(scaleStep(step, 2, counted)).toBe(step);
  });
});

describe('servings', () => {
  it('reads the first number as the base', () => {
    expect(baseServings('4-6 people')).toBe(4);
    expect(baseServings('Makes 12')).toBe(12);
    expect(baseServings(null)).toBeNull();
    expect(baseServings('a crowd')).toBeNull();
  });

  it('scales every number in the servings text', () => {
    expect(scaleServings('4-6 people', 2)).toBe('8-12 people');
  });

  it('scales a whole recipe', () => {
    const r = scaleRecipe({ ingredients: ['200 g rice'], steps: ['Cook 200 g rice for 12 minutes'], servings: '2' }, 2);
    expect(r).toEqual({ ingredients: ['400 g rice'], steps: ['Cook 400 g rice for 12 minutes'], servings: '4' });
  });
});
