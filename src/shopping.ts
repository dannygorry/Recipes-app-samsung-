// The shopping list. Each ingredient line becomes an entry with a plain shopping name, an amount and a unit,
// so the same thing needed by several recipes shows once with the amounts added up
// (900 g chicken thighs + 500 g chicken thighs = 1.4 kg chicken thighs).

// Loaded when first needed, so the list logic can be used (and tested) outside the app.
function storage(): typeof import('@react-native-async-storage/async-storage').default {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when needed, on purpose
  return require('@react-native-async-storage/async-storage').default;
}

export const CATEGORIES = [
  'Fruit & veg',
  'Meat & fish',
  'Dairy & eggs',
  'Bakery',
  'Pantry',
  'Herbs & spices',
  'Frozen',
  'Drinks',
  'Other',
] as const;
export type Category = (typeof CATEGORIES)[number];

// What one ingredient line means for shopping.
export type ParsedLine = {
  line: string; // the line as the recipe wrote it
  name: string; // what to buy, e.g. "chicken thighs"
  amount: number | null;
  unit: string | null; // g, kg, ml, l, tsp, tbsp, or a counted unit like clove / can; null for plain counts
  category: Category;
};

export type ShoppingEntry = ParsedLine & {
  id: string;
  checked: boolean;
  recipeId?: string; // missing for items typed in by hand
  recipeTitle?: string;
  addedAt: number;
};

// One line on the screen: every entry for the same thing, added together.
export type ShoppingRow = {
  key: string;
  name: string;
  amountText: string;
  category: Category;
  checked: boolean;
  entries: ShoppingEntry[];
  recipes: { id: string; title: string }[];
};

const KEY = 'shopping:v2';
const OLD_KEY = 'shopping:v1';

// Throws if the saved list can't be read, so the app doesn't save an empty list over it.
export async function loadShopping(): Promise<ShoppingEntry[]> {
  const raw = await storage().getItem(KEY);
  if (raw != null) {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('The saved shopping list is damaged.');
    return parsed;
  }
  try {
    // The first list only kept the text of each line: read the amounts out of it.
    const old = JSON.parse((await storage().getItem(OLD_KEY)) ?? '[]');
    if (!Array.isArray(old)) return [];
    return old
      .filter((o) => o && typeof o.text === 'string')
      .map((o) => ({
        ...parseLineLocally(o.text),
        id: String(o.id ?? newId()),
        checked: !!o.checked,
        recipeId: o.recipeId,
        recipeTitle: o.recipeTitle,
        addedAt: Number(o.addedAt) || Date.now(),
      }));
  } catch {
    return [];
  }
}

export async function saveShopping(items: ShoppingEntry[]): Promise<void> {
  await storage().setItem(KEY, JSON.stringify(items));
}

let counter = 0;
function newId(): string {
  counter = (counter + 1) % 1000;
  return `${Date.now()}-${counter}`;
}

// Adds a recipe's lines (already worked out), skipping ones from that recipe that are still on the list unticked.
export function addFromRecipe(
  items: ShoppingEntry[],
  recipe: { id: string; title: string },
  parsed: ParsedLine[],
): { items: ShoppingEntry[]; added: number } {
  // How many of each line to add (lines already on the list unticked aren't added again).
  const toAdd = new Map<string, number>();
  for (const l of linesToAdd(items, recipe.id, parsed.map((p) => p.line))) toAdd.set(lineKey(l), (toAdd.get(lineKey(l)) ?? 0) + 1);
  const now = Date.now();
  const fresh: ShoppingEntry[] = [];
  for (const p of parsed) {
    const k = lineKey(p.line);
    const left = toAdd.get(k) ?? 0;
    if (!k || left <= 0) continue;
    toAdd.set(k, left - 1);
    fresh.push({ ...p, id: newId(), checked: false, recipeId: recipe.id, recipeTitle: recipe.title, addedAt: now });
  }
  // Ticked lines from this recipe are replaced, so the list doesn't keep last week's shop.
  const freshKeys = new Set(fresh.map((f) => lineKey(f.line)));
  const keep = items.filter((i) => !(i.recipeId === recipe.id && i.checked && freshKeys.has(lineKey(i.line))));
  return { items: [...keep, ...fresh], added: fresh.length };
}

