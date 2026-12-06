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
- [x] Turn the caption into a structured recipe with Claude
- [x] Recipe screen: ingredients, steps, notes, and a box to paste the recipe text when the caption is missing
- [ ] Use the video's spoken audio when the caption has no recipe
- [ ] Search and tags
- [ ] Build for your own phone with EAS

## Claude API key

Recipes are written by Claude from the post's caption. In the app, open **Settings** and paste an
API key from the [Claude Console](https://console.anthropic.com/settings/keys). The key is kept in
Android's encrypted storage on the phone and only sent to Anthropic. Each recipe is one small request.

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
