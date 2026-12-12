# Recipe Reels

A personal phone app that turns TikTok and Instagram Reels links into a recipe book.

## How it should work

1. Share or paste a TikTok / Reel link into the app.
2. The app pulls what it can from the post: caption, creator, thumbnail and, later, the spoken audio.
3. An AI step turns that into a clean recipe: title, ingredients, steps, time and servings.
4. The recipe goes into your book, with a link back to the original video.

## Roadmap

- [x] Expo (React Native + TypeScript) starter
- [x] Paste a link and keep a list of saved links
- [x] Appear in Android's Share menu so you can send links straight from TikTok / Instagram
- [x] Save recipes on the phone so they survive restarts
- [x] Get the caption and thumbnail from a link
- [x] Turn the post into a structured recipe with Gemini (free) or Claude Haiku (paid)
- [x] Recipe screen: ingredients, steps, notes, and a box to paste the recipe text when the caption is missing
- [x] Listen to the video on the phone and use what's said, alongside the caption
- [x] Search by ingredient and tags
- [x] Shopping list from recipe ingredients
- [x] Ingredient swaps
- [x] Favourites, star ratings and cooked-it notes
- [x] A notification while a recipe is being made
- [x] Recipes from any recipe website, or from photos of a page
- [x] Week meal plan feeding the shopping list
- [ ] Build for your own phone with EAS

## Listening to the video

When a recipe is added, the app also tries to use what's said in the video, entirely on the phone:

1. Downloads the video from the link (`src/video.ts`). TikTok and Instagram don't offer an official
   way to do this, so it is best-effort: it goes against their terms, can break when they change their
   sites, and Instagram usually refuses without a login.
2. Pulls out the audio as a 16 kHz mono WAV with a small native module (`modules/audio-extract`).
3. Transcribes it with Android's on-device speech recognizer (`expo-speech-recognition`). Needs
   Android 13+ and the offline speech model for your language; the app asks Android to download it
   if it's missing. Android asks for the microphone permission, which the recognizer requires even
   for files. Nothing is recorded.

The app also saves six stills spread through the video (`FrameExtractor.kt`). Gemini gets them with the
transcript and caption and picks the one that shows the finished dish, which becomes the recipe's photo
(stored in the app's own storage). The other stills and the video are deleted.

The transcript and caption both go to Gemini. If listening fails, the recipe is made from the caption
alone and the recipe screen says why. Listening only works in the installed app, not in Expo Go.

## Fully automatic, metric

- Share a TikTok or Reel and the app does the rest: it downloads the video, sends it to Gemini (Files API), and
  Gemini watches and listens to the whole thing, including on-screen text, along with the caption. It also
  picks the moment that best shows the finished dish, which becomes the recipe's photo. The video is deleted
  from the phone and from Google afterwards.
  With Claude Haiku chosen instead, Claude goes through a frame from every second of the video plus what the
  phone heard (see "Which AI writes the recipes" below).
- TikTok photo slideshows: Gemini reads every picture (up to 20) and the caption. TikTok often leaves
  slideshows out of the page the app downloads, so then the app opens the post in a hidden in-app browser
  (as TikTok's computer website) and reads the pictures and caption from there.
- It also looks where creators hide recipes: the creator's own comments (e.g. a pinned "full recipe"
  comment; TikTok via a hidden in-app browser, Instagram with the login) and links in the caption,
  comments or bio. Recipe blogs' recipe cards (schema.org) are read exactly; link-in-bio pages (Linktree
  and similar) and blog home pages are searched for the link matching the dish. The page used is shown on
  the recipe.
- If the video can't be sent, the app falls back to on-device listening plus six stills.
- Recipes that fail are retried automatically when you open or come back to the app: up to 3 more times,
  waiting at least 1 minute, then 10 minutes, then an hour between tries. Failures that would only fail again
  (not a recipe, an API key that isn't accepted, Gemini's free limit used up) aren't retried by themselves; tap
  Try again on the recipe. Editing the post text by hand is still possible, tucked away under "Something wrong?".
- Every amount is metric: g / kg, ml / l, cm and °C (tsp and tbsp for small amounts). Recipes made before
  this are converted once, in the background.

## Search and tags

- Type a dish, or a list of ingredients separated by commas ("chicken, rice"). A recipe shows up only if it has all of them, and its card lists the matching ingredient lines.
- Gemini gives each new recipe 3 to 6 tags, reusing tags already in your book. Tap the tag chips on the home screen to filter; picking several shows recipes that have all of them.
- On a recipe, tap a tag to see everything with it, or tap Edit to add and remove tags. Your own edits are kept if the recipe is remade.
- Recipes saved before tags existed get them when you tap Remake recipe, or you can add them yourself.
- Tap Favourites to see only recipes you've hearted. Search also looks in your cooked-it notes.

## Favourites and notes

