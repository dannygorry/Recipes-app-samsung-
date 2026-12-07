// Scales the amounts in a recipe's ingredients and steps when you cook more or fewer servings.
// Works on the text itself: "900 g chicken" × 1.5 → "1.35 kg chicken". Times, temperatures and sizes are left alone.

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
const FRAC_CHARS = Object.keys(FRACTIONS).join('');

// One amount: "1 1/2", "3/4", "1.5", "1,5", "2½", "½".
const NUM = `(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?[${FRAC_CHARS}]?|[${FRAC_CHARS}])`;
// An amount or a range of them: "2-3", "2 to 3".
const AMOUNT = `${NUM}(?:\\s*(?:-|–|to)\\s*${NUM})?`;

// Units whose amounts scale. Times (minutes), temperatures (°C) and sizes (cm) aren't here, so they never change.
const UNITS: Record<string, Kind> = {
  g: 'g', gram: 'g', grams: 'g', gr: 'g',
  kg: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg',
  mg: 'small',
  ml: 'ml', millilitre: 'ml', millilitres: 'ml', milliliter: 'ml', milliliters: 'ml',
  cl: 'small', dl: 'small',
  l: 'l', litre: 'l', litres: 'l', liter: 'l', liters: 'l',
  tsp: 'spoon', teaspoon: 'spoon', teaspoons: 'spoon',
  tbsp: 'spoon', tbs: 'spoon', tablespoon: 'spoon', tablespoons: 'spoon',
  cup: 'spoon', cups: 'spoon',
  clove: 'count', cloves: 'count', tin: 'count', tins: 'count', can: 'count', cans: 'count',
  slice: 'count', slices: 'count', sprig: 'count', sprigs: 'count', stalk: 'count', stalks: 'count',
  pinch: 'count', pinches: 'count', handful: 'count', handfuls: 'count', bunch: 'count', bunches: 'count',
  sheet: 'count', sheets: 'count', pack: 'count', packs: 'count', packet: 'count', packets: 'count',
};
type Kind = 'g' | 'kg' | 'ml' | 'l' | 'spoon' | 'count' | 'small';

const UNIT_RE = Object.keys(UNITS)
  .sort((a, b) => b.length - a.length)
  .join('|');

// Words after a number that are never ingredients, so "2 minutes" or "4 pieces" in a step isn't scaled.
const NOT_FOOD = new Set(
  'x minute minutes min mins hour hours hr hrs second seconds sec secs day days time times piece pieces portion portions part parts batch batches side sides inch inches cm mm degree degrees step steps more of large medium small big whole fresh'.split(
    ' ',
  ),
);

function parseNum(s: string): number {
  s = s.trim();
  const mixed = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) return +mixed[1] + +mixed[2] / +mixed[3];
  const frac = s.match(/^(\d+)\/(\d+)$/);
  if (frac) return +frac[1] / +frac[2];
  const last = s.slice(-1);
  if (FRACTIONS[last] !== undefined) return (s.length > 1 ? parseFloat(s.slice(0, -1)) : 0) + FRACTIONS[last];
  return parseFloat(s.replace(',', '.'));
}

function trim(n: number, decimals: number): string {
  return String(+n.toFixed(decimals));
}

// Spoons, cups and things you count: nearest quarter, written as ½ ¼ ¾ (or thirds when that's closer).
function friendly(n: number): string {
  if (n >= 10) return String(Math.round(n));
  const whole = Math.floor(n);
  const rest = n - whole;
  const options: [number, string][] = [
    [0, ''], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾'], [1, ''],
  ];
  let best = options[0];
  for (const o of options) if (Math.abs(o[0] - rest) < Math.abs(best[0] - rest)) best = o;
  const w = best[0] === 1 ? whole + 1 : whole;
  if (!best[1]) return String(w || (n > 0 ? '¼' : 0));
  return w ? `${w}${best[1]}` : best[1];
}

function metric(n: number): string {
  if (n >= 100) return String(Math.round(n / 5) * 5);
  if (n >= 10) return String(Math.round(n));
  return trim(Math.round(n * 2) / 2 || n, 1);
}

// The scaled amount, maybe in a bigger or smaller unit. Returns [amount, unit].
function scaleOne(value: number, factor: number, unit: string, kind: Kind | 'bare'): [string, string] {
  const v = value * factor;
  switch (kind) {
    case 'g':
      return v >= 1000 ? [trim(v / 1000, 2), 'kg'] : [metric(v), unit];
    case 'kg':
      return v < 1 ? [metric(v * 1000), 'g'] : [trim(v, 2), unit];
    case 'ml':
      return v >= 1000 ? [trim(v / 1000, 2), 'l'] : [metric(v), unit];
    case 'l':
      return v < 1 ? [metric(v * 1000), 'ml'] : [trim(v, 2), unit];
    case 'small':
      return [trim(v, 1), unit];
    default:
      return [friendly(v), unit];
  }
}