// The lines that aren't already on the list (unticked) for this recipe. A line the recipe uses twice
// (e.g. "1 tsp garlic powder" in the sauce and in the coating) counts twice.
export function linesToAdd(items: ShoppingEntry[], recipeId: string, lines: string[]): string[] {
  const open = new Map<string, number>();
  for (const i of items) {
    if (i.recipeId === recipeId && !i.checked) open.set(lineKey(i.line), (open.get(lineKey(i.line)) ?? 0) + 1);
  }
  const out: string[] = [];
  for (const l of lines) {
    const k = lineKey(l);
    if (!k) continue;
    const already = open.get(k) ?? 0;
    if (already > 0) open.set(k, already - 1);
    else out.push(l);
  }
  return out;
}

// True if the same ingredient appears more than once (a sign the recipe has parts, like a sauce and a coating).
export function hasRepeatedIngredients(lines: string[]): boolean {
  const seen = new Set<string>();
  for (const l of lines) {
    const k = nameKey(parseLineLocally(l).name);
    if (!k) continue;
    if (seen.has(k)) return true;
    seen.add(k);
  }
  return false;
}

// An item typed in by hand. It joins the same item from recipes if the name matches.
export function addOwnItem(items: ShoppingEntry[], text: string): ShoppingEntry[] {
  const t = text.trim();
  if (!t) return items;
  const parsed = parseLineLocally(t);
  // Reuse the name (and aisle) already on the list, so "Chicken thigh" joins "chicken thighs".
  const same = items.find((i) => nameKey(i.name) === nameKey(parsed.name));
  const entry: ShoppingEntry = {
    ...parsed,
    name: same?.name ?? parsed.name,
    category: same?.category ?? parsed.category,
    id: newId(),
    checked: false,
    addedAt: Date.now(),
  };
  return [...items, entry];
}

// Joins entries for the same thing. Amounts are those still to buy (or everything, once it's all ticked).
export function mergeShopping(items: ShoppingEntry[]): ShoppingRow[] {
  const rows = new Map<string, ShoppingEntry[]>();
  for (const item of items) {
    const k = nameKey(item.name) || lineKey(item.line);
    rows.set(k, [...(rows.get(k) ?? []), item]);
  }
  return [...rows.entries()].map(([key, entries]) => {
    const open = entries.filter((e) => !e.checked);
    const recipes = new Map<string, string>();
    for (const e of entries) if (e.recipeId) recipes.set(e.recipeId, e.recipeTitle ?? 'Recipe');
    return {
      key,
      name: capitalise(entries[0].name),
      amountText: totalText(open.length ? open : entries),
      category: entries.find((e) => e.category !== 'Other')?.category ?? 'Other',
      checked: open.length === 0,
      entries,
      recipes: [...recipes].map(([id, title]) => ({ id, title })),
    };
  });
}

export type ShoppingSection = { category: Category; rows: ShoppingRow[] };

// Rows by aisle, in shop order. Within an aisle, A to Z with ticked items at the bottom.
export function shoppingSections(items: ShoppingEntry[]): ShoppingSection[] {
  const rows = mergeShopping(items);
  return CATEGORIES.map((category) => ({
    category,
    rows: rows
      .filter((r) => r.category === category)
      .sort((a, b) => Number(a.checked) - Number(b.checked) || a.name.localeCompare(b.name)),
  })).filter((s) => s.rows.length > 0);
}

// The recipes the list is made from, for removing one recipe's items at once.
export function recipesOnList(items: ShoppingEntry[]): { id: string; title: string }[] {
  const seen = new Map<string, string>();
  for (const i of items) if (i.recipeId && !seen.has(i.recipeId)) seen.set(i.recipeId, i.recipeTitle ?? 'Recipe');
  return [...seen].map(([id, title]) => ({ id, title }));
}

export function itemsLeft(items: ShoppingEntry[]): number {
  return mergeShopping(items).filter((r) => !r.checked).length;
}

