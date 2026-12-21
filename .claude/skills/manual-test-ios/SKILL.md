---
name: manual-test-ios
description: Gets a fresh worktree to a first screenshot of the store app on the iOS Simulator, with a seeded story. Use before judging any change to UI, navigation, sign-in, live updates or a Worker route a screen depends on, and whenever the user asks to try, run or screenshot the iOS app.
---

# Manual test on iOS

Each step ends when its check passes; start the next one after.

1. **Start the dev servers.** Run `pnpm dev` in the background and keep its process ID. Done when `.local/ports.json` exists. In a fresh worktree run `pnpm build` first (Wrangler needs `dist/`) and `pnpm db:migrate:local`.
2. **Seed a story.** `pnpm dev:seed <state>`, with `holder`, `not-holder`, `long` or `left` (`docs/verification.md#seeding-a-story` says what each leaves). Done when it prints an `App:` link. Seed again for a second state.
3. **Start the simulator.** `pnpm dev:ios` (`--ipad` for an iPad, `--keep` to skip the erase and clean install). Done when it prints `The app is running on simulator <udid>`. The first run in a worktree builds the development client for a few minutes; a run with a cached build takes about a minute.
4. **Open the story.** `xcrun simctl openurl <udid> '<App link>'` opens it as the seeded writer. `pnpm dev:ios` has already accepted iOS's “Open in “And then”?” prompt for this simulator. If it shows anyway, `pnpm maestro test e2e/store-app/subflows/open-seeded-story.yaml` seeds a `holder` story, taps Open and shows it. For a screen no seed reaches, drive the app with Maestro (step 6).
5. **Look.** `xcrun simctl io <udid> screenshot ~/Downloads/<what-it-shows>.png` and read the file. Name each file for its content, such as `story-holder-iphone.png`.
6. **Drive the app.** Run one flow with `pnpm maestro test e2e/store-app/<flow>.yaml`, or print the screen's accessibility tree with `pnpm maestro --device <udid> hierarchy`. A flow runs against this worktree's Worker and simulator by itself; `docs/verification.md#store-app-end-to-end-tests` lists what they do.
7. **Stop what you started.** Stop `pnpm dev` by its process ID and run `xcrun simctl shutdown <udid>`. Keep the simulator itself: the next `pnpm dev:ios` reuses it, and `pnpm dev:clean` deletes it once the worktree is gone.

## Gotchas

- Metro can serve a stale bundle after an edit in a worktree. Restart `pnpm dev` and run `pnpm dev:ios` again before judging a change.