- Tap the heart at the top of a recipe to make it a favourite. Favourites show a heart on their card.
- Under Your notes, give it 1 to 5 stars (tap the same star again to clear it).
- Tap I cooked this each time you make it, with an optional note for next time. Long press a note to remove it.

## Notification while a recipe is made

While the app makes a recipe, a silent notification shows how far it's got. If the app is in the background when
it finishes, the notification says the recipe is ready (or what went wrong). Tap it to open the recipe. The app asks
for permission to show notifications the first time. A notification doesn't stop Android from pausing the app's
internet in the background, so a recipe can still wait until you open the app again.

## Meal plan

- Tap the calendar at the top of the home screen. Each day of the week has an Add button: pick any number of
  recipes for it. Tap a recipe to open it, or the cross to take it off that day.
- Use the arrows to plan next week, or look back. Days more than four weeks old are cleared.
- Add the week to the shopping list puts every planned recipe's ingredients on the list, at the servings each
  recipe is set to. A recipe planned on two days is added once; ingredients already on the list unticked aren't
  added again.
- Deleting a recipe takes it off the plan. The plan is in backups, and restoring adds planned days back.

## Recipes from websites and photos

- Paste or share a link to any recipe website. The app reads the recipe card most sites include (or the page's
  text) and the AI tidies it into a recipe like any other. These show as Website.
- Tap Add, then Use photos of a recipe, and pick up to 6 photos: a cookbook page, a recipe card or a screenshot.
  Take the photo with the camera first, then pick it. The photos stay with the recipe so it can be made again, and
  are deleted with it.

## Instagram

Instagram hides most Reels from apps that aren't logged in. The app tries two things:

1. **No login:** Instagram's public embed page, which usually has the caption and sometimes the video.
2. **Your login (optional):** Settings → Connect Instagram opens Instagram's own login page inside the app. After that, a hidden in-app browser asks Instagram for the post's caption and video, like instagram.com does. The password goes only to Instagram; the app keeps only the browser's login cookies. Disconnect in Settings at any time.

Neither route is an official Instagram API, so they may break when Instagram changes, and the login route goes against Instagram's terms for automated use. Keep it to your own recipes. If the login expires, the app asks you to connect again.

## Amounts in the method

