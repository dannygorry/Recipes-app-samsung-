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
- [ ] Save recipes on the phone so they survive restarts
- [ ] Get the caption and thumbnail from a link
- [ ] Turn the caption (and transcript) into a structured recipe with an LLM
- [ ] Recipe detail screen, search and tags
- [ ] Appear in the phone's Share menu so you can send links straight from TikTok / Instagram
- [ ] Build for your own phone with EAS

## Run it

```bash
npm install
npx expo start
```

Scan the QR code with the Expo Go app on your phone.
