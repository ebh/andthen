---
name: manual-test-ios
description: Gets a fresh worktree to a first screenshot of the store app on the iOS Simulator, with a seeded story. Use before judging any change to UI, navigation, sign-in, live updates or a Worker route a screen depends on, and whenever the user asks to try, run or screenshot the iOS app.
---

# Manual test on iOS

Each step ends when its check passes; start the next one after.

**Judge the finished change on a release build** (step 7). A development build leaves out Tamagui's compiler and runs React in development mode, so a screen can work there and fail in the app people install (`docs/verification.md#development-builds-and-release-builds`).

1. **Start the dev servers.** In a fresh worktree run `pnpm install`, `pnpm build` (Wrangler needs `dist/`) and `pnpm db:migrate:local` first. Then run `pnpm dev` in the background, logging to a file, and keep its process ID. Done when `.local/ports.json` exists. If the log shows `Address already in use`, another worktree started at the same instant: wait a few seconds and start `pnpm dev` again.
2. **Seed a story.** Skip this and step 4 when the flow you run starts its own story. `pnpm dev:seed <state>`, with `holder`, `not-holder`, `long` or `left` (`docs/verification.md#seeding-a-story` says what each leaves). Done when it prints an `App:` link. Seed again for a second state.
3. **Start the simulator.** `pnpm dev:ios` (`--ipad` for an iPad, `--keep` to skip the erase and clean install). Run it in the background, logging to a file, and poll the log: it prints little until it ends. Done when the log shows `The app is running on simulator <udid>`; keep that UDID for the later steps. The first run on a machine builds the development client for a few minutes; a run with a cached build takes one to two minutes. Every run without `--keep` starts signed out.
4. **Open the story.** `xcrun simctl openurl <udid> '<App link>'` opens it as the seeded writer. Done when a screenshot (step 5) shows the story; if it still shows the home page or a spinner, take it again a few seconds later. `pnpm dev:ios` has already accepted iOS's “Open in “And then”?” prompt for this simulator. If it shows anyway, `pnpm maestro test e2e/store-app/subflows/open-seeded-story.yaml` seeds a `holder` story, taps Open, joins it and holds its turn. For a screen no seed reaches, drive the app with Maestro (step 6).
5. **Look.** `xcrun simctl io <udid> screenshot ~/Downloads/<what-it-shows>.png` and read the file. Name each file for its content, such as `story-holder-iphone.png`.
6. **Drive the app.** Run one flow with `pnpm maestro test e2e/store-app/<flow>.yaml`, or print the screen's accessibility tree with `pnpm maestro --device <udid> hierarchy`. A flow runs against this worktree's Worker and simulator by itself; `docs/verification.md#store-app-end-to-end-tests` lists what they do.
7. **Check it on a release build.** `pnpm dev:ios --release` compiles this checkout into the app as people install it, and starts it. Done when it prints `The release build of the app is running on simulator <udid>`. Use the screens the change touches again, and run the flows that cover them (step 6). A release build ignores the device token in the `App:` link, so press Join on the page the link opens, or open a story at your turn with `pnpm maestro test e2e/store-app/subflows/open-seeded-story.yaml`. It never reads Metro: run the command again after an edit. The first run on a machine builds the native half for several minutes.
8. **Stop what you started.** Stop `pnpm dev` and its child servers with `pkill -P <pid>` then `kill <pid>`, and run `xcrun simctl shutdown <udid>`. Keep the simulator itself: the next `pnpm dev:ios` reuses it, and `pnpm dev:clean` deletes it once the worktree is gone.

## Gotchas

- On a development build, a flow leaves the app open in React Native's test mode, with no animations, text cursor or LogBox. Before judging a screen after a flow, run `xcrun simctl terminate <udid> page.andthen.app` and open the story link again.
- A flow that fails after signing in leaves the simulator signed in, so the next signed-out flow fails at its first step. Run `pnpm dev:ios` again to start signed out.
- Other agents share `$TMPDIR`. Keep a throwaway flow inside your worktree, under a name `git status` shows, and delete it when done.
- Metro can serve a stale bundle after an edit in a worktree. Restart `pnpm dev` and run `pnpm dev:ios` again before judging a change.
