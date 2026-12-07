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
- [x] Turn the caption into a structured recipe with Gemini
- [x] Recipe screen: ingredients, steps, notes, and a box to paste the recipe text when the caption is missing
- [x] Listen to the video on the phone and use what's said, alongside the caption
- [x] Search by ingredient and tags
- [x] Shopping list from recipe ingredients
- [x] Ingredient swaps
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
- TikTok photo slideshows: Gemini reads every picture (up to 20) and the caption. TikTok often leaves
  slideshows out of the page the app downloads, so then the app opens the post in a hidden in-app browser
  (as TikTok's computer website) and reads the pictures and caption from there.
- It also looks where creators hide recipes: the creator's own comments (e.g. a pinned "full recipe"
  comment; TikTok via a hidden in-app browser, Instagram with the login) and links in the caption,
  comments or bio. Recipe blogs' recipe cards (schema.org) are read exactly; link-in-bio pages (Linktree
  and similar) and blog home pages are searched for the link matching the dish. The page used is shown on
  the recipe.
- If the video can't be sent, the app falls back to on-device listening plus six stills.
- Recipes that fail are retried automatically each time the app starts. Editing the post text by hand is
  still possible, tucked away under "Something wrong?".
- Every amount is metric: g / kg, ml / l, cm and °C (tsp and tbsp for small amounts). Recipes made before
  this are converted once, in the background.

## Search and tags

- Type a dish, or a list of ingredients separated by commas ("chicken, rice"). A recipe shows up only if it has all of them, and its card lists the matching ingredient lines.
- Gemini gives each new recipe 3 to 6 tags, reusing tags already in your book. Tap the tag chips on the home screen to filter; picking several shows recipes that have all of them.
- On a recipe, tap a tag to see everything with it, or tap Edit to add and remove tags. Your own edits are kept if the recipe is remade.
- Recipes saved before tags existed get them when you tap Remake recipe, or you can add them yourself.

## Instagram

Instagram hides most Reels from apps that aren't logged in. The app tries two things:

1. **No login:** Instagram's public embed page, which usually has the caption and sometimes the video.
2. **Your login (optional):** Settings → Connect Instagram opens Instagram's own login page inside the app. After that, a hidden in-app browser asks Instagram for the post's caption and video, like instagram.com does. The password goes only to Instagram; the app keeps only the browser's login cookies. Disconnect in Settings at any time.

Neither route is an official Instagram API, so they may break when Instagram changes, and the login route goes against Instagram's terms for automated use. Keep it to your own recipes. If the login expires, the app asks you to connect again.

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

## Ingredient swaps

- Gemini suggests 1 to 3 swaps for ingredients you might not have (oils, butter, dairy, flours, sugars, herbs and so on), with a note on how the result changes, e.g. "3 tbsp olive oil: same result, a little lighter".
- Tap the swap button next to an ingredient and pick one. The recipe shows it instead, and the shopping list gets the swap.
- Recipes made before swaps existed have a **Find ingredient swaps** button.

## Gemini API key (free)

Recipes are written by Google's Gemini (the "latest Flash" model) on its free tier. Sign in to
[Google AI Studio](https://aistudio.google.com/apikey) with a Google account, create an API key, and
paste it in the app's **Settings**. No card is needed. The key is kept in Android's encrypted storage
and only sent to Google. Each recipe is one request.

On the free tier there's a daily limit on requests, and Google may use what's sent (captions,
transcripts, stills) to improve its products. If Google stops recognising the model name the app uses,
the app asks which models the key can use and picks the newest Flash model.

If the phone can't reach Gemini (Android often cuts the internet for apps in the background), the app
waits until it's open again and retries, and any recipe that still failed is retried every time you come
back to the app. On Samsung phones, setting **Settings → Apps → Recipe Reels → Battery** to
**Unrestricted** lets recipes finish while you're in another app.

## Run it

```bash
npm install
npx expo start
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
