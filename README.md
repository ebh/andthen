# andthen.page

A group writes a story together, one passage each, in turns.

- Someone starts a story with an opening passage and shares the link. Anyone with the link can join with a name.
- Writers take turns in a fixed turn order. A turn lasts 24 hours; if the writer doesn't write, the turn moves on. Anyone else in the story can skip the writer whose turn it is.
- The home page lists the stories you're in, a page at a time, so you don't need to keep the links. You can leave a story and rejoin it later from its link.
- Every open page updates live, with no reload.
- Signing in is optional. A signed-in writer sees the same stories, and gets the same "your turn" notifications, on every device.
- The writer whose turn it is can ask for three AI suggestions. A suggestion only fills the text box; the writer decides what to send.

It runs on Cloudflare: one Worker (Hono) serves `/api/*` and the React app's static files, D1 stores the stories, and a Durable Object (`StoryRoom`) pushes live updates. Suggestions come from Workers AI.

## Run it locally

Needs Node 26.13.0 and pnpm 12.16.1. No Cloudflare account or login is needed.

1. Install Node at the version in `.node-version` with any version manager that reads it (for example [fnm](https://github.com/Schniz/fnm): `fnm install && fnm use`), then install pnpm:
   ```sh
   npm install -g pnpm@12.16.1
   ```
2. Install the dependencies:
   ```sh
   pnpm install
   ```
   This also draws the app icons from `assets/brand/` (see `docs/assets.md`).
3. Create the local database tables (answer `y` if Wrangler asks to apply the migration):
   ```sh
   pnpm db:migrate:local
   ```
4. Start the app (the Expo dev server and the Worker behind one address). Wrangler warns that AI bindings "may incur usage charges"; that is expected, and nothing calls Workers AI unless you set `AI_REMOTE=1` (see below).
   ```sh
   pnpm dev
   ```
5. Open <http://localhost:5173>. Use `localhost`, not `127.0.0.1`: the login cookie only works without HTTPS on `localhost`.

What you should see: a form asking for your name and an opening passage. Start a story and the Worker creates it and sends you to `/<5 characters>`. That page, along with joining, the story itself and your list of stories, is not in the new app yet, so you land on the not-found page. The API behind them works; see [docs/api.md](docs/api.md).

Signing in works with no Clerk setup, because the committed `.env` holds the publishable key of the project's development Clerk instance. Sign-ups from your clone land in that instance. The app works without signing in. The same `.env` points the iOS simulator app at the local Worker with `EXPO_PUBLIC_API_ORIGIN=http://localhost:8787`.

Local data lives in `.wrangler/state`; delete that folder to start clean. Copy `.dev.vars.example` to `.dev.vars` to change local variables. To try the real model, see [docs/deployment.md](docs/deployment.md#trying-the-real-model-locally).

## Commands

| Command                 | Does                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| `pnpm dev`              | Expo dev server and the Worker (local D1, fake suggestions) on one address.               |
| `pnpm build`            | Export the web app into `dist/`, which the Worker serves as static assets.                |
| `pnpm db:migrate:local` | Apply `migrations/` to the local database.                                                |
| `pnpm format`           | Format with oxfmt (`format:check` only checks).                                           |
| `pnpm lint`             | oxlint (type-aware), then ESLint for the rules oxlint lacks.                              |
| `pnpm typecheck`        | `tsc -b` over the app, Worker, tests, e2e and tooling.                                    |
| `pnpm test`             | Vitest: unit tests, component tests and Miniflare-backed integration tests.               |
| `pnpm test:coverage`    | `pnpm test` plus a per-file coverage floor on `src/ui`.                                   |
| `pnpm e2e`              | Playwright in Chromium against a fresh build and database. Needs `pnpm e2e:install` once. |
| `pnpm stryker`          | Mutation tests over `src/shared`, `src/worker`, `src/client` and `src/ui`.                |
| `pnpm stryker:changed`  | Mutation tests over the source files the branch changes.                                  |
| `pnpm db:docs`          | Regenerate `docs/database.md` from the migrations and the table schemas.                  |
| `pnpm cf-typegen`       | Regenerate `worker-configuration.d.ts` from `wrangler.jsonc`.                             |

## Tests

- **Unit and integration (`pnpm test`).** Test files sit beside the code (`*.test.ts`) and in `test/`. They need no browser and finish in seconds. A passing run ends with `Test Files  N passed`.
- **End to end (`pnpm e2e`).** Run `pnpm e2e:install` once to download Chromium. Each run builds the app, creates a new local database in `.wrangler/e2e-state` and serves the build from the Worker on port 4173, so it never touches your `pnpm dev` data. A passing run ends with `N passed`; on failure, open `playwright-report/index.html` or `test-results/`.
- **Mutation (`pnpm stryker`).** Breaks if fewer than 80% of injected bugs are caught. CI does not run it, so run it yourself. A full run can take over an hour on a fresh checkout, so before a push run `pnpm stryker:changed` with your changes committed. It mutates only the source files the branch changes, and runs everything after a change to the Stryker or Vitest config or version.

Before you push: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test:coverage`, then `pnpm stryker:changed`. CI also runs the e2e job, checks that `worker-configuration.d.ts` is current (`pnpm cf-typegen`) and dry-runs both deploys.

## Environments and deploying

`wrangler.jsonc` has three setups: the top level is local development, `env.preview` and `env.production` are deployed. GitHub Actions deploys a pull request to preview and a green `main` to production. [docs/deployment.md](docs/deployment.md) covers first-time Cloudflare setup, the domain, a smoke-test checklist and the accepted risks.

## Native builds

The iOS and Android apps are built with EAS. With an Expo account (`pnpm eas login`), `pnpm eas build --local --profile preview --platform ios` (or `android`) makes an iOS simulator build or an Android APK on your machine, with no Apple or Google developer account. A preview build of `main` starts on the iOS simulator and is driven by the Maestro flows; a production build installed from TestFlight opens and loads a story on one iPhone. Android has not run. [docs/deployment.md](docs/deployment.md#native-builds) lists the profiles, the environment variables and the install steps.

## Known limits

Short story IDs are guessable, the preview Worker is public, and the real Workers AI call has not been run end to end. These and the other accepted risks are listed in [docs/deployment.md](docs/deployment.md#accepted-risks), and what was only proven locally under [Proven only locally](docs/deployment.md#proven-only-locally).

## Contact

Questions, feedback and reports: support@andthen.page.

## Licence

MIT. See [LICENSE](LICENSE).
