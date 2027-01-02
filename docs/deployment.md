# Deployment

The app is one Cloudflare Worker with static assets, a D1 database, a `StoryRoom` Durable Object and the Workers AI binding. The Worker code is the same in every environment. A second Worker with no code serves `go.andthen.page`: see [The second host](#the-second-host).

## Local, preview, production

|                  | Local                                 | Preview                                           | Production                             |
| ---------------- | ------------------------------------- | ------------------------------------------------- | -------------------------------------- |
| `wrangler.jsonc` | top level                             | `env.preview`                                     | `env.production`                       |
| Worker name      | `andthen-dev`                         | `andthen-preview`                                 | `andthen`                              |
| Address          | `http://localhost:5173`               | `andthen-preview.<account-subdomain>.workers.dev` | `https://app.andthen.page`             |
| D1               | local file in `.local/wrangler-state` | `andthen-preview`                                 | `andthen-prod`                         |
| Suggestions      | `AI_PROVIDER=fake`                    | `workers-ai`                                      | `workers-ai`                           |
| Cookie           | `andthen_bt`, no `Secure`             | `__Host-andthen_bt`                               | `__Host-andthen_bt`                    |
| Clerk instance   | development                           | development                                       | production                             |
| Deployed by      | nobody                                | `deploy.yml` on a pull request                    | `deploy.yml` after CI passes on `main` |

- **The build is the same for every environment, except the Clerk key.** The environment is chosen when you deploy, with `--env`. Migrations take `--env` too. [Deploying](#deploying) has the commands.
- **Preview is one shared Worker.** Every same-repo pull request deploys over the last one, and they all share the preview database. Treat it as a scratch space.
- **`pnpm dev` serves the styles of the last `pnpm build`,** because only `tamagui build` writes the CSS. Run `pnpm build` once on a fresh checkout.
- **Each worktree gets its own ports and database.** `pnpm dev` takes the next free port when the usual one is taken, and writes its choice to `.local/ports.json`.
  - A `pnpm dev` that is killed outright leaves that file behind.
  - Two servers started in the same instant can pick the same port. The second stops.
- **Worktrees share one sign-in in a browser profile,** because cookies ignore the port. Use a private window for each.

### Raising `MIN_API_LEVEL`

Raising it in `src/shared/apiLevel.ts` locks out every client below it: the next request gets 426 `client_outdated`, and the app shows the update screen.

- **On the web,** "Update now" brings the new version, because the app and the Worker deploy together. An open tab or a cached copy is what gets locked out.
- **In the store apps,** the update that fixes it is published a few minutes after the Worker deploys. A build whose native fingerprint differs from the update's needs a new store build, so check that one exists first.
- **On preview,** a raise locks out everyone using the preview until they reload.

## The service worker

`pnpm build` makes `dist/sw.js` after the Expo export. It caches the app shell, so pages load offline, and never the API. `src/service-worker/sw.ts` and `src/client/services/appUpdate.ts` say how a new build takes over. `pnpm dev` has no service worker.

- **Never add a `_headers` rule that caches `/sw.js`.** Browsers would keep an old build. Cloudflare's default, `max-age=0, must-revalidate`, is what it needs.
- **A missing file answers 200 with `index.html`,** because of the single-page fallback, so a broken deploy looks healthy. A build step that writes a file the app needs must fail when the file is missing, as `buildServiceWorker.ts`, `buildLegalPages.ts` and `buildHelpDocs.ts` do.
- **The legal pages and the help docs (`/docs/<name>`) are static files,** not app routes, and need the network. `/docs/support` is the support URL for the app store listings. `/docs/delete-account` says how to delete an account without first signing in to the app. `public/_redirects` sends their old addresses, `/support` and `/delete-account`, to them. `pnpm dev` serves neither the legal pages nor the help docs; `pnpm help-docs:dev` previews the help docs. The bare path `/legal` is a valid story ID.

## First-time Cloudflare setup

`andthen.page` is registered through Cloudflare Registrar, so its zone is already on Cloudflare's nameservers.

1. **Account.** Have a Cloudflare account on the Workers Free plan or better. `pnpm wrangler whoami` prints the account ID.
2. **API token** for CI: dashboard, My Profile, API Tokens, Create Token, Custom token. Limit it to your account and the `andthen.page` zone. Permissions:
   - Account, Workers Scripts, Edit
   - Account, D1, Edit
   - Account, Workers AI, Read (because the Worker binds `AI`)
   - Account, Account Settings, Read
   - Zone, Workers Routes, Edit (the custom domains `app.andthen.page` and `go.andthen.page`)
   - Zone, DNS, Edit (wrangler creates the domain's DNS record)
   - Zone, Zone, Read
3. **Databases.** After `pnpm wrangler login`, run `pnpm wrangler d1 create andthen-preview` and `pnpm wrangler d1 create andthen-prod`. Put each `database_id` in its environment in `wrangler.jsonc`. An ID is not a secret. A fork uses its own.
4. **GitHub environments and secrets.** Create the environments `preview` and `production`. Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as secrets of each environment, never of the repository.
   - The `preview` job runs a pull request's code while it holds the token, and only an environment secret keeps the production one out of its reach.
   - Limit `production` to the `main` branch. A required reviewer on it makes every deploy wait for you.
   - Give `preview` a narrower token if you can: only production needs the zone permissions.
   - Leave "Require approval" on for workflows from forks (Settings, Actions, General).
5. **workers.dev subdomain.** The first preview deploy needs one: dashboard, Workers & Pages, Subdomain.
6. **Workers AI budget.** On a paid plan only: dashboard, Manage Account, Notifications, add a Workers AI usage alert.

## Push keys

### Web Push keys

Each environment has its own VAPID key pair, so a leak in preview cannot send as production. For each of `preview` and `production`:

1. Run `pnpm vapid-keys`. Keep the private line out of shell history and logs.
2. Put the public key in that environment's `vars` in `wrangler.jsonc`, as `VAPID_PUBLIC_KEY`.
3. Store the private key, pasting it at the prompt: `pnpm wrangler secret put VAPID_PRIVATE_KEY --env preview` (or `production`).
4. Run `pnpm cf-typegen` and commit `worker-configuration.d.ts` if it changed.

- **Without the secret nothing crashes, and no browser is notified.** The logs say "Web Push is not configured".
- **Change both keys together.** Nothing detects a pair that doesn't match: the push service refuses each message, and the logs say `Push to <host> answered <status>`.
- **A new pair switches off every stored subscription,** and each browser must subscribe again. Rotate only when the private key leaks.
- **To receive a real push locally,** put a pair of your own in `.dev.vars` (`.dev.vars.example`).

### iOS push key

The iOS app's notifications go through Expo's push service, which signs with an APNs key held on EAS. Nothing in the repo or the Worker holds it. To make or replace it, run `pnpm eas credentials --platform ios` and open its Push Notifications menu. Android needs credentials of its own ([#275](https://github.com/ebh/andthen/issues/275)).

## Moderation

A report is stored, then emailed to the owner, who acts on it with `pnpm moderate`.

### The secrets

Each of `preview` and `production` has two, and they differ between the two:

- `MODERATION_SECRET` lets `pnpm moderate` in. Make one with `openssl rand -hex 32`; under `MODERATION_SECRET_MIN_LENGTH` characters refuses everyone. Keep it in a password manager, then paste it at the prompt: `pnpm wrangler secret put MODERATION_SECRET --env production` (or `preview`).
- `REPORT_INBOX` is where report emails go: `pnpm wrangler secret put REPORT_INBOX --env production`.

To set up the email, once:

1. Turn on Email Routing for `andthen.page`, so that mail can be sent from `reports@andthen.page`.
2. In the dashboard, open Compute, Email Service, Email Routing, Destination Addresses, add the inbox and confirm it from the email that arrives. The Free plan sends only to a confirmed address.
3. Set the two secrets.
4. Under the domain's Email Service settings, turn off "Enable email preview", so that Cloudflare keeps no copy of a report's text.

- **Without `REPORT_INBOX`, or with an address that isn't confirmed,** reports are still stored and the logs say "Report email not sent" with a code. `pnpm moderate` lists them.
- **Without `MODERATION_SECRET`,** every moderation request answers 401.
- **A sent email can still be filtered as spam.** Run `reports` now and then.

### The commands

`pnpm moderate --env <environment> <command> [id]`, with that environment's secret in `MODERATION_SECRET`. Running it with no arguments lists the commands.

- **`local`** finds the running `pnpm dev` in this folder. Give it a secret in `.dev.vars` (`.dev.vars.example`), where `pnpm dev` also logs each report email.
- **`preview`** also needs `MODERATION_PREVIEW_ORIGIN`, the preview Worker's `https` address on `workers.dev`.
- **`production`** asks for a typed `yes` before it changes anything.

### Illegal content

This covers child abuse material, a threat to someone's life, terrorism and anything else against the law. Child abuse material includes text and fiction: [Australian law](https://www.legislation.gov.au/C2004A04868/latest/text) covers material that describes someone who is, or is implied to be, under 18.

1. **If someone is in danger, call first:** 000 in Australia, or the police where the person is.
2. **Find the passage and its author,** also when a report email names them, because the email has no display name or account. `<story>` is the last part of the story's link. A writer with no passage is listed too. `WRANGLER_WRITE_LOGS=false` keeps the text out of wrangler's log files.

   ```sh
   WRANGLER_WRITE_LOGS=false pnpm wrangler d1 execute DB --env production --remote --json --command "SELECT p.id, u.id AS author_id, strftime('%Y-%m-%dT%H:%M:%SZ', p.created_at / 1000, 'unixepoch') AS written_at, p.text, (SELECT COALESCE(m.display_name, u.display_name) FROM participants m WHERE m.user_id = u.id AND m.story_id = '<story>') AS display_name, u.clerk_user_id FROM users u LEFT JOIN passages p ON p.author_id = u.id AND p.story_id = '<story>' WHERE u.id IN (SELECT user_id FROM participants WHERE story_id = '<story>') ORDER BY p.seq"
   ```

   If the author has a `clerk_user_id`, note the account's email address from Clerk before you remove anything, because deleting their data deletes the account.

3. **Hide each passage that breaks the law:** `pnpm moderate --env production remove <passage>`.
4. **Record what you need straight away.**
   - `remove` closes the passage's reports, so `reports` no longer lists them.
   - If the author deletes their data, the stored text and the reports are deleted. Suspending doesn't stop that.
   - An automatic report email holds one passage and lasts. For each passage no such email holds, save only its ID, author ID, time and text.
   - Note the display name.
   - Note the IP address, from `cf-connecting-ip` in the Workers log of the request that wrote the passage, which for an opening is the one that started the story. Logs last 7 days at most.
   - Make no other copy or screenshot, and send it to nobody but those below.
5. **Suspend the author:** `pnpm moderate --env production suspend <user>`. Then look for more of theirs in other stories, and do steps 3 and 4 for any:

   ```sh
   WRANGLER_WRITE_LOGS=false pnpm wrangler d1 execute DB --env production --remote --json --command "SELECT id, story_id, strftime('%Y-%m-%dT%H:%M:%SZ', created_at / 1000, 'unixepoch') AS written_at, removed_at, text FROM passages WHERE author_id = '<user>'"
   ```

6. **Report it,** at once if someone is in danger and otherwise within 24 hours. Send the text, the times, the story's link and what you noted.

   | What                  | Report it to                                                                                                                                                       |
   | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
   | Child abuse material  | Both the [ACCCE](https://www.accce.gov.au/report), led by the Australian Federal Police, and the [CyberTipline](https://report.cybertip.org/) in the United States |
   | Terrorism             | Australia's National Security Hotline, 1800 123 400, or +61 1300 123 401 from overseas                                                                             |
   | Other, in Australia   | Police, 131 444                                                                                                                                                    |
   | Other, somewhere else | The police of that country                                                                                                                                         |

7. **Keep the report emails, the saved rows and each reference number** for a year, or longer if an authority asks, then delete them. Once the reports are sent, check that they include the display name, email address and IP address, then delete your notes of those, because the privacy policy doesn't say we keep them. A removed passage's text stays in the database until its author deletes their data.

- **Child abuse material goes to both** because the ACCCE accepts reports where the offender or victim is in Australia, and the CyberTipline covers elsewhere.
- **If the ACCCE form won't take a written passage,** phone the Australian Federal Police on 131 237.
- **If the CyberTipline form won't,** phone 1-800-843-5678 in the United States. If it still isn't accepted, a case linked to the UK goes to the UK's National Crime Agency, which needs you to register first.
- **A case the CyberTipline takes isn't also sent to the National Crime Agency.** Stopping CyberTipline reports means registering with the agency.
- **A reported AI suggestion** has no passage or author. Report it if it belongs in the table, then `close` the report. With no report email, save its text from `reports` first.
- **No command removes a display name.** Suspend the user and report them. The name stays on all their passages, removed ones too ([#655](https://github.com/ebh/andthen/issues/655)).

## Clerk accounts

Two Clerk instances serve the three setups: the development instance serves local and preview, and the production instance serves `app.andthen.page`. A fresh clone needs no Clerk setup, and its sign-ups land in the project's development instance. The apps use no Clerk secret key. The Worker uses one for a single call, deleting the Clerk user of someone who deletes their account, and the dev tools take the development instance's (`.dev.vars.example`).

| Key                                  | Development and preview                            | Production                                                                  |
| ------------------------------------ | -------------------------------------------------- | --------------------------------------------------------------------------- |
| Publishable key, web                 | `.env`                                             | The variable `CLERK_PUBLISHABLE_KEY` on the GitHub `production` environment |
| Publishable key, store apps          | `.env`                                             | `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` in the EAS `production` environment     |
| Instance public key, `CLERK_JWT_KEY` | Local and `env.preview` `vars` in `wrangler.jsonc` | `env.production` `vars` in `wrangler.jsonc`                                 |

**The secret key** is a Worker secret in each of `preview` and `production`, with that environment's instance selected in the Clerk dashboard, under API keys. Paste it at the prompt:

```sh
pnpm wrangler secret put CLERK_SECRET_KEY --env preview
pnpm wrangler secret put CLERK_SECRET_KEY --env production
```

Without it, nobody signed in can delete their account: the request answers 500, nothing is deleted, and the Workers log names the missing secret. Deleting data without an account still works.

First-time Clerk setup:

1. **Create the application** in the Clerk dashboard, with a development and a production instance.
2. **Keep email verification on** for sign-up.
3. **Production DNS.** Add the DNS records the production instance lists for `andthen.page`, each as DNS-only (grey cloud), not proxied.
4. **GitHub variable.** Set `CLERK_PUBLISHABLE_KEY` to the production instance's publishable key, on the `production` environment.
5. **Instance public keys.** Fetch `/.well-known/jwks.json` from the instance's Frontend API domain and convert its RSA key to a PEM. In Node, `crypto.createPublicKey({ key: jwk, format: "jwk" }).export({ type: "spki", format: "pem" })` does it, where `jwk` is the entry of the `keys` array. Put the PEM in `CLERK_JWT_KEY`, with newlines written as `\n`, in the production block of `wrangler.jsonc`, then run `pnpm cf-typegen`.
6. **Google credentials.** Clerk's shared Google credentials work only in the development instance. A production instance with Google switched on and no credentials of its own sends people to Google's "Missing required parameter: client_id" page. Make credentials of your own, and keep the client secret out of the repo, chats and files: it goes only into the Clerk dashboard.
   - **Project and consent screen.** In Google Cloud (the free tier needs no billing account), create a project and open Google Auth Platform. Set the audience to External. Enter the app name `And then`. For the support email, use `support@andthen.page`, because Google shows the address to everyone who signs in. Google offers only the signed-in account's own address and Google Groups it manages, so first create a Google Account with that address (choose "Use your existing email"), give it the Owner role on the project, and set the support email while signed in as it. Under Branding, set the home page to `https://app.andthen.page` and the privacy policy link to `https://app.andthen.page/legal/privacy-policy`, and add `andthen.page` as an authorised domain. Leave the logo empty, because a logo can start Google's brand verification.
   - **Publish the app.** Under Audience, publish the app so its status is In production. A Testing app lets only listed test users sign in and expires their grant after 7 days. Google refuses to publish until the name, support email, home page and privacy policy link are set. Clerk asks Google only for the sign-in, email and profile scopes, which need no verification.
   - **OAuth client.** Under Clients, create a client of type Web application (not iOS: Clerk finishes the sign-in in a browser window). Add `https://app.andthen.page` as an authorised JavaScript origin. As the authorised redirect URI, add the value the Google connection shows as "Authorized Redirect URI" in the Clerk production dashboard (SSO connections, Google, with "Use custom credentials" on).
   - **Save in Clerk.** Paste the client ID and secret into that Google connection and save.
7. **Sign in with Apple.** The iOS app shows Apple's own sheet and Clerk's web form redirects to Apple, so the two need different setup. Clerk's web form shows the Apple button as soon as Apple is on, so switch it on in the production instance as the last step. The steps follow Clerk's guides for [web](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/apple) and [Expo](https://clerk.com/docs/expo/guides/configure/auth-strategies/sign-in-with-apple).
   - **Native app.** On each Clerk instance, under Native applications, register the iOS app with its App ID Prefix (shown on the App ID in the Apple developer account) and the bundle ID `page.andthen.app`, and keep the Native API on. Without it Clerk refuses the token from Apple's sheet. Keep the first and last name fields on and optional: the app passes on the name Apple gives at the first sign-in.
   - **Development instance.** Under SSO connections, add Apple and switch it on. Clerk's shared credentials are enough there, so the Services ID, the key and the relay below are for production only.
   - **App ID.** In the Apple developer account, under Certificates, IDs and Profiles, check that the App ID `page.andthen.app` has Sign in with Apple switched on.
   - **Start the Clerk connection.** In the production instance, under SSO connections, add Apple for all users and switch on "Use custom credentials", leaving "Enable for sign-up and sign-in" off and the form unsaved. Copy the two values it shows: the Return URL and the Email Source for Apple Private Email Relay. Keep the page open.
   - **Services ID.** Under Identifiers, add a Services ID. Open it, switch on Sign in with Apple and configure it: the primary App ID is `page.andthen.app`, the domain is the production instance's Frontend API domain, `clerk.andthen.page`, with no `https://`, and the Return URL is the one copied from Clerk.
   - **Key.** Under Keys, add a key with Sign in with Apple switched on, its primary App ID set to `page.andthen.app`. Note the Key ID and download the private key file. Apple lets you download it once. Keep it out of the repo, chats and logs: it goes only into the Clerk dashboard.
   - **Private email relay.** Under Services, configure "Sign in with Apple for Email Communication" and add the Email Source copied from Clerk as an email address. Wait until Apple shows the address as verified, and ask it to check again if it does not. Without it, mail that Clerk sends to a hidden address is not delivered.
   - **Save in Clerk.** Back on the Apple connection, enter the Services ID, the Key ID, the Team ID (from Membership details) and the whole private key file, including its BEGIN and END lines, then save.
   - **Switch Apple on.** Switch on "Enable for sign-up and sign-in" for the connection.

## Native builds

The iOS and Android apps are built with [EAS Build](https://docs.expo.dev/build/introduction/). With `--local` the build runs on your machine or a GitHub runner and uses none of Expo's monthly allowance. It still needs a free Expo account, because EAS keeps the build numbers. The app ID is `page.andthen.app` on both platforms and can't change.

| Profile       | Builds                                                   | Update channel | Needs                               |
| ------------- | -------------------------------------------------------- | -------------- | ----------------------------------- |
| `development` | Development client for the iOS simulator and Android APK | none           | Expo account                        |
| `preview`     | iOS simulator build and Android APK, shared by link      | `preview`      | Expo account                        |
| `production`  | Store builds; EAS raises the build number on each build  | `production`   | Apple and Google developer accounts |

- **`version` in `app.json` is the version people see.** Never edit a build number in a file: EAS holds them.
- **Check the store's minimum SDKs when upgrading Expo.** React Native sets Android's `targetSdkVersion`, and EAS's `auto` image sets Xcode. Do not pin an image in `eas.json`.
- **Run the EAS CLI as `pnpm eas …`.** It is a dev dependency. Never install it globally.
- **A new iOS capability is switched on by hand,** on the App ID in the Apple developer account, because the TestFlight workflow turns off EAS's capability sync (`testflight.yml` says why). Then delete the provisioning profile (`EXPO_NO_CAPABILITY_SYNC=1 pnpm eas credentials -p ios`, then Provisioning Profile: Delete), because an existing one keeps the capabilities it was made with. The app uses Sign in with Apple, Associated Domains and Push Notifications.
- **Apple requires a declared reason for each use of certain system APIs** and warns by email (`ITMS-91053`) after an upload that lacks one. Expo merges its libraries' declarations into the app's `PrivacyInfo.xcprivacy`, and they cover every use today, so `app.json` needs no `ios.privacyManifests`. After adding a library with native code or upgrading Expo, compare the manifests in the `.ipa` with the restricted APIs its binaries name.

Environment variables are set on EAS (`pnpm eas env:set`), one value per environment, and beat `.env`. Expo writes them into the JavaScript at build time.

| Variable                            | Value                                                                                                                                                                      |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_API_ORIGIN`            | The Worker's origin, such as `https://app.andthen.page`, with no path. Every profile but `development` needs `https`. A phone can't reach the `localhost` value in `.env`. |
| `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` | The Clerk key for that environment. Only `production` needs one: the rest use the key in `.env`.                                                                           |

### Updates

JavaScript-only changes reach an installed app over the air, from [EAS Update](https://docs.expo.dev/eas-update/introduction/). A change to native code needs a new store build, and [constraints.md](constraints.md#expo-and-the-worker) says what counts as one.

- **Every merge publishes one.** The `ota-update` job in `deploy.yml` publishes the iOS bundle after the production Worker deploys. Android is not published ([#387](https://github.com/ebh/andthen/issues/387)).
- **The job fails when no store build has this commit's native fingerprint,** because no installed app could run the update. Run `testflight.yml`, then re-run the `ota-update` job of the latest Deploy run. It looks for a finished submission, which means the upload to App Store Connect worked, not that Apple has processed the build.
- **To undo a bad update,** use `pnpm eas update:republish` or `pnpm eas update:rollback`.
- **To publish by hand,** run `node tools/build/ensureGeneratedCss.ts && pnpm eas update --channel production --environment production --platform ios --message "<note>"`. Without `--environment`, the update is built with the values in `.env`. Its fingerprint then matches no store build, so no phone gets it.
- **Each check sends Expo** an identifier made for that copy of the app, technical details about the app and, after a crash, the error text, which can hold words that were on screen. The privacy policy describes this.

### Make a preview build from a clean clone

1. Install as in the README, then log in to an Expo account: `pnpm eas login`.
2. Link the project once: `pnpm eas init`. A fork links its own project, which replaces the ID in `app.json`.
3. Add `EXPO_PUBLIC_API_ORIGIN` to the `preview` environment: `pnpm eas env:set preview --name EXPO_PUBLIC_API_ORIGIN --value <ORIGIN> --visibility plaintext`.
4. Build: `pnpm eas build --local --profile preview --platform ios` (or `android`). For iOS this needs Xcode and the Ruby in `.ruby-version` with the `fastlane` and `cocoapods` gems, because macOS's own Ruby is too old. For Android it needs the Android SDK and a JDK.
5. Install it.
   - iOS: unpack the `.tar.gz` and run `xcrun simctl install booted <path to .app>` on a booted simulator.
   - Android: run `adb install <file.apk>`, or copy the APK to the phone and open it.

### Builds on GitHub Actions

`native-build.yml` makes the preview builds for a pull request that changes the native setup, and keeps them as artifacts of the run. It needs the GitHub environment `native-preview`, with one secret: `EXPO_TOKEN`, an Expo [access token](https://expo.dev/settings/access-tokens). The `preview` EAS environment must hold `EXPO_PUBLIC_API_ORIGIN` first. `testflight.yml` and the `ota-update` job use the same GitHub environment.

### Ship an iOS build to TestFlight

The Apple credentials are on EAS, so nothing asks for an Apple login.

1. Run `gh workflow run testflight.yml --ref main`. It builds on Expo's servers, which uses the monthly allowance, and submits the build. Stopping a run does not stop the build on EAS, so a rerun can make a second one.
2. Wait for App Store Connect to process the upload, then answer any export-compliance question. The build then shows to the "Internal testers" group.
3. A tester must be a user of the App Store Connect team, be on the "Internal testers" list, and use that Apple Account in the TestFlight app. Otherwise they see no build.

To build by hand, run `EXPO_NO_CAPABILITY_SYNC=1 pnpm eas build -p ios --profile production`, then `pnpm eas submit -p ios --latest`. Without the variable, EAS turns Associated Domains off on the App ID and signing fails.

## The domain

The app lives on `app.andthen.page`. The bare `andthen.page` is kept for a later marketing page and redirects to the app until then.

- **`app.andthen.page` is a Workers custom domain,** declared in `env.production.routes`. The first production deploy makes its DNS record and certificate. Do not make the record yourself: wrangler refuses to take over an existing one.
- **Turn on "Always Use HTTPS" for the zone,** under SSL/TLS, Edge Certificates. Browsers refuse plain HTTP for every `.page` name, but other clients get the app over plain HTTP without it.

### Apex redirect

The redirect works only for `https://` addresses. To make it again, in the dashboard:

1. `andthen.page`, DNS, Records, Add record: type `A`, name `@`, IPv4 `192.0.2.1`, proxy status **Proxied**. No server uses that address: a redirect rule runs only for a proxied name, so the name needs a record.
2. Rules, Redirect Rules, Create rule, wildcard pattern:
   - Request URL: `https://andthen.page/*`
   - Target URL: `https://app.andthen.page/${1}`
   - Status code **301**, with **Preserve query string** ticked.

### The second host

`go.andthen.page` exists so that a tap on a page of `app.andthen.page` can open the app. iOS keeps a link to the host the person is already on in the browser. It is its own Worker, `andthen-go` in `wrangler.go.jsonc`, with static files from `go-pages/` and no code. The app would otherwise be served there too, under a second cookie.

- **`deploy.yml` deploys it in jobs of their own,** after the app in production. A failure there doesn't hold back the app. The first production deploy makes the domain's DNS record and certificate.
- **No installed build opens its links until one claims the host.** Its association file must have been live for a day before such a build is made, because Apple keeps a copy.
- **The page shows only when the app didn't open.** To look at it, run `pnpm build:go && pnpm wrangler dev --config wrangler.go.jsonc`.

## Deploying

`deploy.yml` deploys a pull request to preview, and `main` to production once CI passes. It migrates the database before the new Worker goes out, so the previous Worker runs against the new schema for a while (`.claude/rules/migrations.md`).

**Never go back to a Worker from before handovers.** It finds no user for a device that a handover linked, so a person's app would show none of their stories, and a sign-in that merges two users would fail. Fix forward.

**The first deploy** needs the Cloudflare, push key and Clerk setup above. Open a pull request, run the preview smoke tests, merge, add the apex redirect, then run the production smoke tests.

**To deploy by hand,** after `pnpm wrangler login`:

```sh
pnpm wrangler d1 migrations apply DB --env preview --remote
pnpm build && pnpm wrangler deploy --env preview
```

For production, use `production` in both places, and build with the production Clerk key. Without it nobody can sign in:

```sh
EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY="$(gh variable get CLERK_PUBLISHABLE_KEY --env production)" pnpm build
```

## Smoke tests

Preview, on the `workers.dev` URL, with two browsers (or a normal and a private window):

- [ ] Window A starts a story, agreeing to the terms of service when asked. The URL becomes `/<5 characters>`, the opening shows, and the browser has the `__Host-andthen_bt` cookie. After a reload, A is still a writer in the story.
- [ ] Window B opens the invite link, sees only the opening, the writers' names and a way to join, joins (agreeing to the terms of service), and gets the turn. Window A shows the join without a reload.
- [ ] B writes a passage. A shows it without a reload, and the turn moves to A.
- [ ] A asks for suggestions: up to three real ones appear, picking one fills the passage box, and nothing is sent. A fourth request in an hour shows the rate-limit message.
- [ ] A third window joins and skips the turn holder.
- [ ] With "Notify me when it’s my turn" on in one window, another passes it the turn, and the push arrives.
- [ ] `/legal/privacy-policy` and `/legal/privacy-policy/v1` load while signed out.
- [ ] `/support` and `/delete-account` redirect to a help doc while signed out, and each shows `support@andthen.page`. If a file were missing, the app would answer there with a 200.
- [ ] Sign in from Settings. The stories started before are still listed on the home page, and a second browser signed in to the same account lists them too. Sign out in Settings, and the home page lists nothing.
- [ ] Leave a window idle for a few minutes, then have the other write. The idle one still updates.
- [ ] The Workers logs show no `internal_error`, "Turn push failed" or `Push to … answered` line.

Production, on `https://app.andthen.page`: repeat the list above, and also:

- [ ] `curl -sI "https://andthen.page/abc12?x=1"` is a 301 to `https://app.andthen.page/abc12?x=1`.
- [ ] `curl -sI http://app.andthen.page` redirects to HTTPS.

Installed web app, on a real Android phone (Chrome) and a real iPhone (Safari):

- [ ] Android's "Install app" and the iPhone's "Add to Home Screen" give the right name and icon, and the app opens full screen.
- [ ] In airplane mode the app opens to the start page.
- [ ] After the next deploy, "A new version is ready." appears, "Update" reloads the app, and the notice does not return.

### Universal links

An invite link opens the iOS app because `public/.well-known/apple-app-site-association` names the app, and `app.config.ts` ties each build to its own Worker's host. A new link domain needs a new store build.

- [ ] `curl -i https://<host>/.well-known/apple-app-site-association` answers 200 with `Content-Type: application/json` and the JSON. Apple's copy at `https://app-site-association.cdn-apple.com/a/v1/<host>` matches it.
- [ ] On a real iPhone with a TestFlight build, a tap on an invite link in Messages opens the story in the app. iOS remembers a choice of "Open in Safari", so reinstall the app to reset it.
- [ ] On an iPhone without the app, the same link opens the story in Safari.
- [ ] `curl -i https://go.andthen.page/.well-known/apple-app-site-association` answers 200 with `Content-Type: application/json`. `https://go.andthen.page/open#x` shows how to get the app, and the `#x` goes from the address.

## Trying the real model locally

`pnpm dev` uses the fake provider and needs no login. To call Workers AI from your machine, which can cost money:

```sh
pnpm wrangler login
echo 'AI_PROVIDER=workers-ai' >> .dev.vars    # .dev.vars is gitignored
AI_REMOTE=1 pnpm dev
```

`AI_REMOTE` must be a shell variable. This path is untested.

## Accepted risks

### Access and abuse

- **Story IDs are guessable.** 5 characters from `[a-z0-9]` is about 60 million values, and the link is the only secret. Anyone who guesses an ID sees the story's opening passage and its writers' display names, and can join to read the rest. A 403 or a 404 tells them whether a story exists.
- **Nothing limits how fast stories are created or joined.** A Cloudflare rate-limiting rule on `POST /api/stories*` is the fix when it matters. A story holds at most 50 writers, so a leaked link can fill it but not grow it without bound.
- **The suggestion limit is per participant.** Someone who clears cookies and joins again gets a fresh allowance ([#167](https://github.com/ebh/andthen/issues/167)).
- **Nothing limits the report emails for passages.** A participant can report every passage of a story once, and each new report is an email.
- **Nothing limits how many push endpoints one user registers,** and each is posted to when that user gets the turn. Only the known push services' hosts are accepted.
- **A report of a suggestion can carry made-up text,** because suggestions aren't stored. `SUGGESTION_REPORT_LIMIT` caps one user in one story, so someone who joins many stories, or clears cookies and joins again, can send more.
- **Someone who accepts a stranger's link in a new app writes as that stranger,** who can read and delete what they join. The app asks first and shows the story. It ends when the person undoes it, signs in or brings in their own stories. If the stranger signs in first, those stories stay in the stranger's account and the person's app stops.
- **A merge brings a stranger's passages in as well.** Before you suspend someone, check in `handovers` and with the report's dates whether the passages came from a merge in the last day.
- **Whoever first uses a link or code that was passed on becomes its maker,** in a new app. The maker isn't told, and no page lists linked devices. Signing in on their own device ends it.
- **Another app on the same phone could run an app-started handover of its own.** The person would have to agree to it, and iOS names the app that asks.
- **A browser linked to an account by an app-started handover stays linked** after a sign-out in the app or a new password. Signing in and out in that browser ends it.
- **A suspended anonymous user can come back** by clearing cookies or reinstalling the app, which makes them a new user.
- **A suspended user can delete everything and come back,** with or without an account. Deleting clears the suspension with the rest, and nothing ties a later sign-up to it.
- **An acceptance of the terms in flight while its sender deletes their data can leave a new user** with no name and no text.
- **A store app push token is the only credential for it.** Anyone who holds one can replace it, delete it or push to that phone ([#278](https://github.com/ebh/andthen/issues/278)).
- **`/api/health` runs a D1 query for any caller,** so a monitor can use it.
- **The preview Worker is public and calls the real Workers AI.** Its database is its own, so it can't touch production stories.
- **Pull request code runs with the preview token.** Only people with write access can open such a pull request.
- **The Expo token can start store builds and publish updates.** Any same-repo pull request can use the `native-preview` environment that holds it, and the `main` check in `testflight.yml` guards against mistakes, not against someone with write access ([#262](https://github.com/ebh/andthen/issues/262)).
- **An update reaches every installed app within minutes of a merge** ([#396](https://github.com/ebh/andthen/issues/396)).

### Cost and capacity

- **On Cloudflare's Free plan the app stops working rather than run up a bill.** Past the allowances of Workers, D1, Durable Objects and Workers AI, requests fail. A paid plan has no hard spending cap, so before moving to one, add a daily cap on all suggestion requests.
- **The list of stories reads every story the user is in,** and pages only the response ([#134](https://github.com/ebh/andthen/issues/134)).
- **Old `suggestion_requests` rows are not cleaned up;** they go only with their user's data. The table needs a cleanup job before heavy use.
- **Preview's Clerk development instance is small.** It allows 100 users, and [100 emails and 20 text messages a month](https://clerk.com/docs/guides/development/testing/test-emails-and-phones). Past a limit, sign-up and sign-in can fail.

### What a person can lose

- **Clearing cookies loses an anonymous user's stories.** The cookie is the only link between them. The stories stay, and the writer can come back only as a new participant, through an invite link.
- **A story with no writers left is on no one's list.** Only someone who holds the link can reach it.
- **A deletion that Clerk didn't finish leaves an account that signs in but can't write,** because our data has already gone. Pressing "Delete my account" again finishes it.
- **A session lasts at most 7 days,** however active the user is. A longer one needs a paid Clerk plan.
- **Hiding your email from Apple makes a separate account.** Clerk joins sign-ins by email address, and Apple's "Hide My Email" gives another one.
- **An Apple Account with no email address probably can't sign in,** because both Clerk instances require one.
- **A push can be lost without the app knowing.** A push service that fails or refuses a message is logged and not retried.
- **"Update now" can switch notifications off.** With no waiting build to hand over to, it removes the service worker, and the browser's push subscription goes with it.
- **After a deploy, a tab with no service worker can go blank,** such as one in a private window, because the old build's files are gone. A reload fixes it.
- **An Android invite link opens the browser, not the app** ([#304](https://github.com/ebh/andthen/issues/304)). The person joins there, and the story never appears in the app.
