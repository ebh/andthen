# Constraints

What the tools and platforms force on the code, each with the file that carries it. Facts owned by another doc are linked, not repeated. Versions live in `package.json`.

## Tests and Stryker

- **Integration tests get bindings from `getPlatformProxy`** (`src/worker/testing/testEnv.ts`), with every migration applied to an in-memory D1. Use it, not `new Miniflare()`: the Miniflare in wrangler's dependencies changed its options shape.
- **`getPlatformProxy` cannot run a Durable Object class defined in the Worker.** A request that reaches `STORY_ROOM` fails with 500, and `StoryRoom` imports `cloudflare:workers`, which Node cannot load.
  - So `src/worker/storyRoom.ts` and `src/worker/index.ts` are outside Stryker's `mutate` list (`stryker.config.json`). Code there is never mutated.
  - **Every `*.native.ts` and `*.native.tsx` file is outside the list too** (`!src/**/*.native.{ts,tsx}`), because Node cannot load `expo-secure-store`, `expo-crypto` and the like. Keep them to wiring, with the logic in plain files.
  - `src/worker/storyRoom.workerd.integration.test.ts` runs it in workerd. Keep route and repo code in modules that never import `cloudflare:*` (see `CLAUDE.md`).
- **Stryker mutates every `.ts` and `.tsx` file under `src`** by convention, so a new file is in scope without editing the list. It leaves out tests, every `testing/` folder, the `.native` files, the two files above and the schema file below, plus three that hold only wiring: `src/app` (its routes only re-export, and `_layout.tsx` has no test), the `src/entry*.ts` files, and `src/service-worker`, whose logic lives in `src/client/services/pushHandlers.ts`.
  - **The `tamagui-style-props` ignorer** (`tools/verify/strykerStylePropIgnorer.ts`, set under `ignorers` in `stryker.config.json`) skips every mutant inside a JSX attribute that is a Tamagui styling prop. jsdom computes no layout, so no test can tell `gap="4"` from `gap="5"` and those mutants could never be killed. A styling prop is a name in Tamagui's `stylePropsAll`, a shorthand from `tamagui.config.ts`, or `size`, `variant` or `theme`. Handlers, `disabled`, `role`, `aria-*` and copy text are still mutated.
  - `src/worker/db/tableSchemas.ts` is mutated except its string and object literals (a `Stryker disable StringLiteral,ObjectLiteral` comment on its first line), because the description test and the drift test check them. Two mutants remain, one in the 0/1 flag and one in `.min(1)`, and the suite kills both. Because the module's code runs when it loads, each of its mutants reruns the whole suite.
  - `src/worker/db/typeSchemas.ts` is left out because no test loads it (only `import type` reaches it), so its mutants could not be killed.
