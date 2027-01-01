# Verification

Which check catches what, when it runs, and what it leaves for a person. Reach for the lowest level that can see the behaviour (`.claude/rules/testing.md`).

## The checks

| Check                | Command                                                     | Catches                                                                                                                                                                                          | Runs                                                                               | Does not catch                                                                                                            |
| -------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Format               | `pnpm format:check`                                         | Code and Markdown that oxfmt would lay out differently.                                                                                                                                          | Locally. CI, `check` job.                                                          | Anything about behaviour.                                                                                                 |
| Lint                 | `pnpm lint`                                                 | Rule breaks. oxlint runs first and owns every rule it implements. ESLint then runs the rules oxlint lacks.                                                                                       | Locally. CI, `check` job.                                                          | Behaviour. A rule can only flag code it can see.                                                                          |
| Typecheck            | `pnpm typecheck`                                            | Type errors across the app, Worker, service worker, tests, e2e and tooling (`tsc -b`).                                                                                                           | Locally. CI, `check` job.                                                          | Data that arrives untyped and is wrongly trusted. Parse it with Zod.                                                      |
| Unit tests           | `pnpm test` (Vitest project `unit`)                         | Wrong rules, branches and calculations in pure functions.                                                                                                                                        | Locally. CI, `check` job.                                                          | Rendering, HTTP and the database.                                                                                         |
| Component tests      | `pnpm test` (project `component`)                           | What a person sees and does on one screen, rendered in jsdom on react-native-web.                                                                                                                | Locally. CI, `check` job.                                                          | Real layout, scrolling and CSS: jsdom computes none. Native-only code.                                                    |
| Integration tests    | `pnpm test` (project `integration`)                         | HTTP statuses, guards, D1 writes and races, run against the Hono app with an in-memory D1.                                                                                                       | Locally. CI, `check` job.                                                          | The `StoryRoom` Durable Object (only `storyRoom.workerd.integration.test.ts` runs it, in workerd). Real D1 error text.    |
| Tools tests          | `pnpm test` (project `tools`)                               | Faults in the repo's own checks, such as `tools/verify/pathReferences.ts`.                                                                                                                       | Locally. CI, `check` job.                                                          | Not run under Stryker.                                                                                                    |
| Path references      | `tools/verify/pathReferences.ts` (inside the tools project) | A backticked path or link in a doc, rule, workflow, hook or config that matches no file.                                                                                                         | Locally. CI, `check` job.                                                          | Whether the doc's claim about the file is true.                                                                           |
| Heading links        | `tools/verify/headingAnchors.ts` (inside the tools project) | A link in a doc, rule or skill to a heading that its file does not have.                                                                                                                         | Locally. CI, `check` job.                                                          | A section named in quotes without a link.                                                                                 |
| Effect ban           | `tools/verify/effectBan.ts` (inside the tools project)      | A comment that switches off the lint rule against React effects.                                                                                                                                 | Locally. CI, `check` job.                                                          | A dynamic `import("react")`, and work done while rendering or in a ref callback.                                          |
| Coverage             | `pnpm test:coverage`                                        | A file in `src/ui` below 95% of lines or 75% of branches.                                                                                                                                        | Locally. CI, `check` job, with shuffled test order.                                | Whether a test asserts anything. It shows only that the code ran.                                                         |
| Mutation tests       | `pnpm stryker:changed` (a full run is `pnpm stryker`)       | Tests that run code but would pass if it were wrong. Breaks below an 80% mutation score.                                                                                                         | Locally. A project hook blocks raising a PR until a run has passed. Not in CI.     | A weak test that shares a helper or fixture without being changed. Wiring files outside `mutate` (`stryker.config.json`). |
| Legal versions       | `pnpm legal:check <base>`                                   | A merged legal document version that was edited, deleted or renamed.                                                                                                                             | CI, `check` job.                                                                   | The wording of a new version.                                                                                             |
| Legal review         | `pnpm legal:reviewed <file>...`                             | A new legal document version or help doc whose exact text has not been checked against `.claude/rules/legal-documents.md`.                                                                       | Locally. A project hook blocks a push or a PR raise without one. Not in CI.        | Whether the text should be approved: the owner decides that in the pull request. A push from outside Claude Code.         |
| Worker types         | `pnpm cf-typegen --check`                                   | `worker-configuration.d.ts` out of step with `wrangler.jsonc`.                                                                                                                                   | CI, `check` job. Fix with `pnpm cf-typegen`.                                       |                                                                                                                           |
| Build and bundle     | `pnpm build`, then `expo export --platform ios`             | A web build that fails, or a store app bundle that fails to build.                                                                                                                               | CI, `check` job.                                                                   | A crash at start-up: nothing here runs the bundle. The store app flows do.                                                |
| Links in built pages | `pnpm links:check`, after `pnpm build`                      | A link or `#fragment` on a page in `dist/` that leads to no built file and no app screen.                                                                                                        | Locally. CI, `check` job.                                                          | Links to other sites. Links the app draws in the browser.                                                                 |
| Release exports      | `pnpm check:release-export <folder>...`                     | The development device-token link in a release export: the iOS bundle or `dist/`.                                                                                                                | CI, `check` job.                                                                   | A release build made some other way.                                                                                      |
| Deploy dry runs      | `wrangler deploy --dry-run` for `preview` and `production`  | Invalid environment config.                                                                                                                                                                      | CI, `check` job.                                                                   | Missing credentials, secrets or remote state.                                                                             |
| Web end to end       | `pnpm e2e` (`e2e/web/`)                                     | What only a real browser shows: the live socket, the service worker, the push contract, real CSS layout and scrolling.                                                                           | Locally. CI, `e2e` job.                                                            | Safari, Firefox and real devices (Chromium only). Notifications from a real push service.                                 |
| Store app end to end | `pnpm maestro` (`e2e/store-app/`)                           | The store app on the iOS Simulator, as a release build: join, write, skip, leave, sign-in, opening a story from the list, stopping AI suggestions, deleting data, keyboard over the passage box. | Locally, on a Mac. CI, `store-app.yml`: on a pull request that can affect the app. | Android. A real device. What [the release build leaves out](#how-the-tested-app-differs-from-the-shipped-one).            |
| Manual checks        | By hand                                                     | Whatever a person must see: universal links, notifications on real devices, a production smoke test.                                                                                             | By hand, listed in [deployment.md](deployment.md#smoke-tests).                     | Anything not on the list.                                                                                                 |

`deploy.yml`, `native-build.yml` and `testflight.yml` build and deploy, and run no test suite.

## Before you push

`CLAUDE.md` lists the commands to run. CI repeats them, except Stryker, and adds the `e2e` job.

A test that fails only in CI may depend on order, because CI shuffles the tests. Vitest prints the seed, and `pnpm test --sequence.shuffle --sequence.seed=<seed>` replays it.

## Coverage

The floor is per file, because a component can be tested through the one that renders it, and no component may go unrun. It proves only that the code ran. A mutation run proves that a test asserted on it.

## Web end to end tests

Run `pnpm e2e:install` once to download Chromium. Each `pnpm e2e` run builds the app, makes a new local database and serves the build on a free port, so it never touches the data of `pnpm dev`. Run it once at a time in one worktree: two runs there share the database and `dist/`. On a failure, open `playwright-report/index.html` or `test-results/`. CI uploads both when the job fails.

## Mutation tests

Stryker puts small bugs into the source and checks that a test fails for each. What it leaves out is in [constraints.md](constraints.md#tests-and-stryker).

- **CI does not run it,** because it was the slowest job by far: over 20 minutes on average. So the "Protect main" ruleset must not require a `mutation` check.
  - Accepted risk: only a local run enforces the 80% score. [#215](https://github.com/ebh/andthen/issues/215) tracks running it on a self-hosted machine.
- **A full run starts cold in every fresh worktree** and can take over an hour, because its cached results belong to one checkout. Use `pnpm stryker:changed`.
- **The pull request hook guards against forgetting, not evasion.** It reads the record of the last pass and never runs Stryker. Comments in `tools/verify/mutationPassHook.ts` name most of the commands it can't see. It checks the session's working directory, not a `cd` target.
- **A gap:** a branch that weakens a test through a shared helper or fixture is not caught until the next full run.

## Store app end to end tests

[Maestro](https://maestro.mobile.dev) drives the installed store app on the iOS Simulator, as Playwright drives the web build. Android is not covered. The flows are in `e2e/store-app/`, one happy path per journey, as `.claude/rules/e2e-tests.md` asks of the web suite.

### Development builds and release builds

**Judge a change to a screen on a release build before calling it done.** A development build runs different code from the app people install, so it can pass where theirs fails.

| What differs                                                       | In development                                        | As people have it                            | What checks it                                                                                                                                                                                           |
| ------------------------------------------------------------------ | ----------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tamagui's compiler, which rewrites components (`tamagui.build.ts`) | Off                                                   | On                                           | iOS: the flows on a release build, and `tools/verify/flattenedAsChild.repo.test.ts` for the one known kind of fault ([constraints.md](constraints.md#tamagui)). Web: `pnpm e2e`, which runs `pnpm build` |
| React and React Native                                             | Development mode, with warnings and the reload banner | Production mode, compiled to Hermes bytecode | The flows on a release build                                                                                                                                                                             |
| Code behind `__DEV__` (`src/app/_layout.tsx`)                      | The device-token link works                           | Not in the app                               | `pnpm check:release-export`, and `pnpm dev:ios --release` refuses a bundle that has it                                                                                                                   |
| The Worker's address (`src/client/api/apiOrigin.ts`)               | `http:` allowed                                       | `https:` only                                | The flows on a release build, over https                                                                                                                                                                 |
| The service worker, the install prompt and web push                | Off (`NODE_ENV`)                                      | On                                           | `pnpm e2e` (`pwa.spec.ts`, `turnAlerts.spec.ts`)                                                                                                                                                         |
| `EXPO_PUBLIC_*` values, which Expo writes into the bundle          | From `.env` and `pnpm dev`                            | Production's                                 | `deploy.yml` checks the form of the values before an update. No flow runs with them                                                                                                                      |

To look at the web's production build yourself, run `pnpm build` with `pnpm dev` running, and open the Worker's address (`worker` in `.local/ports.json`) instead of the proxy's.

### How the tested app differs from the shipped one

`pnpm dev:ios --release` makes the app the flows run against in CI. It differs from the one in TestFlight in these ways:

- **The JavaScript goes in after the native build,** with the options an over-the-air update has.
- **It is signed ad hoc and claims no associated domain,** so universal links are not tested.
- **Over-the-air updates are off,** so checking for, downloading and applying one are not tested.
- **It talks to the local Worker,** over https, and to Clerk's development instance. The production address and Clerk key are not tested.
- **It is built for the simulator, with this machine's Xcode.** EAS builds the store app for a device, with its own.

### Release builds in CI

`store-app.yml` runs the flows against a release build and a local Worker, on a pull request that can affect the app.

- **The "Protect main" ruleset must not require it.** The workflow is filtered by path, a filtered workflow never reports, and a required check that never reports blocks the pull request for good.
- **It does not run on `main`, and no release waits for it,** because a run takes 20 to 45 minutes.
  - Accepted risk: a pull request can be merged past a failure, and two that pass alone can break the app together.
- **The first run on each pull request builds the native app.** GitHub keeps the cache per pull request.
- **When Clerk's development instance is down, the sign-in flow is skipped with a warning.**

### Running the flows

1. **Install Maestro** with `pnpm maestro:install`. It needs Java 17 or later on the `PATH`.
2. **Install the app** with `pnpm dev:ios --release`, or `pnpm dev:ios` for a development build, while `pnpm dev` runs in the same folder. To test a preview build instead, follow [Make a preview build from a clean clone](deployment.md#make-a-preview-build-from-a-clean-clone).
3. **Run** `pnpm maestro` for every flow, or `pnpm maestro test e2e/store-app/03-skip-the-turn.yaml` for one. Results and screenshots go to `.maestro-output/`.

- **Always go through `pnpm maestro`,** never the `maestro` binary or Maestro Studio. It bundles the scripts the flows run, seeds the stories some flows start from, and handles the prompts that can cover the app.
- **`API_ORIGIN` points the flows at another Worker,** which must be the one the app was built with. A flow that starts from a seeded story fails there, because only the Worker of `pnpm dev` gets them. Stories made against a preview build stay on the preview Worker.
- **`SIGN_IN_EMAIL` sets the address flow 06 signs in with,** and `--device <id>` before `test` picks another simulator.
- **On a development build a fault in an animation does not fail a flow.** The run puts React Native in its test mode, which skips animations, the text cursor and LogBox. The app it leaves open stays in that mode until it is opened again.

### Writing a flow

- **A flow opens `andthen://<storyId>`, never the https invite link.** Apple fetches the association file for https links ahead of time, so a flow can't depend on it. A person checks those ([Universal links](deployment.md#universal-links)).
- **The other writers act through the Worker's API,** with `subflows/second-writer.yaml`. A script can't fail a flow, so that subflow asserts that `output.secondWriterError` is empty.
- **Maestro's JavaScript engine is neither a browser nor Node.** It has no `fetch`, `Request` or `Response`, only a synchronous `http`. A script is an entry in `e2e/store-app/entries/`, with no Node built-in and no top-level await.
- **Match a name on the story page as `.?<name>.?`,** because invisible characters around it keep its direction.
- **Two writers in one story can't have the same display name,** so a flow makes one up for each run. A simulator whose user already has a default name starts with it filled in.
- **A wait for the network is 30 seconds,** because the CI runner is slow. Maestro counts a wait from the last tap or link, so a step in between uses it up. No network step is retried.
- **Type a name or an email with `subflows/type-in-field.yaml`, and a passage with `subflows/type-passage.yaml`.** On the CI runner, typed text can be lost or land out of order ([#556](https://github.com/ebh/andthen/issues/556)). The first subflow types the text again while it is wrong. The second does so only when the box is still empty.

### Running the store app on a simulator

`pnpm dev:ios [--release] [--ipad] [--keep]` takes a worktree from nothing to the app running on a simulator of its own, against the `pnpm dev` in the same folder. Start `pnpm dev` first.

- **A run starts from an erased simulator, signed out, unless you pass `--keep`.**
- **`--release` never reads Metro,** so run it again after each edit.
- **The first run for a native fingerprint builds the app,** which takes a few minutes. Every worktree shares the result.

## Manual checks

Some behaviour only a person can check. [Smoke tests](deployment.md#smoke-tests) lists the steps after a deploy. Unchecked behaviour is listed in [#562](https://github.com/ebh/andthen/issues/562) (the deployed Worker), [#90](https://github.com/ebh/andthen/issues/90) (web push), [#112](https://github.com/ebh/andthen/issues/112) (iPhone) and [#371](https://github.com/ebh/andthen/issues/371) (Android).

### Seeding a story

With `pnpm dev` running (and `pnpm db:migrate:local` done once), `pnpm dev:seed <state>` starts a story in that state and prints a web link, an app link and a device token. The token belongs to the writer the state is seen as ("me").

| State        | What it leaves                                                                                      |
| ------------ | --------------------------------------------------------------------------------------------------- |
| `holder`     | Me holding the turn, with only the opening written.                                                 |
| `not-holder` | Me having written once, so the other writer holds the turn.                                         |
| `long`       | The opening and 30 passages (about 2,300 characters), enough to scroll on a phone. Ends on my turn. |
| `left`       | Me having joined and left, so the link shows the rejoin offer.                                      |

Only a development build reads the token in the links. Open the web link in a private window: a page script can set the token's cookie only in a browser that has none yet.

`pnpm dev:web <state>` seeds a story and screenshots it in a real browser, signed in, at both sizes and in both themes. It needs `CLERK_SECRET_KEY` (`.dev.vars.example`). `testkit/browserWriters.ts` has the pieces for a check of your own.

### Cleaning up

`pnpm dev:clean` stops the processes and deletes the simulators that deleted worktrees left behind. It also deletes every Clerk test user more than an hour old, whichever worktree made it. `--dry-run` only lists them.

## Test helpers

- **Worker tests** use the helpers in `src/worker/testing/`: `createTestApp` for an app with a clock you control, `createBrowser` and `createPhone` to send requests as a browser or a store app, `signSessionToken`, and `gateLoads` to make requests race.
- **Story steps** (start, join, write, skip, leave) are written once, in `testkit/storySteps.ts`, for the integration tests, the Playwright specs and the Maestro scripts. A step takes a transport, a function from `Request` to `Response`, so the caller decides who is asking.