// "1 clove" / "2 cloves": keeps word units agreeing with the new amount.
function agree(unit: string, amount: string): string {
  const kind = UNITS[unit.toLowerCase()];
  if (kind !== 'spoon' && kind !== 'count') return unit;
  if (/^(tsp|tbsp|tbs)$/i.test(unit)) return unit;
  const many = amount.includes('-') || parseNum(amount.split(/\s*[-–]\s*/)[0]) > 1;
  const lower = unit.toLowerCase();
  const plural = lower.endsWith('es') && UNITS[lower.slice(0, -2)] ? lower.slice(0, -2) : null;
  const singular = plural ?? (lower.endsWith('s') && UNITS[lower.slice(0, -1)] ? lower.slice(0, -1) : null);
  if (many && !singular) {
    const p = /(ch|sh)$/.test(lower) ? `${unit}es` : `${unit}s`;
    return UNITS[p.toLowerCase()] ? p : unit;
  }
  if (!many && singular) return unit.slice(0, singular.length);
  return unit;
}

function scaleAmount(amount: string, factor: number, unit: string, kind: Kind | 'bare'): string {
  const parts = amount.split(/(\s*(?:-|–|to)\s*)/);
  let outUnit = unit;
  const scaled = parts.map((p, i) => {
    if (i % 2 === 1) return p; // the "-" or " to " between a range
    const [a, u] = scaleOne(parseNum(p), factor, unit, kind);
    outUnit = u;
    return a;
  });
  const text = scaled.join('');
  return text + '\u0000' + (outUnit === unit ? agree(unit, text) : outUnit);
}

// Eggs and garlic cloves can't sensibly be split, so they round to whole ones (at least 1):
// 3 eggs ×0.5 → 2 eggs, 3 garlic cloves ×0.5 → 2 garlic cloves, not 1½.
const EGG = /^\s*(?:(?:large|medium|small|free[- ]range|whole|beaten)\s+)*eggs?\b/i;
const GARLIC = /^\s*(?:(?:large|medium|small|big|fat)\s+)*garlic\b(?!\s+(?:powder|paste|granules|salt|oil|pur[eé]e))/i;
const WHOLE_UNITS = /^cloves?$/i; // "2 cloves garlic", "1 clove of garlic"

function wholeAmount(amount: string, factor: number): string {
  const parts = amount
    .split(/\s*(?:-|–|to)\s*/)
    .map((p) => String(Math.max(1, Math.round(parseNum(p) * factor))));
  return parts.length > 1 && parts[0] !== parts[1] ? `${parts[0]}-${parts[1]}` : parts[0];
}

function scaleCount(amount: string, factor: number, after: string): string {
  if (EGG.test(after) || GARLIC.test(after)) return wholeAmount(amount, factor);
  return replaceAmount(amount, '', '', factor);
}

// "1 eggs" → "1 egg", "2 egg" → "2 eggs" (and the same for yolks, whites and garlic cloves) after scaling.
function eggWords(text: string): string {
  const adj = '((?:\\s+(?:large|medium|small|big|fat|free[- ]range|whole|beaten))*\\s+)';
  return text
    .replace(new RegExp(`(?<![\\d.,/-])(1)${adj}(garlic\\s+(?:clove|bulb|head))s\\b`, 'gi'), '$1$2$3')
    .replace(new RegExp(`(?<![\\d.,/])(\\d+(?:-\\d+)?)${adj}(garlic\\s+(?:clove|bulb|head))(?!s)\\b`, 'gi'), (m, n, a, w) =>
      n === '1' ? m : `${n}${a}${w}s`,
    )
    .replace(new RegExp(`(?<![\\d.,/-])(1)${adj}(egg\\s+(?:yolk|white))s\\b`, 'gi'), '$1$2$3')
    .replace(new RegExp(`(?<![\\d.,/])(\\d+(?:-\\d+)?)${adj}(egg\\s+(?:yolk|white))(?!s)\\b`, 'gi'), (m, n, a, w) =>
      n === '1' ? m : `${n}${a}${w}s`,
    )
    .replace(new RegExp(`(?<![\\d.,/-])(1)${adj}eggs\\b`, 'gi'), '$1$2egg')
    .replace(new RegExp(`(?<![\\d.,/])(\\d+(?:-\\d+)?)${adj}egg\\b(?!s|\\s+(?:yolk|white))`, 'gi'), (m, n, a) =>
      n === '1' ? m : `${n}${a}eggs`,
    );
}

