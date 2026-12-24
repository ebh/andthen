# Constraints

Traps the tools and platforms set for someone writing new code. A trap that only matters in one file is a comment in that file. Versions live in `package.json`.

## Tests and Stryker

- **Integration tests get bindings from `getPlatformProxy`** (`src/worker/testing/testEnv.ts`), not `new Miniflare()`: the Miniflare in wrangler's dependencies changed its options shape. It can't run `StoryRoom`: a live-socket request fails with 500, and each write logs a failed notify. A test of either passes a stand-in `STORY_ROOM` (`src/worker/routes/live.integration.test.ts`). `@cloudflare/vitest-pool-workers` would pin an older Vitest.
- **Node can't load `cloudflare:workers` or a native module such as `expo-secure-store`.** So `src/worker/storyRoom.ts`, `src/worker/index.ts` and every `*.native.ts(x)` file are never mutated. Keep them to wiring, with the logic in plain files. `src/worker/storyRoom.workerd.integration.test.ts` is the only Vitest test that runs the first two.
- **Stryker takes in every new file under `src`.** `stryker.config.json` lists what it leaves out: tests, `testing/` folders, files that only wire others together, and `src/worker/db/typeSchemas.ts`, which no test loads because only types come from it. It also skips every mutant in a styling prop (`tools/verify/strykerStylePropIgnorer.ts`).
- **Stryker runs only tests that import a mutated file,** so a test that imports none can be wrong and still pass under `pnpm stryker`. It never runs the `tools` project.
- **Stryker needs `@stryker-mutator/vitest-runner` under `plugins`.** Under pnpm it finds no test runner otherwise.
- **A mutant in code that runs as its module loads reruns every test that imports the module.** A large top-level schema file is slow to mutate, so `src/worker/db/tableSchemas.ts` turns off its string and object literal mutants.

## Workers AI