// Plain text for sending the list to someone.
export function shoppingText(items: ShoppingEntry[]): string {
  return shoppingSections(items.filter((i) => !i.checked))
    .map((s) => `${s.category}\n${s.rows.map((r) => `• ${r.name}${r.amountText ? ` – ${r.amountText}` : ''}`).join('\n')}`)
    .join('\n\n');
}

// ---------- Adding amounts up ----------

const MASS: Record<string, number> = { g: 1, gram: 1, grams: 1, kg: 1000, kilo: 1000, kilos: 1000, kilogram: 1000, kilograms: 1000, mg: 0.001 };
const VOLUME: Record<string, number> = {
  ml: 1, millilitre: 1, millilitres: 1, milliliter: 1, milliliters: 1,
  cl: 10, dl: 100, l: 1000, litre: 1000, litres: 1000, liter: 1000, liters: 1000,
};
const SPOON: Record<string, number> = { tsp: 1, teaspoon: 1, teaspoons: 1, tbsp: 3, tablespoon: 3, tablespoons: 3, tbs: 3 };

// Adds up a row's amounts: weights with weights, volumes with volumes, spoons with spoons, cans with cans, ...
export function totalText(entries: { amount: number | null; unit: string | null }[]): string {
  let grams = 0, ml = 0, tsp = 0, count = 0;
  const other = new Map<string, number>();
  for (const { amount, unit } of entries) {
    if (amount == null || !(amount > 0)) continue;
    const u = (unit ?? '').trim().toLowerCase().replace(/\.$/, '');
    if (u in MASS) grams += amount * MASS[u];
    else if (u in VOLUME) ml += amount * VOLUME[u];
    else if (u in SPOON) tsp += amount * SPOON[u];
    else if (!u || /^(piece|pieces|pc|pcs|whole|x)$/.test(u)) count += amount;
    else {
      const k = singular(u);
      other.set(k, (other.get(k) ?? 0) + amount);
    }
  }
  const parts: string[] = [];
  if (grams) parts.push(grams >= 1000 ? `${num(grams / 1000)} kg` : `${num(roundSmall(grams))} g`);
  if (ml) parts.push(ml >= 1000 ? `${num(ml / 1000)} l` : `${num(roundSmall(ml))} ml`);
  if (tsp) parts.push(spoons(tsp));
  if (count) parts.push(num(count));
  for (const [u, n] of other) parts.push(`${num(n)} ${n > 1 ? plural(u) : u}`);
  return parts.join(' + ');
}

function spoons(tsp: number): string {
  const tbsp = Math.floor(tsp / 3 + 1e-9);
  const rest = Math.round((tsp - tbsp * 3) * 100) / 100;
  if (!tbsp) return `${num(rest)} tsp`;
  return rest > 0.01 ? `${num(tbsp)} tbsp + ${num(rest)} tsp` : `${num(tbsp)} tbsp`;
}

function roundSmall(n: number): number {
  return n >= 10 ? Math.round(n) : Math.round(n * 10) / 10;
}

const FRACTIONS: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾', '0.33': '⅓', '0.67': '⅔' };

function num(n: number): string {
  const whole = Math.floor(n + 1e-9);
  const frac = (Math.round((n - whole) * 100) / 100).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  if (frac === '0' || frac === '1') return String(Math.round(n));
  const symbol = FRACTIONS[String(Number(frac))];
  if (symbol) return whole ? `${whole}${symbol}` : symbol;
  return String(Math.round(n * 100) / 100);
}

// ---------- Reading a line on the phone (used without Gemini, and for typed items) ----------

const UNICODE_FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
const COUNTED_UNITS =
  'cloves?|cans?|tins?|jars?|bunch(?:es)?|pinch(?:es)?|sprigs?|slices?|packs?|packets?|handfuls?|sticks?|heads?|stalks?|sheets?|fillets?|bags?|bottles?|cups?|dash(?:es)?|knobs?|pieces?|pcs?';