Each step says how much of each ingredient it uses ("Whisk in 355 ml evaporated milk", "Add half the garlic powder
(½ tsp)"), so you never have to look back up the list, even when an ingredient is split between steps or parts.
Recipes saved before this get the amounts added to their steps once, in the background (same steps, same order).

## Recipes with parts

Dishes made of separate parts (e.g. a sauce, a marinade, a coating, a hot oil) have their ingredients listed part
by part under headings, so an ingredient used in several parts (garlic powder in the sauce and the coating) reads
clearly instead of looking repeated. Recipes saved before this are grouped once in the background, but only those
with an ingredient listed more than once. On the shopping list, those repeats are added together (3 × 1 tsp garlic
powder = 1 tbsp).

## Shopping list

- On a recipe, tick what you already have, then tap **Add to shopping list**. Gemini turns each line into a plain
  item to buy with an amount ("900 g chicken thighs, diced" → chicken thighs, 900 g), reusing names already on
  the list. Without a key or connection the phone reads the amounts itself.
- The same item from different recipes is one line with the amounts added up: 900 g + 500 g chicken thighs shows
  as 1.4 kg, 2 + 1 onions as 3, 1 tbsp + 2 tsp olive oil as 1 tbsp + 2 tsp. Each line shows which recipes need it;
  long-press it to see each recipe's original line. Items you type ("chicken thighs 200g") join the same line.
- The list is sorted by supermarket aisle (fruit & veg, meat & fish, dairy & eggs, bakery, pantry, herbs & spices,
  frozen, drinks). The recipes it's for are shown at the top; tap × on one to take its items off.
- Ticking a line ticks it for every recipe; if you add another recipe needing it later, it reappears with just the
  new amount. Adding the same recipe again doesn't duplicate anything.
- Open the list with the cart button on the home screen; the badge shows what's left to buy. Tick items off as you shop, add your own, clear ticked items, or send the list to someone with the share button.
- The list is kept on the phone.

## Several recipes in one video

When a video shows separate dishes ("3 ways to load your fries", "5 sauces for the week"), each becomes its own
recipe in your book, with its own title, photo, ingredients and method, and a shared base (the fries) repeated in
each so any one can be made on its own. They're linked: "1 of 3 recipes from this video" with buttons to jump
between them. Making it again from the video remakes the whole set, keeping each recipe's tags and servings.
One dish with parts (a sauce, a topping) stays one recipe with headed parts. Still one AI request per video.
Recipes made before this stay as they are; remake one from the video to split it.

## Editing a recipe

The pencil at the top of a recipe (or Edit recipe at the bottom) opens the editor: title, servings, time,
ingredients with part headings ("Sauce"), steps and notes. Add, remove and move lines up or down; swaps follow their
ingredients. Edited recipes are left alone by the app's background clean-ups, and Make it again from the video asks
before replacing your edits.

## Servings

The − / + on a recipe changes how many it serves (or, if the recipe doesn't say, makes it ½×, 2×…). Every amount
in the ingredients and the method follows: 900 g becomes 1.35 kg, 2 tbsp becomes 3 tbsp, "the 3 eggs" in a step
becomes "the 6 eggs" (eggs and garlic cloves always round to whole ones). Times, oven temperatures and sizes never change. Adding to the shopping list uses the new
amounts. The choice is remembered per recipe; Reset goes back to the video's amounts.

## Cook mode

Start cooking opens one step at a time in big text, with the screen kept on. The first page lists everything to
get out, to tick off. Any time in a step ("simmer for 15 minutes", "25-30 minutes" uses the shorter) gets a Start
timer button. Timers keep running as you move between steps, can be paused, and buzz when done. A phone alert is
set too, so a timer goes off even if the phone locks or you leave the app (allow notifications when asked).

## Backup

Settings → Backup. Recipes live on the phone, so back them up:
- **Back up now** makes one file with every recipe, its photo, the shopping list and the meal plan, and opens the share sheet:
  pick Drive to keep it in Google Drive.
- **Auto backup**: choose a folder on the phone once (e.g. Documents) and the backup file there is updated after
  every change. It survives uninstalling the app, not losing the phone, so still save to Drive now and then.
- **Restore from a backup** adds back any recipes, shopping items and planned meals from a backup file that aren't
  in the app. Nothing is replaced.
  A video already in the app is skipped with all its dishes. Damaged entries in the file are left out, and the app
  says how many. A backup from a newer version of the app isn't read: update the app first.
API keys are never put in a backup; paste them again on a new phone.

If the app can't read the recipes saved on the phone, it says so and saves nothing over them (and makes no auto
backup) until they load. Restoring a backup then keeps the unreadable copy aside on the phone.

Each recipe is saved on its own, so a change saves only that recipe. Books saved by older versions of the app are
moved to this on first start: every recipe is checked after copying, and the old copy is kept on the phone.

## Ingredient swaps

- Gemini suggests 1 to 3 swaps for ingredients you might not have (oils, butter, dairy, flours, sugars, herbs and so on), with a note on how the result changes, e.g. "3 tbsp olive oil: same result, a little lighter".
- Tap the swap button next to an ingredient and pick one. The recipe shows it instead, and the shopping list gets the swap.
- Recipes made before swaps existed have a **Find ingredient swaps** button.

## Which AI writes the recipes

Choose in **Settings → Who writes the recipes**:

- **Gemini** (free): Google's Gemini ("latest Flash" model) on its free tier. It gets the whole video file and
  watches and listens to all of it. Get a key at [Google AI Studio](https://aistudio.google.com/apikey); no card
  needed. There's a daily limit, and on the free tier Google may use what's sent to improve its products.
- **Claude Haiku** (paid, `claude-haiku-5-5`, roughly half a US cent per recipe): Anthropic's API can't take video
  or audio files, so the app gives Claude the closest equivalent: a frame from about every second of the video
  (up to 60, exact frames rather than the nearest keyframe, labelled with their times) plus a transcript made by
  the phone's speech recognition. Claude goes through the frames in order, reading all on-screen text. Get a key
  at the [Claude Console](https://platform.claude.com/settings/keys) after adding some credit; a Claude.ai
  subscription doesn't include API use.
- **Gemini, then Claude**: Gemini first for free; if it fails or hits its daily limit, Claude Haiku makes the
  recipe instead (the app then takes the frames and transcript it needs from the video it already has).

Swaps, metric conversion and shopping-list tidying use the same choice. Keys are kept in Android's encrypted
storage and only sent to their own company. Claude is called through Anthropic's official TypeScript SDK with
structured outputs, so its answers always match the recipe format.

If the phone can't reach the AI (Android often cuts the internet for apps in the background), the app
waits until it's open again and retries, and a recipe that still failed is retried when you come back to the
app, within the limits above. Every request to a site or an AI has a time limit, so a stalled connection ends in
an error you can retry instead of a recipe that never finishes. On Samsung phones, setting **Settings → Apps → Recipe Reels → Battery** to
**Unrestricted** lets recipes finish while you're in another app.

## Run it

```bash
npm install
npx expo start
```

Before changing code, check it still passes:

```bash
npm run lint
npm run typecheck
npm test
```

Scan the QR code with the Expo Go app to try the app quickly. Sharing *into* the app
from TikTok or Instagram does **not** work in Expo Go, because it needs the app's own
Android settings. For that, build an installable APK:

```bash
npx eas-cli@latest login           # free Expo account
npx eas-cli@latest build -p android --profile preview
```

When the build finishes, open the link it gives you on your phone, download the APK and install it.
After that, in TikTok tap **Share → More** (or in Instagram **Share → Share to…**) and pick **Recipe Reels**.