- **Stryker runs only tests that import a mutated file** (`vitest.related`). A test that imports none is never run there, so a wrong expectation in it passes silently under `pnpm stryker`. `pnpm test` still runs it.
- **Stryker never runs the `tools` project** (the tests in `tools/`). Stryker runs from a sandbox under the gitignored `.stryker-tmp`, where `git ls-files` lists nothing, so `tools/verify/pathReferences.repo.test.ts` fails there. `vitest.config.ts` drops the project when `STRYKER_MUTATOR_WORKER` is set. The one `src` file a tools test imports, `src/shared/apiLevel.ts`, has its own test.
- **`stryker.config.json` must list `@stryker-mutator/vitest-runner` under `plugins`.** Under pnpm, Stryker finds no test runner otherwise.
- **CI does not run Stryker.** A run was far too slow for a CI job, so only a local run enforces the 80% score. [docs/verification.md](verification.md#mutation-tests) has the numbers, how to run it and the PR hook.
- **The `no-restricted-syntax` override in `eslint.config.ts` exists because oxlint has no such rule.** It enforces the database shape rules in `.claude/rules/database.md`.
- **Tests stay on Vitest's Node pool.** `@cloudflare/vitest-pool-workers` would pin an older Vitest.

## Workers AI

- **An `ai` binding is always remote.** `pnpm dev` runs wrangler with remote bindings off, so `env.AI.run()` throws, and local dev uses `AI_PROVIDER=fake`. The opt-in path is in `docs/deployment.md`, "Trying the real model locally".
- **The default model supports JSON-schema output** (`DEFAULT_AI_MODEL` in `src/worker/config.ts`), and so must any model set in `AI_MODEL` ([JSON mode docs](https://developers.cloudflare.com/workers-ai/features/json-mode/)).
  - The output is not guaranteed to match the schema: handle the "JSON Mode couldn't be met" error.
  - JSON mode cannot stream.
- **No real model call has been made.** See "Proven only locally" in `docs/deployment.md`.

## The session cookie

- **WebKit drops a `__Host-` cookie over plain HTTP**, even on `localhost`. Chromium stores it. So the cookie is `__Host-andthen_bt` (Secure, HttpOnly, SameSite=Lax) in preview and production, and plain `andthen_bt` without `Secure` on `http://localhost` only (`src/worker/http/cookies.ts`).
- **Over real HTTPS it is unchecked.** See "Proven only locally" in `docs/deployment.md`.

## Lint and format

- **An oxlint override replaces a rule's options and does not merge them.** The ban on effects is therefore repeated in each app override of `no-restricted-imports` in `.oxlintrc.json`.
- **oxlint owns every rule it implements, ESLint runs the rest** (`eslint.config.ts`). `eslint-plugin-oxlint` switches off in ESLint every rule that `.oxlintrc.json` runs. Oxlint lacks `@typescript-eslint/no-unnecessary-condition`, so ESLint runs that one.
- **`eslint-plugin-oxlint` must match oxlint's minor version.** It declares a peer range of that minor.
- **Type-aware oxlint uses typescript-go (TypeScript 7), while `tsc` and ESLint use TypeScript 6.** They may disagree on edge cases.
- **`typescript-eslint` caps the TypeScript version.** Check its peer range before raising TypeScript.
- **`as const` is allowed, other assertions are not.** `consistent-type-assertions` with `assertionStyle: "never"` flags `x as T` and `<T>x` in both linters, but not `as const`.
- **oxfmt formats Markdown too**, so `pnpm format:check` covers docs. It ignores `worker-configuration.d.ts` and `pnpm-lock.yaml`.

## pnpm

- **pnpm blocks dependency build scripts.** A package that needs a postinstall must be listed in `allowBuilds` in `pnpm-workspace.yaml`. Today `esbuild` and `workerd` run; `browser-tabs-lock` and `core-js` are listed as `false` so their scripts stay off.
- **`@tamagui/web` and `@tamagui/core` are direct dependencies.** pnpm's isolated linker does not hoist them for the others.
- **`metro-resolver` is a direct dependency, at the version Metro uses.** Tamagui's Metro plugin requires it from the project root when the compiler is on (`NODE_ENV` is not `development`). `pnpm exec` and `pnpm run` set `NODE_PATH`, which hides the gap, and so, we infer, does the CI `pnpm eas build --local` that passed. EAS's cloud Xcode bundle phase runs without it and failed with `Cannot find module 'metro-resolver/package.json'`. CI therefore runs the iOS export through `node` directly.

## Expo and the Worker

- **One package holds the Expo app, the Worker and `src/shared`.** `package.json` has `"main": "src/entry"`, and `src/entry.ts` and `src/entry.native.ts` import `expo-router/entry`; without it, `expo export` fails to find the app. Metro picks the `.native.ts` file for the store apps.
- **Hermes, the store apps' JavaScript engine, has no `Intl.Segmenter`.** `src/entry.native.ts` installs the `@formatjs/intl-segmenter` polyfill before any route loads, so the web bundle does not carry it. `src/entry.native.test.ts` checks that it splits text into the same graphemes as the Worker.
- **The type-check config is split so each side sees only its own globals** (`tsconfig.worker.json` has no DOM; `tsconfig.app.json` has DOM and JSX). `tsc` does not stop a Worker file importing `react-native`; only a lint rule could.
- **Routes in `src/app/` are thin re-exports.** Expo Router turns every file there into a route, so a test or a component there would pull Vitest into the Metro bundle. Layout is in `CLAUDE.md`.
- **`web.output` is `"single"`** (`app.json`), paired with `not_found_handling: "single-page-application"`. `"static"` throws React hydration error 418 on unknown paths.
- **`pnpm build` sets `WEB_EXPORT=1`, which turns off Expo Router's lazy web pages.** While a lazy page downloads, Expo Router draws nothing, so the whole window goes blank for about 300 ms. `app.config.ts` holds the setting because the same option in `app.json` changes the native fingerprint (see `runtimeVersion` below).
- **The Cloudflare Vite plugin's build drops `assets` from the generated Wrangler config**, so a Vite build plus `wrangler deploy` would ship a Worker with no static assets. The build is the Expo export, then `wrangler deploy --env <name>`; see `docs/deployment.md`.
- **Export under `dist/`.** Oxlint lints any other output folder.
- **`process.env.EXPO_PUBLIC_*` is typed `any`**, so `no-unsafe-assignment` fails on it. Parse it with Zod (`parseApiOrigin` in `src/client/api/apiOrigin.ts`). Metro inlines it only where the code reads `process.env.EXPO_PUBLIC_NAME` literally.
- **Platform differences sit behind `.native.ts` files, and the logic stays in plain files.** `src/client/platform/storeAppConnection.native.ts` imports `expo-secure-store` and `expo-crypto`, which Node cannot load, so it only wires them to `createDeviceTokenSource` and `parseApiOrigin`. The web `storeAppConnection.ts` is `null`. Tests of the native path mock `./storeAppConnection`.
- **React Native's `WebSocket` takes a third argument, `{headers}`, that the DOM type lacks.** `createSocket` in `src/client/services/storyLive.ts` types the constructor to accept it and passes it on both platforms; browsers ignore it.
- **`runtimeVersion` is the native fingerprint, so editing a file it covers retires every installed build for over-the-air updates.** Expo hashes the Expo config, the generated icon and splash images (`assets/generated/icon.png`, `splash-icon.png`, and `adaptive-icon.png` on Android) and every package with native code, so a new native package, a plugin option, new brand art, a change to `tools/build/renderIcons.ts` or a `@resvg/resvg-wasm` bump (they change the generated PNGs) gives a new hash and needs a new store build before updates reach people. `fingerprint.config.cjs` skips the `package.json` scripts and `.gitignore` on top of Expo's balanced preset, because neither reaches native code; hashing them forced a store build per tooling change. Expo reads only a `.js` or `.cjs` config, and the skips are string names because `@expo/fingerprint` is not a direct dependency. Check with `pnpm expo-updates fingerprint:generate --platform ios` before and after.
- **In a worktree, Metro can serve a stale bundle after an edit.** Restart `expo start` with `--clear` and relaunch the app before judging a change on the simulator.
- **Hermes has no global `crypto`.** Turn alerts could not be switched on in the store apps because `crypto.subtle.digest` threw ([#337](https://github.com/ebh/andthen/issues/337)). `src/client/api/api.ts` hashes a store app push token with `platformSha256`, which is `expo-crypto`'s `digest` in `src/client/platform/platformSha256.native.ts` and Web Crypto elsewhere. Shared code that must run in the apps takes the digest as a parameter (`Sha256` in `src/shared/pushSubscriptionId.ts`) and never reads `crypto` at import time.
- **The iOS app's Hermes has no `Array.prototype.toSorted`.** A story or a home page with stories crashed at `src/client/hooks/useBlocks.tsx` ([#344](https://github.com/ebh/andthen/issues/344)). `eslint.config.ts` bans `toSorted` in the files the apps bundle; the Worker runs on V8 and may use it. Sort a copy with `[...items].sort()` and disable `unicorn/no-array-sort` on that line. `toReversed`, `toSpliced`, `findLast`, `findLastIndex`, `Object.groupBy` and `Map.groupBy` are present (checked against the Hermes build that React Native 0.88 ships). A polyfill in `src/entry.native.ts` would have fixed the two calls but hidden a third from lint.
- **On iOS 26 a `headerStyle.backgroundColor` hides the native stack's large title.** `src/ui/shell/AppNavigator.native.tsx` leaves it unset.
- **The router paints an opaque iOS header white in both schemes.** A header with `headerTransparent: false` and no `headerStyle.backgroundColor` takes the `card` colour of the router's own theme, which the app does not set. `PlainHeader.native.tsx` gives it the page's colour, and `PageBar.native.tsx` sets it clear again, because the router keeps the options of the page before.
- **`expo start` rewrites `tsconfig.json`.** `tools/dev/dev.ts` sets `EXPO_NO_TYPESCRIPT_SETUP=1` to stop it.
- **React is pinned to the exact version Expo pins.** `expo install --check` flags any other.
- **The dev server and the Worker are different origins**, so the browser would hit CORS, `requireSameOrigin` and the `SameSite=Lax` cookie. `tools/dev/dev.ts` puts a proxy on one port; see `docs/deployment.md`.

## Tamagui

- **Components are used stock; only the theme is ours.** The rule and its limits are in `.claude/rules/ui.md`. A bug in a stock component is filed, not worked around, except one: every `Dialog.Close` is named "Dialog Close", so `AlertDialog.Cancel` and `AlertDialog.Destructive` take an `aria-label` equal to their text. The others are [#27](https://github.com/ebh/andthen/issues/27) (focus lands on `body` after a backdrop click) and [#28](https://github.com/ebh/andthen/issues/28) (the page behind a dialog stays exposed to screen readers).
- **The Metro plugin turns components into class names but never writes their CSS.** Only `tamagui build` does, so a plain `expo export` is unstyled. `pnpm build` wraps the export; see `docs/deployment.md`. `tamagui.build.ts` turns the compiler off in dev, so dev styles come from the `tamagui.generated.css` of the last build.
- **A Tamagui stack that is an `asChild` child can take no press in a release build.** The compiler turns a stack whose styles it can work out, theme and conditional values included, into a plain React Native `View`. It cannot see the props `asChild` adds as the app runs, and a `View` ignores `onPress`. A child that takes a press is a `Button`, an `Anchor` or React Native's `Pressable`, as in `RouteRowLink.native.tsx`. The compiler is off in development, so only a release build shows the fault. `tools/verify/flattenedAsChild.repo.test.ts` compiles the store app's `asChild` files as a release build does and fails on a flattened child.
- **`tamagui build` rewrites sources in place and restores them afterwards.** The restore was checked after normal and failing runs, not after a hard kill.
- **The app sets no animation driver in the Tamagui config.** One there would also animate the stock controls that carry a transition, such as `Switch` and `Progress`. `StoryDock` gives one to the bar that holds "Write your passage" through `Configuration`, from `platformAnimations`: Tamagui's React Native driver throws in a browser, and React Native has no CSS transitions.
- **The Tamagui docs are stale in two places.** `disableExtraction` is ignored by the Metro plugin, and the zero-runtime mode fails with "509 forbidden Tamagui module(s)".
- **`Menu` comes from `tamagui`, like every other component.** It is re-exported there, so the app has no direct dependency on the package behind it.
  - The parts are `Menu`, `Menu.Trigger` (with `asChild` on a `Button`), `Menu.Portal`, `Menu.Content`, `Menu.CheckboxItem` with `Menu.ItemIndicator`, `Menu.Item` and `Menu.ItemTitle`. It exposes `role="menu"`, `menuitem` and `menuitemcheckbox`, and the trigger gets `aria-haspopup="menu"`.
  - It renders in jsdom under the component-test setup, and opens on a plain `user.click`.
  - **The stock menu has no look of its own.** `Menu.Content` and the items draw nothing until given documented style props: a `background` fill and a `border-color` hairline on the content, and `bg="hover:highlight focus:highlight"` on each item. Without them the menu is invisible text over the page.
  - **A pseudo state is a clause in the value string**, as in the v6 note below: `focusStyle` and `hoverStyle` are not props.
  - **In the apps, menu items must be direct children of `Menu.Content`.** The native adapter finds `Menu.Item` and `Menu.CheckboxItem` by their `displayName`, so an item inside a wrapper component is dropped and the menu is empty. Each item also takes a `key`, which the adapter uses as the item's id; without one React warns that two children share the key `null`.
  - **A disabled item shows `data-disabled`**, not the `disabled` attribute.
- **iOS draws only colour, background and underline on a `Text` inside a `Text`.** It ignores a `filter`, padding and rounded corners there.
- **iOS ignores `aria-label` on a `Text` inside a `Text`.** VoiceOver gets one element for the paragraph, named by all its words, and one for each nested `role="button"`, named by the words in it. So the words must be what should be read.
- **`focusVisibleStyle` and `userSelect` are not accepted on `Text`.** The stand-in keeps the browser's own focus ring, which shows in both themes.
- **In the v6 config, tokens take no `$` prefix and only shorthands are allowed.** Media conditions go inside value strings. Unitless numbers inside those strings work on the web and in the iOS app, checked on an iPad simulator in portrait and landscape (the `md` condition applies from 768pt wide); Android is not verified.

- **In a store app a Tamagui `Button` is not itself an accessibility element**: a screen reader and Maestro see its text, so `disabled` does not reach them. A button whose disabled state matters takes React Native's `accessible`.

## @expo/ui

- **`Host`'s `seedColor` is the only brand input the universal components take.** On iOS it is the SwiftUI tint, on the web a generated colour scale, on Android a Material 3 scheme.
  - **One seed cannot serve both schemes on iOS.** A tint is used as text on the page (outlined buttons, the picker, a collapsible's title) and as a fill under white text. Brand 600 (`#1f5c4d`) is 6.9:1 on the light page and 7.8:1 under white text, but only 2.25:1 on the dark page. Brand 300 (`#7fc4a8`) is 8.7:1 on the dark page, but white text on it is 2.0:1. Pass a seed per scheme and set the filled button's label colour.
  - **The filled `Button` takes its label colour from a `foregroundStyle` modifier.** `Button` has no label colour prop, but `modifiers={[foregroundStyle(seed.label)]}` (from `@expo/ui/swift-ui/modifiers`) changes it. Without it, a `borderedProminent` button draws white text, so dark brand 300 gets the 2.0:1 white label. Checked on the iOS 26 simulator in light and dark with `brandSeed` as the seed and label: the dark label (`#171a18`) shows on brand 300, and light keeps the pale label on brand 600. The modifier is a SwiftUI one, so it applies on iOS only.
- **The web `BottomSheet` names itself "Bottom sheet".** The universal `BottomSheet` passes no title to the web `BottomSheetDialog`, whose `accessibleTitle` prop defaults to that name, and `BottomSheet` has no prop to set it ([#343](https://github.com/ebh/andthen/issues/343)). `RaisedPanel` therefore sets the dialog's `aria-label` itself (`platformSheetDialog.ts`), and marks the sheet's heading for the first focus, which would otherwise go to the first button. The iOS and Android sheets take no name from us.
- **The web `BottomSheet` never unmounts after it closes** ([#365](https://github.com/ebh/andthen/issues/365)). `BottomSheetDialog` sets its mounted state to true on the first open and never back. Its overlay then stays on the page at `opacity: 0` with `pointer-events: auto` and swallows every click, and its content stays reachable by screen reader and keyboard. On the web, `RaisedPanel` therefore draws the sheet only while it is open, which costs the closing animation. A store app keeps the sheet and what it held until it has slid away.
- **iOS turns a menu that opens upwards around.** The first choice then sits at the bottom, out of view in a long menu. `menuOrder("fixed")` keeps the order. Tamagui's `Menu` has no way to pass it, so `ChoicePicker.native.tsx` uses the SwiftUI `Menu` directly.
- **SwiftUI text names a font by its PostScript name.** `fontFamily: "SourceSerif4_400Regular"`, the name `expo-font` registers, fell back to the system font on iOS; `"SourceSerif4-Regular"` drew the serif. The web takes the registered name.
- **Adding or upgrading a native package such as `@expo/ui` changes the native fingerprint.** Installed builds take no over-the-air update until a new store build ships.

## Clerk

- **`@clerk/backend` `verifyToken` runs under workerd**, and with `jwtKey` it checks the signature with no network call (`src/worker/http/sessionToken.ts`, `src/worker/storyRoom.workerd.integration.test.ts`).
- **`CLERK_JWT_KEY` must be an RSA-2048 public key in SPKI PEM form** (`-----BEGIN PUBLIC KEY-----`). `src/worker/testing/sessionToken.ts` makes one per test run.
- **Clerk's origin check cannot serve both browsers and native apps.** With `authorizedParties` set, `verifyToken` rejects a token without `azp`; without it, `azp` is never compared. Native tokens carry no `azp`, so the Worker checks `azp` itself (`src/worker/http/sessionToken.ts`) and takes a token without one only from a request with `X-Device-Token` (`docs/api.md`).
- **`@clerk/expo` works on web through `@clerk/expo/web`**, with `routing="hash"` and `withSignUp` (`src/ui/screens/SignIn.tsx`). `tokenCache` is undefined on web.
- **The store apps sign in with our own form on Clerk's hooks, not `<AuthView/>`.** `useSignIn` and `useSignUp` in `@clerk/expo` 4.15 are the "future" API: calls return `{ error }` instead of throwing, and a sign-in or sign-up is finished with `finalize()`. `src/client/services/emailSignIn.ts` holds the calls, so Stryker reaches them; `EmailSignIn.tsx` holds the fields. `<AuthView/>` needs a native module, so it can't reach a build over the air, and it shows whatever methods the Clerk dashboard enables, so the dashboard, not the app, would decide what the page offers.
- **A new account needs a password of at least 15 characters and an emailed code.** That is the Clerk instance's setting; `MIN_PASSWORD_LENGTH` in `src/client/services/emailSignIn.ts` repeats it so the form refuses a short password before calling Clerk. An address that already has an account signs in with a code alone.
- **Clerk draws input and button borders as box-shadows at a fixed 11% opacity of `colorBorder`.** In dark mode a dark `colorBorder` disappears, so `colorBorder` maps to the theme's text colour.
- **Clerk's own CSS outranks a plain `appearance.elements` override of a border or a shadow.** Those repeat `&`, as many times as it takes to match Clerk's selector. `elevation: "flush"` removes the card's shadow.
- **Clerk's web form shows no message when the connection is down.** A press does nothing visible; this is a known limit.
- **One `localization` key labels the main button on every step**, so it says "Continue" throughout. With two providers shown, Clerk shortens their labels to the provider's name; the `socialButtonsBlockButtonManyInView` key writes them out in full. Clerk marks `localization` as experimental.
- **Clerk's "Sign in" link on the sign-up step goes to Clerk's hosted page** unless `ClerkProvider` has `signInUrl`; the same prop on `<SignIn/>` does not change it.
- **Google sign-in in the store apps needs `expo-web-browser` and `expo-auth-session`.** Clerk loads both when the button is pressed. On web, `expo-web-browser` only silences Clerk's "expo-web-browser not available" warning, because Clerk's web form signs in by redirecting the page. The store apps start Google with `useSSO` from `@clerk/expo/experimental`, the variant for the future API that the email form uses. It opens an in-app browser sheet and comes back to `andthen://sso-callback`, which the Clerk instance must list as a redirect URL. The iOS simulator can reach Google's page but not finish the sign-in: an account that requires a passkey falls back to a QR code that needs Bluetooth, which the simulator lacks, and the sheet's web process can crash. Finish the round trip on a real iPhone.
- **Clerk's shared Google credentials work only on the development instance.** Production uses the project's own (`docs/deployment.md`, "Clerk accounts"). A production connection without them sends people to Google's "Missing required parameter: client_id" page.
- **A store app with Google needs Sign in with Apple to pass iOS App Review** (Guideline 4.8), so the iOS app offers both. Android has no such rule and offers no Apple button.
- **Clerk's native Apple hook (`useSignInWithApple` from `@clerk/expo/apple`) does not activate the session.** The caller calls `setActive`, and a failure there is a failed sign-in. Before Clerk has loaded it returns no `setActive`. It throws for every error but a closed sheet.
- **That hook answers a closed sheet and an unfinished sign-in alike,** with no session. Attempt statuses do not tell them apart, because the client keeps the last attempt of any method. An unfinished sign-in has made a new attempt, with a new id, and a closed sheet has not (`src/client/services/appleSignIn.ts`).
- **On a device with no Apple Account, closing Apple’s prompt is not a cancel.** Apple answers `ERR_REQUEST_UNKNOWN` (seen on the iOS Simulator), so the page shows that the sign-in failed.
- **The Apple hook uses Clerk's legacy resources; the email form and Google use the "future" ones.** Both work on the client's one sign-in and one sign-up. The future `signUp.password` updates a sign-up that already has an id instead of creating one, so after an unfinished Apple or Google sign-up the email form carries on that attempt.
- **Apple's button has no disabled state.** `AppleSignInButton` wraps it in a view that takes its touches and reads as a disabled button while another method runs. Apple draws the label, so the button takes the height the Google button was laid out at, which grows when large text wraps Google's words.
- **Headless Chromium fails Clerk's bot check at sign-up, not at sign-in.** Signing in by the email-code route works headless. Headed Chromium passes both, so the e2e tests cover anonymous journeys only.

## Not checked

- Android beyond a successful export.
- A real device, a screen reader, and Firefox and WebKit for the app. Tamagui's `AlertDialog` has the same gap.
- A real `beforeinstallprompt`. Headless Playwright never fires it, so tests send a synthetic event, and the "Install the app" button is to be checked by hand on a real Android device.
- The compiler's restore after a hard kill of `tamagui build`.