const UNIT_WORDS = [...Object.keys(MASS), ...Object.keys(VOLUME), ...Object.keys(SPOON)].sort((a, b) => b.length - a.length).join('|');
const NUMBER = `(?:\\d+(?:[.,]\\d+)?(?:\\s*[½¼¾⅓⅔⅛]|\\s+\\d+/\\d+|/\\d+)?|[½¼¾⅓⅔⅛])`;
const AMOUNT_RE = new RegExp(
  `^\\s*(?:about\\s+|approx\\.?\\s+|~\\s*)?(${NUMBER})(?:\\s*(?:-|–|to)\\s*(${NUMBER}))?\\s*(?:x\\s*(${NUMBER})\\s*)?` +
    `(?:(${UNIT_WORDS}|${COUNTED_UNITS})\\.?\\b)?\\s*(?:of\\s+)?`,
  'i',
);

// Words that say how to prepare something rather than what to buy.
const PREP =
  /\b(finely|roughly|thinly|freshly|coarsely|chopped|diced|minced|sliced|grated|crushed|peeled|deseeded|cubed|shredded|halved|quartered|trimmed|softened|melted|beaten|sifted|rinsed|drained|cooked|uncooked|boneless|skinless|large|small|medium|heaped|level|good|pinch of)\b/gi;

export function parseLineLocally(line: string): ParsedLine {
  let rest = line.trim().replace(/^[-•*]\s*/, '');
  let amount: number | null = null;
  let unit: string | null = null;
  const m = rest.match(AMOUNT_RE);
  if (m && m[0].trim()) {
    const a = readNumber(m[2] ?? m[1]); // for ranges, buy the larger amount
    const times = m[3] ? readNumber(m[3]) : null;
    unit = m[4] ? m[4].toLowerCase() : null;
    // "2 x 400 g tins" -> 800 g
    const size = !m[3] ? rest.slice(m[0].length).match(new RegExp(`^x\\s*(${NUMBER})\\s*(${UNIT_WORDS})\\b\\s*`, 'i')) : null;
    if (size) {
      amount = a != null ? a * (readNumber(size[1]) ?? 1) : null;
      unit = size[2].toLowerCase();
      rest = rest.slice(m[0].length + size[0].length);
    } else {
      amount = a != null && times != null ? a * times : a;
      rest = rest.slice(m[0].length);
    }
    // "1 x 400 g tin of tomatoes": the tin word after a weight is just packaging.
    if (unit && (unit in MASS || unit in VOLUME)) rest = rest.replace(new RegExp(`^(?:${COUNTED_UNITS})\\s+(?:of\\s+)?`, 'i'), '');
  } else {
    // "Chicken thighs 900g" (typed items)
    const end = rest.match(new RegExp(`\\s+(${NUMBER})\\s*(${UNIT_WORDS}|${COUNTED_UNITS})?\\.?$`, 'i'));
    if (end) {
      amount = readNumber(end[1]);
      unit = end[2]?.toLowerCase() ?? null;
      rest = rest.slice(0, end.index);
    }
  }
  let name = cleanName(rest) || line.trim();
  // "3 garlic cloves" is the same as "3 cloves garlic".
  const counted = !unit && name.match(/^(.+?)\s+(cloves?|sprigs?|stalks?|heads?|fillets?|bunch(?:es)?)$/);
  if (counted) {
    name = counted[1];
    unit = counted[2];
  }
  return { line: line.trim(), name, amount, unit, category: guessCategory(name) };
}

function readNumber(s: string): number | null {
  const t = s.trim().replace(',', '.');
  let total = 0;
  for (const part of t.split(/\s+|(?=[½¼¾⅓⅔⅛])/)) {
    if (!part) continue;
    if (part in UNICODE_FRACTIONS) total += UNICODE_FRACTIONS[part];
    else if (/^\d+\/\d+$/.test(part)) {
      const [a, b] = part.split('/').map(Number);
      if (b) total += a / b;
    } else if (/^\d+(\.\d+)?$/.test(part)) total += Number(part);
    else return null;
  }
  return total || null;
}