- **An `ai` binding is always remote,** so local dev uses `AI_PROVIDER=fake`. The way to try the real model is in `docs/deployment.md`, "Trying the real model locally".
- **A model set in `AI_MODEL` must support [JSON mode](https://developers.cloudflare.com/workers-ai/features/json-mode/),** as the default does. JSON mode can't stream, and the output may still not match the schema.

## The session cookie

- **WebKit drops a `__Host-` cookie over plain HTTP,** even on `localhost`. Chromium stores it. So `http://localhost` alone gets a plain cookie (`src/worker/http/cookies.ts`).

## Lint and format

- **An oxlint override replaces a rule's options and does not merge them.** The ban on effects is therefore repeated in each app override of `no-restricted-imports` in `.oxlintrc.json`.
- **`eslint-plugin-oxlint` must match oxlint's minor version.** It switches off in ESLint every rule that `.oxlintrc.json` runs.
- **Type-aware oxlint uses typescript-go (TypeScript 7), while `tsc` and ESLint use TypeScript 6.** They may disagree on edge cases.
- **`typescript-eslint` caps the TypeScript version.** Check its peer range before raising TypeScript.
- **oxfmt formats Markdown too,** so `pnpm format:check` covers docs.

## pnpm

- **pnpm blocks dependency build scripts.** A package that needs one is set to `true` in `allowBuilds` in `pnpm-workspace.yaml`, and `false` keeps its script off.
- **`@tamagui/web` and `@tamagui/core` are direct dependencies,** because pnpm's isolated linker does not hoist them for the others.
- **`metro-resolver` is a direct dependency, at the version `@expo/metro` pins.** Tamagui's Metro plugin requires it from the project root when the compiler is on. `pnpm exec` and `pnpm run` set `NODE_PATH`, which hides a missing package, but EAS's cloud build runs without it and fails with `Cannot find module 'metro-resolver/package.json'`. CI therefore runs the iOS export through `node` directly.

## Expo and the Worker

- **`package.json` needs `"main": "src/entry"`.** Without it `expo export` can't find the app. Metro picks `src/entry.native.ts` for the store apps.
- **Hermes, the store apps' JavaScript engine, lacks things that Node and browsers have.** Tests don't show it, because they run on Node ([#360](https://github.com/ebh/andthen/issues/360)).
  - `Intl.Segmenter`: `src/entry.native.ts` loads a polyfill.
  - `crypto`: shared code that must run in the apps takes the digest as a parameter (`Sha256` in `src/shared/pushSubscriptionId.ts`) and never reads `crypto` as it loads.
  - `Array.prototype.toSorted`: lint bans it in the files the apps bundle. Lint catches no other missing built-in. `toReversed`, `toSpliced`, `findLast`, `findLastIndex`, `Object.groupBy` and `Map.groupBy` are present in React Native 0.88's Hermes.
- **`tsc` does not stop a Worker file from importing `react-native`,** although each side's config has only its own globals, and nor does lint.
- **Every file in `src/app/` becomes a route,** so a test or a component there would end up in the Metro bundle.
- **`web.output` in `app.json` is `"single"`,** paired with `not_found_handling: "single-page-application"`. `"static"` throws React hydration error 418 on unknown paths.
- **The build is the Expo export, not the Cloudflare Vite plugin.** That plugin drops `assets` from the generated Wrangler config, so its build would ship a Worker with no static files.
- **Export under `dist/`.** Oxlint lints any other output folder.
- **`process.env.EXPO_PUBLIC_*` is typed `any`,** so parse it with Zod (`src/client/api/apiOrigin.ts`). Metro inlines it only where the code reads `process.env.EXPO_PUBLIC_NAME` literally.
- **`runtimeVersion` is the native fingerprint: a change to a file it covers cuts every installed build off from later over-the-air updates.** People get updates again only by installing a new store build.
  - It covers the Expo config, a plugin's options, any local file that `app.config.ts` imports (today `src/client/api/apiOrigin.ts`), every package with native code (so adding or upgrading one), and the generated icon and splash images (so brand art, `tools/build/renderIcons.ts` and `@resvg/resvg-wasm`).
  - `fingerprint.config.cjs` lists what is left out.
  - Compare `pnpm expo-updates fingerprint:generate --platform ios` before and after a change that may touch it, and `--platform android` for the Android app.
- **In a worktree, Metro can serve a stale bundle after an edit.** Restart `expo start` with `--clear` and relaunch the app before judging a change on the simulator.
- **An iOS header with no large title and no `headerStyle.backgroundColor` can be white in both schemes.** It takes the `card` colour of the router's own theme when `headerTransparent` is `false`, or unset before iOS 26. Set the page's colour there. Leave it unset on a page with a large title, because on iOS 26 it hides the title.
- **Options set by `<Stack.Screen options>` stay on the route after the component that set them goes.** Components that take turns on one route must each set every header option the other sets, as `PlainHeader.native.tsx` and `PageBar.native.tsx` do.
- **`expo start` rewrites `tsconfig.json`** unless `EXPO_NO_TYPESCRIPT_SETUP=1` is set, as `tools/dev/dev.ts` does.
- **React is pinned to the exact version Expo pins.** `expo install --check` flags any other.
- **The dev server and the Worker are different origins,** so the browser would hit CORS, the Worker's `Origin` check and the `SameSite=Lax` cookie. `tools/dev/dev.ts` puts a proxy on one port.

## Tamagui

- **The Metro plugin turns components into class names but never writes their CSS.** Only `tamagui build` does, so a plain `expo export` is unstyled and `pnpm build` wraps the export. The compiler is off in dev, so dev styles come from the `tamagui.generated.css` of the last build.
- **`tamagui build` rewrites sources in place and restores them afterwards.** Check `git status` after one is killed.
- **A Tamagui stack that is an `asChild` child may ignore presses in a release build.** The compiler turns a stack whose styles it can work out into a plain `View`, which ignores the `onPress` that `asChild` adds. Use a `Button` or React Native's `Pressable`, and for a link `RouteLink` or `RouteRowLink`. Dev never shows the fault; `tools/verify/flattenedAsChild.repo.test.ts` does.
- **The Tamagui config sets no animation driver,** because one there would also animate stock controls such as `Switch`. A part that needs one takes it from `platformAnimations` through `Configuration`: the React Native driver throws in a browser, and React Native has no CSS transitions.
- **The Tamagui docs are stale in two places.** The Metro plugin ignores `disableExtraction`, and the zero-runtime mode fails with "509 forbidden Tamagui module(s)".
- **In the v6 config, tokens take no `$` prefix and only shorthands are allowed.** Media conditions and pseudo states are clauses in the value string, such as `bg="hover:highlight"`; `hoverStyle` and `focusStyle` are not props. Unitless numbers inside those strings work on the web and in the iOS app; Android is not verified.
- **The stock `Menu` has no look of its own.** Without a `background` and a `border-color` on `Menu.Content`, and hover and focus fills on each item, it is text over the page.
- **In the apps, never wrap a menu item in a component of your own.** The native adapter finds items by `displayName`, so a wrapped one is dropped or loses its label. Give each item a `key`, or React warns that two children share the key `null`.
- **A disabled menu item shows `data-disabled`,** not `disabled`.
- **iOS treats a `Text` inside a `Text` as words only.** It draws colour, background and underline, and ignores a `filter`, padding, rounded corners and `aria-label`. VoiceOver reads the words themselves, so they must be what should be heard.
- **`Text` does not accept `focusVisibleStyle`,** and `userSelect` is spelled `select`.
- **In a store app a Tamagui `Button` is not itself an accessibility element.** A screen reader and Maestro see its text, so `disabled` does not reach them. A button whose disabled state matters takes React Native's `accessible`.

## @expo/ui

- **`Host`'s `seedColor` brands the universal components, and one seed can't serve both schemes on iOS.** Pass `theme.primary.val`, which changes with the scheme, and set the filled button's label colour on iOS with `modifiers={[foregroundStyle(brandSeed[scheme].label)]}` (`brandSeed` is in `tamagui.config.ts`, `foregroundStyle` comes from `@expo/ui/swift-ui/modifiers`), or its text is always white. `.claude/rules/design-system.md` has the contrast figures.
- **The web `BottomSheet` names itself "Bottom sheet" and has no prop to change it**, so `RaisedPanel` sets the dialog's `aria-label`.
- **The web `BottomSheet` never unmounts after it closes,** and its overlay then swallows every click ([#365](https://github.com/ebh/andthen/issues/365)). Render it only while it is open.
- **iOS reverses a menu that opens upwards.** `menuOrder("fixed")` keeps the order. Tamagui's `Menu` can't pass it, so `ChoicePicker.native.tsx` uses the SwiftUI `Menu`.
- **SwiftUI names a font by its PostScript name.** `"SourceSerif4-Regular"` draws the serif. `"SourceSerif4_400Regular"`, the name `expo-font` registers and the web takes, falls back to the system font.

## Clerk

- **`CLERK_JWT_KEY` must be an RSA-2048 public key in SPKI PEM form** (`-----BEGIN PUBLIC KEY-----`).
- **`authorizedParties` can't serve both browsers and native apps.** With it, `verifyToken` rejects a token without `azp`, and native tokens have none. The Worker checks `azp` itself (`src/worker/http/sessionToken.ts`).
- **The store apps sign in with our own form on Clerk's hooks, not `<AuthView/>`.** `<AuthView/>` needs a native module, so it can't reach a build over the air, and the Clerk dashboard, not the app, would decide what the page offers.
- **Clerk's web form shows no message when the connection is down.** A press does nothing visible; this is a known limit.
- **Clerk's "Sign in" link on the sign-up step goes to Clerk's hosted page** unless `ClerkProvider` has `signInUrl`. The same prop on `<SignIn/>` does not change it.
- **Google sign-in in the store apps needs `expo-web-browser` and `expo-auth-session`,** which Clerk loads only when the button is pressed. It comes back to `andthen://sso-callback`, which the Clerk instance must list as a redirect URL.
- **The iOS simulator can't finish Google sign-in for an account that needs a passkey.** Finish the round trip on a real iPhone.
- **A store app with Google needs Sign in with Apple to pass iOS App Review** (Guideline 4.8). Android has no such rule and offers no Apple button.
- **On a device with no Apple Account, closing Apple's prompt is not a cancel.** Apple answers `ERR_REQUEST_UNKNOWN` (seen on the simulator), so the page says the sign-in failed.
- **The Apple hook uses Clerk's legacy resources; the email form and Google use the "future" ones.** Both work on the client's one sign-in and one sign-up, so after an unfinished Apple or Google sign-up the email form carries on that attempt.
- **Headless Chromium fails Clerk's bot check at sign-up, not at sign-in.** Headed Chromium passes both. The e2e tests run headless, so they cover anonymous journeys only.
