# andthen.page

A group writes a story in turns. One Cloudflare Worker (Hono) serves `/api/*`, static assets serve the Expo web export, D1 holds all story data, and the `StoryRoom` Durable Object fans out live updates and runs the story's turn timeout alarm.

## Rules

- **Parse untyped data with Zod; never assert types.** `as`, `<T>x` and `!` fail lint, tests included. `as const` is fine. Untyped data means `req.json()`, `res.json()`, D1 rows (parse the result; no `.first<T>()`), WebSocket messages and AI output.
- **Shared contracts live in `src/shared/`**, pure and runnable in both Worker and browser. API request/response schemas go in `src/shared/api.ts`.
- **Keep Worker logic out of files that import `cloudflare:*`.** Those files can't run in Node, so Stryker can't mutate them. `src/worker/app.ts` holds the Hono app; `src/worker/index.ts` only re-exports it with `StoryRoom`.
- **Verification is first-class.** A refactor that makes it easier for agents and CI to verify a change and catch a regression is in scope, even when it changes no behaviour.
- **After changing bindings in `wrangler.jsonc`, run `pnpm cf-typegen`** and commit `worker-configuration.d.ts`. CI fails if it is stale.
- **A new D1 change is a new file in `migrations/`.** Never edit an applied migration.
- **A plan for a change to what is stored, sent or shown, or to who can see it, checks every legal document against `.claude/rules/legal-impact.md`.** Each document the change makes false gets a new version as a step in the plan, and the plan names the sentence that breaks. A document left alone gets a line saying why.
- **D1 tables are described by Zod in `src/worker/db/tableSchemas.ts`, and every database type is inferred from it.** Read `.claude/rules/database.md` before touching `src/worker/db/` or `migrations/`, and `.claude/rules/migrations.md` before writing a migration.

## Where things live

- `src/shared/`: validation, turn rules, API schemas. `src/worker/`: Hono app, `StoryRoom`, D1 access. `src/app/`, `src/ui/` and `src/client/`: the Expo app.
- Client layout: `src/app/` holds the Expo Router routes as thin re-exports and nothing else. Pages, components and their tests live in `src/ui/`, because Expo Router treats every file in `src/app/` as a route. Never create a root `app/` folder: Expo Router would then ignore one of the two. `src/client/` is plain logic with no UI: `api.ts` is the only code that calls `fetch` (Zod-parsed, failures as values); `live.ts` is the live-socket logic; `storyRules.ts` decides what the UI offers (e.g. whether to show skip, mirroring `skip` in `turnOrder.ts`). Vitest runs four projects (`vitest.config.ts`): `unit` (`*.test.ts`), `component` in jsdom (`*.test.tsx`, and `*.jsdom.test.ts` for a `.ts` test that needs a DOM), `integration` (`*.integration.test.ts`) and `tools` (`scripts/`). It aliases `react-native` to `react-native-web`.
- `src/service-worker/` is a thin shell for the service worker, built to `dist/sw.js` by `scripts/buildServiceWorker.ts`; the logic that registers it and applies updates lives in `src/client/services/appUpdate.ts`, where tests and Stryker reach it. `public/` holds the web app manifest and the `index.html` head that Expo exports with.
- `legal/<id>/v<n>.md` holds the terms of service, privacy policy and copyright terms, one file per version, registered in `src/shared/legalDocuments.ts`. A merged version is never edited (`pnpm legal:check`); see `.claude/rules/legal-documents.md`, and `legal-impact.md` for changes that can make a document false. `scripts/buildLegalPages.ts` renders them at build time to `/legal/<id>` (current) and `/legal/<id>/v<n>`; the service worker skips that prefix.
- Tests follow `.claude/rules/testing.md` and the level files it names. Unit tests sit beside the code (`*.test.ts`). Integration tests sit beside the module they exercise (`*.integration.test.ts`); Playwright e2e tests are in `e2e/` (`pnpm e2e`, run once `pnpm e2e:install`; CI runs them in their own job); `src/worker/testing/testEnv.ts` gives a Miniflare `env` with a fresh in-memory D1 and all migrations applied.
- Lint is oxlint first (owns every rule it implements, type-aware), then ESLint for what oxlint lacks. Add a rule to `.oxlintrc.json` if oxlint has it, else to `eslint.config.ts`.

## Before you push

`pnpm format:check && pnpm lint && pnpm typecheck && pnpm test:coverage` must all pass. `pnpm build` produces `dist/`, which the Worker serves.

Run `pnpm stryker:changed` with your changes committed. It mutates the source files the branch adds or changes, plus the source file beside each test it changes or deletes. A change to `stryker.config.json`, a Vitest config, Stryker or Vitest runs the whole `pnpm stryker`. A file that is only moved, or whose only edits are import and export module names, is not mutated. A branch with nothing in scope skips the run. In a `gh stack` stack the run takes the branch below as its base, so the diff starts at the parent, but only when every branch below it already has a PR; otherwise the base is `origin/main`. For any other stacked PR pass `--base origin/<parent>`. The hook checks the run against the branch the PR targets (`--base` of `gh pr create`, or the branch below in the stack) and denies `gh stack submit` while a branch above the current one has no PR: submit from the top branch, or raise each branch with `gh pr create --base`. A project hook blocks `gh pr create` and `gh stack submit` until the run has passed, and denies `gh stack link` and `gh pr create --head <other branch>`, which the run does not cover. Stryker breaks below an 80% mutation score. CI does not run it, so this is the only place it is enforced.

## Background

- `docs/design.md`: the principles every UI change is judged against, what each platform owns, the three layers (UI component, domain component, screen) and the component library. Read it before designing or changing any screen or UI component.
- `docs/domain.md`: the app's terms, each with one meaning, and the words reserved for planned features. Read it before naming a concept, type, table, route or UI label.
- `docs/brand.md`: how the app's name is written (`And then…` or `And then`), what `andthen.page` and `andthen` name instead, and the voice and tone of the app's words. Read it before writing the name anywhere, or any text a person sees: UI copy, a notification or a store listing.
- `docs/api.md`: the story and account routes, error statuses, request guards, how a request is identified (session token or cookie), write guards and test helpers (`createApp`, `createBrowser`, `gateLoads`). Read it before adding a route or changing how writes are guarded.
- `docs/database.md`: the generated diagram and per-table reference of the database, made from the table schemas and the migrated database. `pnpm db:docs` generates it; never edit it by hand. Read it before changing a table.
- `docs/deployment.md`: local vs preview vs production, first-time Cloudflare setup, the domain, smoke tests, accepted risks, and what is proven only locally. Read it before changing `wrangler.jsonc`, `deploy.yml`, how an environment is built or how the service worker is served.
- `docs/assets.md`: where images, icons, fonts, store art and files served at a fixed address live, how `pnpm install` makes the icons from `assets/brand/`, and the platform size rules. Read it before adding or changing any static file, and never edit a generated one.
- `docs/constraints.md`: what Stryker, Workers AI, the lint tools, the `__Host-` cookie, Expo, Tamagui and Clerk force on the code. Read it before changing the toolchain, test harness or cookie handling.