function cleanName(text: string): string {
  return text
    .replace(/\(.*?\)/g, ' ')
    .split(/,|;|\bto taste\b|\bfor (?:serving|garnish|frying|drizzling|the)\b|\boptional\b|\bplus\b|\bor more\b/i)[0]
    .replace(PREP, ' ')
    .replace(/^\s*(?:of|a|an)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const CATEGORY_WORDS: [Category, RegExp][] = [
  ['Frozen', /\bfrozen\b|\bice cream\b/],
  ['Herbs & spices', /\b((?:garlic|onion|chilli|chili|curry|mustard|ginger) (?:powder|granules|flakes)|salt|pepper(?:corns)?|cumin|paprika|turmeric|cinnamon|nutmeg|oregano|thyme|rosemary|basil|parsley|coriander|cilantro|dill|mint|chilli (?:flakes|powder)|chili (?:flakes|powder)|garam masala|curry powder|bay lea(?:f|ves)|cardamom|clove|cayenne|sage|spice|seasoning|vanilla)\b/],
  ['Pantry', /\b(flour|sugar|oil|vinegar|sauce|rice|pasta|noodles|stock|broth|honey|syrup|beans|lentils|chickpeas|oats|baking|yeast|cocoa|chocolate|nuts?|almonds?|peanuts?|cashews?|seeds?|mustard|ketchup|mayo|mayonnaise|paste|tinned|canned|coconut milk|soy|cornflour|cornstarch|breadcrumbs|panko|jam|tahini|olives|capers)\b/],
  ['Meat & fish', /\b(chicken|beef|pork|lamb|mince|bacon|sausages?|ham|turkey|duck|steak|salmon|tuna|cod|prawns?|shrimp|fish|chorizo|pancetta|anchov(?:y|ies)|mussels|squid)\b/],
  ['Dairy & eggs', /\b(buttermilk|milk|butter|cheese|cream|yoghurt|yogurt|eggs?|parmesan|mozzarella|feta|cheddar|ricotta|mascarpone|ghee|cr[eè]me fra[iî]che|halloumi|paneer)\b/],
  ['Bakery', /\b(bread|buns?|rolls?|tortillas?|wraps?|pitta|pita|naan|bagels?|brioche|baguette|croissants?)\b/],
  ['Drinks', /\b(wine|beer|soda|lemonade|coffee|tea|sparkling water)\b/],
  ['Fruit & veg', /\b(onions?|shallots?|garlic|ginger|tomato(?:es)?|potato(?:es)?|carrots?|celery|peppers?|capsicum|chill(?:i|ies)|lemons?|limes?|oranges?|apples?|bananas?|berries|spinach|kale|lettuce|cucumber|courgettes?|zucchini|aubergines?|eggplant|mushrooms?|broccoli|cauliflower|cabbage|leeks?|spring onions?|scallions?|avocados?|corn|peas|beans? sprouts|sweet potato(?:es)?|squash|pumpkin|herbs?|lemongrass|beetroot|radish(?:es)?|rocket|arugula|mango|pineapple|grapes?)\b/],
];

function guessCategory(name: string): Category {
  const n = name.toLowerCase();
  for (const [cat, re] of CATEGORY_WORDS) if (re.test(n)) return cat;
  return 'Other';
}

// ---------- Matching names ----------

// "Chicken Thighs" and "chicken thigh" are the same thing to buy.
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9à-ÿ ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(singular)
    .join(' ');
}

const SINGULAR: Record<string, string> = { cloves: 'clove', olives: 'olive', chives: 'chive', knives: 'knife' };

function singular(word: string): string {
  if (SINGULAR[word]) return SINGULAR[word];
  if (word.length <= 3 || /(ss|us|is|as)$/.test(word)) return word;
  if (/ies$/.test(word)) return word.slice(0, -3) + 'y';
  if (/(oes|ches|shes|xes)$/.test(word)) return word.slice(0, -2);
  if (/ves$/.test(word)) return word.slice(0, -3) + 'f';
  if (/s$/.test(word)) return word.slice(0, -1);
  return word;
}

function plural(word: string): string {
  if (/(ch|sh|x|s)$/.test(word)) return `${word}es`;
  return `${word}s`;
}

function lineKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

function capitalise(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}