function replaceAmount(amount: string, space: string, unit: string, factor: number): string {
  if (WHOLE_UNITS.test(unit)) {
    const whole = wholeAmount(amount, factor);
    return `${whole}${space}${agree(unit, whole)}`;
  }
  const kind = unit ? UNITS[unit.toLowerCase()] : 'bare';
  const [a, u] = scaleAmount(amount, factor, unit, kind ?? 'bare').split('\u0000');
  return unit ? `${a}${space}${u}` : a;
}


// One ingredient line. The leading amount scales even without a unit ("3 eggs"), but in "2 x 400 g tins"
// only the 2 does.
export function scaleIngredient(line: string, factor: number): string {
  if (factor === 1) return line;
  const lead = line.match(new RegExp(`^(\\s*[-•*]?\\s*)(${AMOUNT})(\\s*)([x×]\\s*${AMOUNT}\\s*(?:${UNIT_RE})\\b)`, 'i'));
  if (lead) {
    return lead[1] + replaceAmount(lead[2], '', '', factor) + lead[3] + lead[4] + line.slice(lead[0].length);
  }
  let first = true;
  const out = line.replace(new RegExp(`(?<![\\w.,/])(${AMOUNT})(\\s*)(${UNIT_RE})?(?![\\w])`, 'gi'), (m, amount, space, unit, offset) => {
    const atStart = first && /^\s*[-•*]?\s*$/.test(line.slice(0, offset));
    first = false;
    // Only measured amounts scale mid-line, so "(serves 4)" or "cut into 2 cm cubes" don't.
    if (!unit && !atStart) return m;
    if (!unit && /^\s*(°|degrees|%|cm|mm|inch)/i.test(line.slice(offset + m.length))) return m;
    if (!unit) return scaleCount(amount, factor, line.slice(offset + amount.length)) + space;
    return replaceAmount(amount, space, unit, factor);
  });
  return eggWords(out);
}

// Words that follow a counted amount in the ingredients ("3 eggs", "2 chicken breasts"), so the same count in a
// step scales too.
export function countedWords(ingredients: string[]): Set<string> {
  const words = new Set<string>();
  for (const line of ingredients) {
    const m = line.match(new RegExp(`^\\s*[-•*]?\\s*${AMOUNT}\\s+([a-z][a-z\\s-]*)`, 'i'));
    if (!m) continue;
    const next = m[1].toLowerCase().split(/\s+/).slice(0, 3);
    if (UNITS[next[0]] !== undefined) continue;
    for (const w of next) if (w.length > 2 && !NOT_FOOD.has(w)) words.add(w);
  }
  return words;
}

// A step: measured amounts scale ("add the 900 g chicken"), counts scale only before a word from the ingredients
// ("crack in the 3 eggs"), and times, temperatures and sizes stay as they are.
export function scaleStep(step: string, factor: number, counted: Set<string>): string {
  if (factor === 1) return step;
  const out = step.replace(
    new RegExp(`(?<![\\w.,/:])(${AMOUNT})(\\s*)(?:(${UNIT_RE})(?![\\w])|(?=\\s*([a-z]+)))`, 'gi'),
    (m, amount, space, unit, nextWord, offset) => {
      if (unit) return replaceAmount(amount, space, unit, factor);
      if (nextWord && counted.has(nextWord.toLowerCase()))
        return scaleCount(amount, factor, step.slice(offset + amount.length)) + space;
      return m;
    },
  );
  return eggWords(out);
}

// "4", "4-6 people", "Makes 12": the first number, the base the scaling works from.
export function baseServings(servings: string | null | undefined): number | null {
  const m = servings?.match(/\d+(?:[.,]\d+)?/);
  const n = m ? parseFloat(m[0].replace(',', '.')) : NaN;
  return n > 0 && n < 1000 ? n : null;
}

// The servings text for the new amount: "4-6 people" ×2 → "8-12 people".
export function scaleServings(servings: string, factor: number): string {
  if (factor === 1) return servings;
  return servings.replace(/\d+(?:[.,]\d+)?/g, (n) => trim(parseFloat(n.replace(',', '.')) * factor, 1));
}

export function scaleRecipe<T extends { ingredients: string[]; steps: string[]; servings: string | null }>(
  r: T,
  factor: number,
): T {
  if (factor === 1) return r;
  const counted = countedWords(r.ingredients);
  return {
    ...r,
    ingredients: r.ingredients.map((l) => scaleIngredient(l, factor)),
    steps: r.steps.map((s) => scaleStep(s, factor, counted)),
    servings: r.servings ? scaleServings(r.servings, factor) : r.servings,
  };
}
