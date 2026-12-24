---
name: manual-test-web
description: Gets a fresh worktree to signed-in, multi-writer screenshots of the web app in a real browser, with a seeded story. Use before judging any change to UI, navigation, sign-in, live updates or a Worker route a screen depends on, and whenever the user asks to try, run or screenshot the web app.
---

# Manual test on the web

Each step ends when its check passes; start the next one after.

1. **Start the dev servers.** In a fresh worktree run `pnpm install`, `pnpm build` (Wrangler needs `dist/`), `pnpm db:migrate:local` and, once per machine, `pnpm e2e:install` (needed when Playwright says `Executable doesn't exist`). Then run `pnpm dev` in the background, logging to a file, and keep its process ID. Done when `.local/ports.json` exists and the log has the line `Open http://localhost:<port>`. If the log shows `Address already in use`, another worktree started at the same instant: wait a few seconds and start `pnpm dev` again.
2. **Check the key.** A fresh worktree has no `.dev.vars`: copy the main checkout's with `cp "$(git worktree list | head -1 | cut -d' ' -f1)/.dev.vars" .`, and if that has none, stop and ask the owner to add the key there. `.dev.vars` needs `CLERK_SECRET_KEY=` with the development instance's `sk_test_` key (`.dev.vars.example` says why). The tools refuse any other key. The value must be unquoted with no spaces. Done when `grep -c '^CLERK_SECRET_KEY=sk_test_' .dev.vars` prints `1`; never print the value.
3. **Run the check.** `pnpm dev:web <state>`, with `holder`, `not-holder`, `long` or `left` (`docs/verification.md#seeding-a-story` says what each leaves). It seeds the story, opens it as the seeded writer and as a second writer who joins, signs the first in as a Clerk test user made for this run, and deletes that user afterwards. Done when it prints four `Screenshot:` paths and `The test user is deleted.`. The first run can take a minute while Metro bundles.
4. **Look.** Read each screenshot in `~/Downloads` (`web-<state>-phone-light.png`, `-phone-dark`, `-desktop-light`, `-desktop-dark`; a rerun overwrites them, so move a file you want to keep). Phone is 375px wide.
5. **Drive it yourself.** For a flow `pnpm dev:web` does not cover, write a throwaway script in your worktree, under a name `git status` shows, and delete it when done. It uses `openWriter`, `signIn` and `screenshotVariants` from `testkit/browserWriters.ts`, a Chromium from `chromium.launch()`, and the ports from `.local/ports.json`. One `openWriter` call is one writer with its own cookies. `tools/dev/seedStory.ts` has `seedStory` and `writerWith` (a writer's story steps sent with a device token of its own), and `tools/dev/devPorts.ts` has `parseDevPorts` and `originOf` for the proxy and Worker origins. Wrap any sign-in user in `withTestUser` (`tools/dev/clerkUsers.ts`) so it is deleted whatever happens.
6. **Check it on the production build.** `pnpm dev` leaves out Tamagui's compiler, its generated CSS (it uses the last build's), the service worker, the install prompt and web push. Run `pnpm build`, then open the Worker's address, `http://localhost:<worker port>` from `.local/ports.json`: it serves the build a deploy would. Use the screens the change touches again, in a new private window for each check, because the service worker keeps an old build. The device token in a `Web:` link does nothing there, so press Join. Done when they look and work as they did in step 4. `pnpm e2e` drives this same kind of build.
7. **Stop what you started.** Stop `pnpm dev` and its child servers with `pkill -P <pid>` then `kill <pid>`. Done when `.local/ports.json` is gone. If a run died halfway, `pnpm dev:clean` removes test users older than an hour.

## Gotchas

- The page must be reached as `http://localhost:<proxy port>`: only there is the device token cookie plain (`docs/constraints.md`). `openWriter` refuses another origin.
- Clerk shows the code boxes before it sends the code, and a code typed too early is refused. `signIn` waits for Clerk's `prepare_first_factor` answer; a script that signs in by hand must too.
- `waitForLoadState("networkidle")` never settles under `pnpm dev`, because of the live socket and Metro. Wait for an element.
- On the home page wait for the "Sign out" button, not the email: Clerk's card shows the email too.
- A test user has no password, so Clerk sends an email code, always `424242`. Plain `getByRole("button", { name: "Continue" })` also matches "Continue with Google"; use `exact: true`.
