This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npm run lint                # lint (expo lint)
npm run typecheck           # tsc --noEmit
npm test                    # Jest unit tests (jest-expo), in src/__tests__/
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint, typecheck and tests before declaring any task done.

## Navigation & Routing

This app does not use Expo Router. It shows one screen at a time, chosen by a `Screen` value held in `App.tsx`:

- `src/navigation.ts` defines the `Screen` type and the Android back-button behaviour.
- `App.tsx` switches between the screens in `src/screens/` and passes each one its data and callbacks.
- To add a screen, add a case to `Screen`, render it in `App.tsx`, and decide what the back button does.

Keep state and side effects out of `App.tsx` where a module fits better:

- `src/useSavedBook.ts`: loading and saving recipes, the shopping list and the meal plan, auto backup and restore.
- `src/mealPlan.ts`: the week meal plan (`mealplan:v1`, day -> recipe ids) as plain functions.
- `src/import/pipeline.ts`: making a recipe from a link (post, video, AI). Plain functions that work on a `Book`.
- `src/import/useRecipeMaker.ts`: starting recipes, the in-flight guard and automatic retries.
- `src/migrations.ts`: background clean-ups for recipes saved by older versions.

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
