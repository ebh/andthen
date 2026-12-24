# Verification

Which check catches what, when it runs, and what it leaves for a person. Reach for the lowest level that can see the behaviour (`.claude/rules/testing.md`).

## The checks

| Check                | Command                                                     | Catches                                                                                                                                                  | Runs                                                                               | Does not catch                                                                                                            |
| -------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Format               | `pnpm format:check`                                         | Code and Markdown that oxfmt would lay out differently.                                                                                                  | Locally. CI, `check` job.                                                          | Anything about behaviour.                                                                                                 |
| Lint                 | `pnpm lint`                                                 | Rule breaks. oxlint runs first and owns every rule it implements. ESLint then runs the rules oxlint lacks.                                               | Locally. CI, `check` job.                                                          | Behaviour. A rule can only flag code it can see.                                                                          |
| Typecheck            | `pnpm typecheck`                                            | Type errors across the app, Worker, service worker, tests, e2e and tooling (`tsc -b`).                                                                   | Locally. CI, `check` job.                                                          | Data that arrives untyped and is wrongly trusted. Parse it with Zod.                                                      |
| Unit tests           | `pnpm test` (Vitest project `unit`)                         | Wrong rules, branches and calculations in pure functions.                                                                                                | Locally. CI, `check` job.                                                          | Rendering, HTTP and the database.                                                                                         |
| Component tests      | `pnpm test` (project `component`)                           | What a person sees and does on one screen, rendered in jsdom on react-native-web.                                                                        | Locally. CI, `check` job.                                                          | Real layout, scrolling and CSS: jsdom computes none. Native-only code.                                                    |
| Integration tests    | `pnpm test` (project `integration`)                         | HTTP statuses, guards, D1 writes and races, run against the Hono app with an in-memory D1.                                                               | Locally. CI, `check` job.                                                          | The `StoryRoom` Durable Object (only `storyRoom.workerd.integration.test.ts` runs it, in workerd). Real D1 error text.    |
| Tools tests          | `pnpm test` (project `tools`)                               | Faults in the repo's own checks, such as `tools/verify/pathReferences.ts`.                                                                               | Locally. CI, `check` job.                                                          | Not run under Stryker.                                                                                                    |
| Path references      | `tools/verify/pathReferences.ts` (inside the tools project) | A backticked path or link in a doc, rule, workflow, hook or config that matches no file.                                                                 | Locally. CI, `check` job.                                                          | Whether the doc's claim about the file is true.                                                                           |
| Heading links        | `tools/verify/headingAnchors.ts` (inside the tools project) | A link in a doc, rule or skill to a heading that its file does not have.                                                                                 | Locally. CI, `check` job.                                                          | A section named in quotes without a link.                                                                                 |
| Effect ban           | `tools/verify/effectBan.ts` (inside the tools project)      | A comment that switches off the lint rule against React effects.                                                                                         | Locally. CI, `check` job.                                                          | A dynamic `import("react")`, and work done while rendering or in a ref callback.                                          |
| Coverage             | `pnpm test:coverage`                                        | A file in `src/ui` below 95% of lines or 75% of branches.                                                                                                | Locally. CI, `check` job, with shuffled test order.                                | Whether a test asserts anything. It shows only that the code ran.                                                         |
| Mutation tests       | `pnpm stryker:changed` (a full run is `pnpm stryker`)       | Tests that run code but would pass if it were wrong. Breaks below an 80% mutation score.                                                                 | Locally. A project hook blocks raising a PR until a run has passed. Not in CI.     | A weak test that shares a helper or fixture without being changed. Wiring files outside `mutate` (`stryker.config.json`). |
| Legal versions       | `pnpm legal:check <base>`                                   | A merged legal document version that was edited, deleted or renamed.                                                                                     | CI, `check` job.                                                                   | The wording of a new version.                                                                                             |
| Worker types         | `pnpm cf-typegen --check`                                   | `worker-configuration.d.ts` out of step with `wrangler.jsonc`.                                                                                           | CI, `check` job. Fix with `pnpm cf-typegen`.                                       |                                                                                                                           |
| Build and bundle     | `pnpm build`, then `expo export --platform ios`             | A web build that fails, or a store app bundle that fails to build.                                                                                       | CI, `check` job.                                                                   | A crash at start-up: nothing here runs the bundle. The store app flows do.                                                |
| Release exports      | `pnpm check:release-export <folder>...`                     | The development device-token link in a release export: the iOS bundle or `dist/`.                                                                        | CI, `check` job.                                                                   | A release build made some other way.                                                                                      |
| Deploy dry runs      | `wrangler deploy --dry-run` for `preview` and `production`  | Invalid environment config.                                                                                                                              | CI, `check` job.                                                                   | Missing credentials, secrets or remote state.                                                                             |
| Web end to end       | `pnpm e2e` (`e2e/web/`)                                     | What only a real browser shows: the live socket, the service worker, the push contract, real CSS layout and scrolling.                                   | Locally. CI, `e2e` job.                                                            | Safari, Firefox and real devices (Chromium only). Notifications from a real push service.                                 |
| Store app end to end | `pnpm maestro` (`e2e/store-app/`)                           | The store app on the iOS Simulator, as a release build: join, write, skip, leave, sign-in, opening a story from the list, keyboard over the passage box. | Locally, on a Mac. CI, `store-app.yml`: on a pull request that can affect the app. | Android. A real device. What [the release build leaves out](#how-the-tested-app-differs-from-the-shipped-one).            |
| Manual checks        | By hand                                                     | Whatever a person must see: universal links, notifications on real devices, a production smoke test.                                                     | By hand, listed in [deployment.md](deployment.md#smoke-tests).                     | Anything not on the list.                                                                                                 |

`store-app.yml` runs the store app flows; see [Release builds in CI](#release-builds-in-ci). Three more workflows run outside the `check` job. `deploy.yml` deploys to preview on a pull request, and applies migrations and deploys to production once CI passes on `main`. `native-build.yml` builds the simulator app and the Android APK on a pull request that changes the native setup. `testflight.yml` is started by hand. None of those three runs the test suites.

## Before you push

Run `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test:coverage`, then `pnpm stryker:changed` with your changes committed. CI repeats the first four, adds the e2e job, and does not run Stryker.

A test that fails only in CI may depend on order. CI shuffles the tests. Vitest prints the seed, and `pnpm test --sequence.shuffle --sequence.seed=<seed>` replays it.

## Coverage

`pnpm test:coverage` is `pnpm test` plus a per-file floor on `src/ui` (`test.coverage` in `vitest.config.ts`). Every file there must reach 95% of lines and 75% of branches. The floor is per file because a component can be tested through the component that renders it, and the floor makes sure no component goes unrun. It proves only that the code ran. A mutation run proves that a test asserted on it.

## Web end to end tests

Run `pnpm e2e:install` once to download Chromium. Each `pnpm e2e` run builds the app, creates a new local database in `.wrangler/e2e-state` and serves the build from the Worker on port 4173. It never touches the data of `pnpm dev`. A passing run ends with `N passed`. On a failure, open `playwright-report/index.html` or `test-results/`. CI uploads both when the job fails.

The suite has no retries, so a flaky test fails the run. Service workers are blocked by default, so route mocks work. The specs that test the service worker opt in.

## Mutation tests

Stryker injects small bugs into the source and checks that a test fails for each. A run breaks below an 80% score. `pnpm stryker:changed` mutates the source files the branch adds or changes, plus the source file beside each test it changes or deletes. A change to `stryker.config.json`, a Vitest config, Stryker or Vitest runs the whole of `pnpm stryker`. A branch with nothing in scope skips the run. What Stryker leaves out, and why, is in [constraints.md](constraints.md#tests-and-stryker).

- **Why CI does not run it.** It was the slowest job by far: about 22 minutes per CI run on average, and over 150 when the cache missed (measured from Actions run history in December 2026). The "Protect main" ruleset must not require a `mutation` check. Accepted risk: only a local run enforces the 80% score, and a production deploy does not wait for it. [#215](https://github.com/ebh/andthen/issues/215) tracks running it on a self-hosted machine.
- **Why a full run is slow.** The run is incremental (`incremental` in `stryker.config.json`), but its results file (`reports/stryker-incremental.json`, git-ignored) belongs to one checkout, so every fresh worktree starts cold. A cold full run over about 5,000 mutants was estimated at over an hour.
- **Why a scoped run keeps its own results file.** `pnpm stryker:changed` writes `reports/stryker-changed-incremental.json`. Stryker 10.1.1 has no flag to turn incremental mode off, and the shared file's cached results for files outside `--mutate` would dilute the score the 80% gate reads. A full run uses the shared file.

### The pull request hook

A project hook (`tools/verify/requireMutationPass.ts`, set in `.claude/settings.json`) blocks `gh pr create` and `gh stack submit` until the run has passed on the committed branch. It denies `gh stack link` and `gh pr create --head <other branch>`, which push or raise a branch the run did not cover.

- **Scope.** The hook takes its scope from the committed diff against the branch the PR targets (`<base>...HEAD`): `origin/main`, the `--base` of `gh pr create`, or the branch below in the `gh stack` stack. An untracked file or an uncommitted edit cannot change it.
- **It reads a record.** `pnpm stryker:changed` records the branch's patch ID after a pass on a clean tree. The hook checks that record and never runs Stryker.
- **It guards against forgetting, not evasion.** It does not catch `bash -c`, `eval`, keyword and group forms (`if`, `{ }`), the `time`, `command` and `env` wrappers, `gh api` pull request creation, or `gh -R owner/repo pr create`. It checks the session's working directory, not a `cd` target.
- **If the script is missing.** The hook commands in `.claude/settings.json` exit 2 when the script file is absent, because any other non-zero exit is non-blocking. Then only a command that looks like a raise is denied. The fallback matches `pr create`, `stack submit` and `stack link` with single spaces, so a tab between the words gets through.
- **A gap.** A branch that weakens a test without changing it, through a shared helper or fixture, is not caught until the next full run.

## Store app end to end tests

[Maestro](https://maestro.mobile.dev) drives the installed store app on the iOS Simulator, as Playwright drives the web build. The flows run against a development build or a release build, on a Mac and in CI. Android is not covered.

The flows are in `e2e/store-app/`, one happy-path flow per journey, as `.claude/rules/e2e-tests.md` asks of the web suite:

- share the invite link and join by the app's link (the phone joins a story another writer started, then starts its own and opens the share sheet)
- join and write (from the "Write your passage" button, with the keyboard still up when "Add to the story" is tapped)
- skip
- my stories after a relaunch
- leave and rejoin
- sign in with a Clerk test address (code 424242 on the development instance) and out again
- the keyboard over the passage box ("Add to the story" stays above the open keyboard, in a short story and in a long one, where "Write your passage" opens the keyboard)
- swipe back from a story to your stories
- open a story from its row in your stories, go back, and open another

### Development builds and release builds

**Judge a change to a screen on a release build before calling it done.** A development build is for working quickly. It runs different code from the app people install, so it can pass where theirs fails: a story's row once opened in every development build and did nothing on a phone.

| What differs                                                       | In development                                        | As people have it                            | What checks it                                                                                                                                                                                           |
| ------------------------------------------------------------------ | ----------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tamagui's compiler, which rewrites components (`tamagui.build.ts`) | Off                                                   | On                                           | iOS: the flows on a release build, and `tools/verify/flattenedAsChild.repo.test.ts` for the one known kind of fault ([constraints.md](constraints.md#tamagui)). Web: `pnpm e2e`, which runs `pnpm build` |
| React and React Native                                             | Development mode, with warnings and the reload banner | Production mode, compiled to Hermes bytecode | The flows on a release build                                                                                                                                                                             |
| Code behind `__DEV__` (`src/app/_layout.tsx`)                      | The device-token link works                           | Not in the app                               | `pnpm check:release-export`, and `pnpm dev:ios --release` refuses a bundle that has it                                                                                                                   |
| The Worker's address (`src/client/api/apiOrigin.ts`)               | `http:` allowed                                       | `https:` only                                | The flows on a release build, over https                                                                                                                                                                 |
| The service worker, the install prompt and web push                | Off (`NODE_ENV`)                                      | On                                           | `pnpm e2e` (`pwa.spec.ts`, `turnAlerts.spec.ts`)                                                                                                                                                         |
| `EXPO_PUBLIC_*` values, which Expo writes into the bundle          | From `.env` and `pnpm dev`                            | Production's                                 | `deploy.yml` checks the form of the values before an update. No flow runs with them                                                                                                                      |

On the web, `pnpm e2e` builds the app as a deploy does and drives that. To look at that build yourself, run `pnpm build` with `pnpm dev` running, and open the Worker's address (`worker` in `.local/ports.json`) instead of the proxy's.

### How the tested app differs from the shipped one

`pnpm dev:ios --release` makes the app the flows run against. It is a Release build, with these differences from the one in TestFlight:

- **The JavaScript goes in after the native build.** The native half is built once per fingerprint, with no JavaScript in it. Each run compiles this checkout's JavaScript into a copy with `expo export:embed`. The options (production, Hermes bytecode, Tamagui's compiler on) give the same bundle as `expo export`, which makes the over-the-air update. The command stops if the bundle is not Hermes bytecode, holds development code, or was not through Tamagui's compiler. Neither a store build nor an update is minified: Expo leaves that out for Hermes.
- **It is signed again**, ad hoc, because its contents changed. A simulator needs no certificate. It claims no associated domain, so universal links are not tested.
- **Over-the-air updates are off**, so a published update can't replace the JavaScript under test. Checking for an update, downloading and applying one are not tested.
- **It talks to the local Worker** over https, with Clerk's development instance. The production address and Clerk key are not tested.
- **It is built for the simulator, with this machine's Xcode.** EAS builds the store app for a device, with its own.

### Release builds in CI

`store-app.yml` builds the release app on a macOS runner, starts `pnpm dev` there, and runs the flows. It has no secrets and touches nothing deployed.

- **It runs on a pull request that can affect the app**, so a fault shows before the merge. The filter lists what can't affect the app, so a new file is covered by default. The "Protect main" ruleset must not require it: a filtered workflow never reports, and would block the pull request for good.
- **It does not run on `main`, and no release waits for it.** A run takes 20 to 45 minutes, and every web deploy and update would wait that long.
  - Accepted risk: a pull request can be merged past a failure, and two that pass alone can break the app together.
- **The native build is cached** by fingerprint, Xcode version and build recipe (`tools/dev/iosCommands.ts`). GitHub keeps the cache per pull request, so the first run on each one builds it. The JavaScript is never cached.
- **Nothing is retried.** A flow that fails once fails the run. A wait for the network is 30 seconds, because the runner is slow: the story list has taken 10 seconds after a launch there. Maestro counts a wait from the last tap or link, so a step in between uses it up.
- **Signing in is a step of its own.** Flow 06 needs Clerk's development instance. When Clerk is down (no connection, or a server error) the step warns and passes, so that an outage there does not fail every pull request. In every other case the flow must pass.
- **On a failure** the run keeps Maestro's screenshots and the Worker's log as an artifact.

How the flows are built:

- `subflows/` holds the steps the flows share, such as starting a story on the phone. `e2e/store-app/entries/` holds the TypeScript behind the scripts the flows run. `pnpm maestro` bundles it, with the story steps from `testkit/storySteps.ts`, into `e2e/store-app/scripts/` (git-ignored) before it starts Maestro. So run the flows through `pnpm maestro`, never the `maestro` binary or Maestro Studio on their own: the scripts are missing on a fresh checkout, and an old build runs old steps. Maestro's JavaScript engine is neither a browser nor Node: it has no `fetch`, `Request` or `Response`, only a synchronous `http` object, so the entry gives the steps a small stand-in for the two classes and sends their requests through `http`. A bundle must be one classic script with no Node built-in and no top-level await, and `tools/build/maestroScripts.test.ts` runs each one in a `vm` context that has none of those.
- A script cannot fail the flow: Maestro's engine settles the steps after the script returns, so a refused step cannot throw into the flow. `subflows/second-writer.yaml` asserts that `output.secondWriterError` is empty, and the script logs the reason.
- `e2e/store-app/config.yaml` fixes the order, so the first flow joins on a simulator whose user may still have no name.
- The phone's name is made up per run, because display names are unique across users. A simulator whose user already has a name keeps it. The rejoin flow taps "Rejoin as <name>" by pattern.
- The turn order, Skip and Leave are in the story's details, which the turn line in the header opens. `subflows/open-story-details.yaml` taps it.
- A name on the story page is wrapped in invisible characters that keep its direction, so a flow matches it as `.?<name>.?`.
- On a phone with nothing written, "Write your passage" stands in for the writing bar until the passage box has the focus. `subflows/type-passage.yaml` taps it first.
- The flows target on-screen text. Each field is found by its accessible name, which is its label.
- The other writers are device tokens the flow makes up (`e2e/store-app/entries/new-writer.ts`) and sends in `X-Device-Token`. The Worker creates the user on the first join.
- Joining opens the app's own `andthen://<storyId>` link. The share sheet sends the https link, which opens the app through universal links. Apple fetches the association file ahead of time, and the flows can't tap a link in another app. So no flow carries the shared link from one phone to another. Universal links are checked by hand (see [Universal links](deployment.md#universal-links)).

To run them:

1. **Install Maestro.** `pnpm maestro:install` downloads the pinned release (the version and SHA-256 are in `tools/dev/maestroInstall.ts`), checks the checksum and unzips it into `~/Library/Caches/andthen/maestro/<version>/`, with a `version` file written last. Every worktree shares that folder, so the download happens once per pinned version. `pnpm maestro` refuses to run when that file does not match the pinned version. It uses the `unzip` that macOS ships and installs nothing machine-wide. Maestro needs Java 17 or later on the `PATH`.
2. **Build the app and install it.** For a run against `pnpm dev`, run `pnpm dev:ios --release`, or `pnpm dev:ios` for a development build (see [Running the store app](#running-the-store-app-on-a-simulator)). Otherwise follow [Make a preview build from a clean clone](deployment.md#make-a-preview-build-from-a-clean-clone): `pnpm eas build --local --profile preview --platform ios`, then `xcrun simctl install booted <path to .app>` on a booted simulator. The app talks to the Worker its `EXPO_PUBLIC_API_ORIGIN` names. A run against a preview build creates its stories on the preview Worker. One against `pnpm dev` creates them in the local database.
3. **Run the flows.** `pnpm maestro` runs every flow in `e2e/store-app/`. With `pnpm dev` running in this folder it needs no setup: the flows use that Worker (`.local/ports.json`) and the simulator `pnpm dev:ios` made for this worktree. Set `API_ORIGIN` to run against another Worker, such as a preview one with an https origin: the flows call its API for the second writer, so it must be the origin the app was built with. Flow 07 starts from the seeded stories, which only the Worker of `pnpm dev` gets, so it fails against another Worker.
   - Against the Worker of `pnpm dev`, `pnpm maestro` first seeds a story in the `holder` state and gives the flows `SEED_STORY_ID`, `SEED_DEVICE_TOKEN` and `SEED_OTHER_NAME`. It seeds one in the `long` state too, as `SEED_LONG_STORY_ID`, `SEED_LONG_DEVICE_TOKEN` and `SEED_LONG_OTHER_NAME`. A flow starts from the first with `subflows/open-seeded-story.yaml`, and from the second by passing its values to that subflow. The seeded writer who holds the turn leaves, and the phone joins in their place. The flows never use the device-token link, which a release build does not have, so they run the same on both builds.
   - For the run it deals with three things that can cover the app at any moment. It marks iOS's "Speed up your typing" tip as already shown. It accepts iOS's "Open in “And then”?" prompt, which a new simulator shows for its first `andthen://` link, so no flow has to answer it. On a development build it also sets `IS_TESTING` for the apps the simulator opens, which puts React Native in its test mode. That leaves out the "Refreshing…" banner, whose window takes every tap while it shows, but also animations, the text cursor and LogBox. So on a development build a fault in an animation does not fail a flow, and the app a run leaves open stays in test mode until it is opened again. A release build has no banner and runs as people have it. All three need to know the simulator: the one `pnpm dev:ios` made, or the one `--device` names.
   - `SIGN_IN_EMAIL` in the environment sets the address flow 06 signs in with. Without it the flow uses a fixed test address.
   - Put Maestro's `--device <id>` (or `--udid`) before `test` to run on another simulator.
   - `pnpm maestro test e2e/store-app/03-skip-the-turn.yaml` runs one flow.
   - A `test` run always gets `API_ORIGIN`, the Worker's API level (`API_LEVEL`, from `src/shared/apiLevel.ts`) and an output folder. Any other Maestro command works as `pnpm maestro <command>`.
   - Results and failure screenshots go to `.maestro-output/`, which git ignores. `pnpm maestro` switches off Maestro's usage reporting and its upgrade notice.

### Running the store app on a simulator

`pnpm dev:ios [--release] [--ipad] [--keep]` takes a worktree from nothing to the app running on a simulator, against the `pnpm dev` in the same folder. Start `pnpm dev` first: the command reads Metro's port from `.local/ports.json`, and stops with a hint when nothing answers there, as `pnpm dev:seed` and `pnpm maestro` do for the Worker.

- **One simulator per worktree.** The first run makes it (`andthen-<worktree folder>`, an iPhone, or an 11-inch iPad Pro with `--ipad`, on the newest iOS runtime installed), boots it and records it in `~/Library/Caches/andthen/simulators.json`, which `pnpm dev:clean` reads. Later runs reuse it. Asking for the other kind replaces it.
- **The development client is built once per native fingerprint.** `expo prebuild` makes the git-ignored `ios/`, then `xcodebuild` builds a Debug app for the simulator, and the app is kept in `~/Library/Caches/andthen/builds/<fingerprint>/`. The fingerprint is the one `expo-updates fingerprint:generate --platform ios` prints, so a second worktree on the same native code installs the cached app instead of building. A build takes a few minutes. The app is signed ad hoc, because an unsigned one has no keychain entitlement and `expo-secure-store` fails in it.
- **`--release` runs the app as people install it.** It builds the Release configuration, compiles this checkout's JavaScript into it and installs that. It needs only the Worker of `pnpm dev`, never Metro, so run it again after each edit. [How it differs from the shipped app](#how-the-tested-app-differs-from-the-shipped-one) is above. The native half is cached like the development client, in `<fingerprint>-release-shell/`.
- **A release build reaches the Worker over https.** It refuses an `http:` address, and that rule stays. So `pnpm dev` also serves the Worker on an https port (`workerHttps` in `.local/ports.json`), with a certificate for `localhost` that it makes on this machine and keeps with its key in the git-ignored `.local/`. The command makes its own simulator trust that certificate. Nothing adds it to the Mac's keychain.
- **A clean start unless `--keep`.** The command shuts down this worktree's simulator, erases it and installs the app, so it starts as a new device, signed out of Clerk (the keychain survives an uninstall, so an uninstall alone would not do it). `--keep` boots the simulator as it is and leaves an installed development client alone. With `--release` it installs the new build over the old one and keeps its data.
- **The links.** For a development client the command opens `andthen://expo-development-client/?url=<Metro>` and runs `subflows/open-dev-client.yaml`, which taps iOS's "Open" prompt, the client's "Continue" and closes the developer menu.

## Manual checks

Some behaviour only a person can check. [Smoke tests](deployment.md#smoke-tests) lists the steps after a deploy, and [Proven only locally](deployment.md#proven-only-locally) lists what no run has shown on a deployed environment or a real device. Examples are notifications on real devices, universal links and sign-in on the deployed apps.

A change a person can see is not verified by passing tests alone. Run the app and use the screens the change touches, on a [release build](#development-builds-and-release-builds) before you call it done.

### Seeding a story

With `pnpm dev` running (and `pnpm db:migrate:local` done once), `pnpm dev:seed <state>` starts a story in that state and prints a web link, an app link and a device token. The device token belongs to the writer the state is seen as ("me"); another writer, with a token made up per run, takes the other part.

| State        | What it leaves                                                                                      |
| ------------ | --------------------------------------------------------------------------------------------------- |
| `holder`     | Me holding the turn, with only the opening written.                                                 |
| `not-holder` | Me having written once, so the other writer holds the turn.                                         |
| `long`       | The opening and 30 passages (about 2,300 characters), enough to scroll on a phone. Ends on my turn. |
| `left`       | Me having joined and left, so the link shows the rejoin offer.                                      |

The links carry `?devDeviceToken=<token>`. A development build applies the token before its first request, so the story opens as that writer: open the app link with `xcrun simctl openurl <simulator id> '<app link>'`. On the web the token becomes the device token cookie, which a page script can set only in a browser that has none yet, so open the web link in a private window. Only a development build does this: the root layout loads the code under `__DEV__`, and `pnpm check:release-export` fails CI when a release export contains the parameter name.

### Driving the web app

`pnpm dev:web <state>` runs a signed-in check in a real browser against the running `pnpm dev`. It seeds a story as above, opens it as the seeded writer and as a second writer who joins, and signs the first in through Clerk's own form as a test user made for the run. Then it screenshots the page at 375px and desktop width, light and dark, into `~/Downloads`, and deletes the user. It needs the development `CLERK_SECRET_KEY` in `.dev.vars` (`.dev.vars.example` says why) and refuses any key that is not `sk_test_`. `testkit/browserWriters.ts` has the pieces for a check of your own, and `.claude/skills/manual-test-web/SKILL.md` the steps.

### Cleaning up

`pnpm dev:clean` stops what deleted worktrees left running and removes what they made. `pnpm dev:clean --dry-run` prints the same list and changes nothing.

- **Processes:** `node`, `pnpm`, `workerd` and `esbuild` processes whose folder was a worktree of this repository that no longer exists. Nothing outside the worktrees folder, or in a worktree that still exists, is touched.
- **Simulators:** the entries of `~/Library/Caches/andthen/simulators.json` (`tools/dev/simulatorRegistry.ts` has the format) whose worktree is gone. Without the file it skips them.
- **Clerk users:** users whose every address is a `name+clerk_test@host` test address and that were made more than 60 minutes ago, so a flow running in another worktree keeps its user. Deleted through `@clerk/backend` when `.dev.vars` has `CLERK_SECRET_KEY`; `--dry-run` lists them. Without the key it says it skipped them, and it skips a key that is not a development (`sk_test_`) key.

## Test helpers

The Worker test helpers are in `src/worker/testing/`, and each says in a comment what it does. `createTestApp` builds the app with a clock you control, `createBrowser` and `createPhone` send requests as a browser or a store app, `signSessionToken` signs a session token, and `gateLoads` makes requests race. Starting, joining, writing, skipping and leaving a story are written once, in `testkit/storySteps.ts`, and the integration tests, the Playwright specs (`apiWriter` in `e2e/web/writers.ts`) and the Maestro scripts all send them. A step takes a transport, a function from `Request` to `Response`, so the caller decides who is asking: a `Browser` with its cookies, a `fetch` with a device token, or Maestro's `http`. The rules for writing a test are in `.claude/rules/testing.md` and the level files it names.
