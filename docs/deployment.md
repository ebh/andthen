# Deployment

The app is one Cloudflare Worker with static assets, a D1 database, a `StoryRoom` Durable Object and the Workers AI binding. `wrangler.jsonc` describes three setups. The Worker code is the same in all of them.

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

- **The build is the same for every environment; the environment is chosen when you deploy.** `pnpm build` exports the Expo web app into `dist/`: the wrapped command `WEB_EXPORT=1 tamagui build --target web ./src/ui -- expo export --platform web --output-dir dist`. Plain `expo export` leaves the app unstyled, because only `tamagui build` writes the CSS. `wrangler.jsonc` points `assets.directory` at `dist/`, and `pnpm wrangler deploy --env preview` (or `production`) uploads it with the Worker. `/api/*` reaches the Worker first; any other path that is not a file in `dist/` gets `index.html`, and the app shows its not-found page.
- **Migrations take `--env` too.** `deploy.yml` runs them before the build and the deploy.
- **Local runs two servers behind one address.** `pnpm dev` (`tools/dev/dev.ts`) starts Metro (the Expo dev server) and `wrangler dev --local`, then proxies `localhost:5173`: `/api/*`, including the live WebSocket, goes to the Worker and everything else to Metro. One origin keeps the API's same-origin check and the cookie working. The compiler is off in dev, so styles come from the generated `tamagui.generated.css` of the last `pnpm build`; run it once on a fresh checkout. The e2e run is different: it builds, then serves `dist/` from `wrangler dev --local` on port 4173.
- **Each worktree gets its own ports and its own database.** `pnpm dev` gives the proxy, the Worker, Metro, the wrangler inspector and the Worker's https address, which a release build of the store app needs, their usual ports (5173, 8787, 8081, 9229 and 8443) when they are free, and the next free port otherwise, so a second worktree can run `pnpm dev` at the same time. It prints the proxy's address and records all five ports in `.local/ports.json` at the worktree's root (`parseDevPorts` in `tools/dev/devPorts.ts` reads it back), and removes the file when it stops. A `pnpm dev` that is killed outright leaves the file behind, so treat it as current only while that worktree's server runs. The choice happens once at start, so two servers started in the same instant can pick the same port; the second then fails to bind and stops. Wrangler's local D1 lives in `.local/wrangler-state`, which `pnpm db:migrate:local` also uses. A database made by an earlier `pnpm dev` stays in `.wrangler/state` and is not read; run `pnpm db:migrate:local` for the new one. `.local/` is git-ignored. Metro gets `EXPO_PUBLIC_API_ORIGIN` set to this worktree's Worker, which beats the committed `.env`.
- **Worktrees share one sign-in in a browser profile.** Cookies are scoped to the host, not the port, so `localhost:5173` and `localhost:5174` read and write the same session cookie. Two worktrees opened in one browser profile share a sign-in, and signing in or out on one changes the other. Use a separate browser profile or a private window for each, or sign in again after switching.
- **A leftover `.wrangler/deploy/config.json` breaks wrangler.** Builds of the earlier Vite client wrote it, and it points at a `dist/andthen_dev/wrangler.json` that no longer exists. Delete `.wrangler/deploy/` once if wrangler reports a missing redirected configuration.
- **Preview is one shared Worker.** Every same-repo pull request deploys over the last one, and they all share the preview database. Treat it as a scratch space.

- **Raising `MIN_API_LEVEL`** (in `src/shared/apiLevel.ts`) locks out clients below it: their next request gets 426 `client_outdated` and the app shows the update screen. The app and the Worker deploy together, so only a client that loaded the old app earlier is affected: an open tab or a cached copy, which the service worker keeps (see "Offline and updates"). On the update screen, "Update now" replaces the old app through the service worker, so the user does not have to clear anything. Preview is shared, so a raise there also locks out everyone using the preview until they reload.

Dry runs (no login, nothing uploaded): `pnpm build && pnpm wrangler deploy --dry-run --env preview`, then the same with `--env production`. CI does both on every push.

## Offline and updates

The app is installable and its pages load offline. A service worker, `dist/sw.js`, does this. `pnpm build` makes it after the Expo export: `tools/build/buildServiceWorker.ts` bundles `src/service-worker/sw.ts` and fills in the list of files to precache. The page registers it in a production build only (`src/client/services/appUpdate.ts`), so `pnpm dev` has none.

- **What it caches.** The app shell: `index.html`, the hashed files under `_expo/static/`, the fonts and the two tab icons (`icon.svg`, `favicon.ico`). Any page address gets the cached `index.html`, except `/api/*`, `/legal/...` and `/support`. Nothing else is cached at run time, so API calls, including the live socket, always go to the network.
- **How a new build reaches users.** A deploy changes `dist/sw.js`. The browser checks for it when a page becomes visible and once an hour, and installs it beside the old one. The new build then waits: it does not take over by itself, so a page never changes under a reader. The page shows "A new version is ready." with an "Update" button. When one tab updates, every other open tab gets the new worker too, so each of those offers the button as well and only has to reload. Tapping it, or "Update now" on the update screen, tells the new build to take over, and the page reloads under it. If no build is waiting, or it does not take over within 10 seconds, the page removes the service worker and every cache and reloads from the network.
- **`/sw.js` must never be served stale.** Cloudflare serves static assets with `max-age=0, must-revalidate`, which is what a worker script needs. Do not add a `_headers` rule that caches it.
- **The single-page fallback hides a missing `/sw.js`.** A path that is not a file in `dist/` gets `index.html` with a 200, so without `dist/sw.js` the deploy looks healthy and browsers reject the registration only on the user's device. `buildServiceWorker.ts` therefore fails the build if `dist/sw.js` is missing or empty, or if the precache list lacks `index.html`, a file under `_expo/` or a font.
- **A build that cannot fetch all its files does not install.** Another deploy can land while a browser installs a build, and its scripts are then gone. The worker refuses a web page sent in place of a file under `_expo/`, and any error (`src/client/services/precachedFile.ts`), so the old build stays in use and the next check installs the newer one.
- **A tab on an old build is reloaded when it needs a file that is gone.** A deploy removes the old build's files, and the single-page fallback answers for them with a web page. The new build's service worker sees that when a tab asks for a script, and answers with one that reloads the tab once (`src/client/services/staleTab.ts`). A tab with no service worker, such as in a private window, stays blank until its reader reloads it.
- **Legal pages skip the fallback.** The legal documents are static HTML under `dist/legal/` (`/legal/<id>` and `/legal/<id>/v<n>`, made by `tools/build/buildLegalPages.ts`). The worker's `navigateFallbackDenylist` skips `/legal/...`, so those navigations reach the network and not the cached `index.html`. A missing page would otherwise get `index.html` with a 200, so `pnpm build` fails if one is missing. They are not precached and need the network. `pnpm dev` does not serve them; only a build served by `wrangler` does. The bare path `/legal` is not a page: it is a valid story ID.
- **The support page skips the fallback too.** `https://app.andthen.page/support` shows how to contact the operator, and it is the support URL for the app store listings. It is the static file `public/support.html`, and `navigateFallbackDenylist` names its path. It is not precached, so it needs the network. If the file were missing, `/support` would answer with `index.html` and a 200, so check for the address on the page, not the status. `e2e/web/pwa.spec.ts` does.
- **The same worker shows "your turn" notifications.** `src/service-worker/sw.ts` also handles `push` and `notificationclick` (logic in `src/client/services/pushHandlers.ts`). The "Notify me when it’s my turn" switch needs this worker registered, so it exists only in a production build. iOS and iPadOS need the app added to the Home Screen first (iOS 16.4 or later); in a browser tab there the page shows a hint instead. See "Push" in `docs/api.md`.
- **Installing from the story page.** Where the browser offers to install the app (Chromium, including Android), the story rail shows an "Install the app" button. `src/client/services/appInstall.ts` listens for `beforeinstallprompt` from page load, in a production build only, and drops the offer once it is used or the app is installed. iPhone and iPad have no such offer, so the notifications switch there explains Add to Home Screen instead.
- **Fonts sit under a `.pnpm` folder.** Expo puts them in `assets/node_modules/.pnpm/…`. A `**` glob skips a folder whose name starts with a dot, so the precache pattern names `.pnpm` in full. The font check above fails the build if it stops matching.
- **The icons are placeholders, made from one source.** `assets/brand/icon-foreground.svg` is the glyph. `pnpm install` renders every web and store-app icon from it (`docs/assets.md` lists them), so the final art replaces that one file and `pnpm icons` redraws everything.
- **Testing it.** `e2e/web/pwa.spec.ts` covers registration, offline loading, the API staying uncached and the update flow. The update test goes through `e2e/web/versionProxy.ts`, which swaps `/sw.js` to stand in for a deploy, because `wrangler dev` reads its asset list once at start.

## First-time Cloudflare setup

`andthen.page` is assumed to be registered through Cloudflare Registrar, so its zone is already on Cloudflare's nameservers. Registration and DNS can take a few minutes to show up in `dig` after purchase.

Run `wrangler` steps from a checkout, with `pnpm wrangler …`.

1. **Account.** Have a Cloudflare account on the Workers Free plan or better. Note the account ID (dashboard, right side of the Workers & Pages overview, or `pnpm wrangler whoami`).
2. **API token** for CI: dashboard, My Profile, API Tokens, Create Token, Custom token. Name it `andthen-github-actions`. Permissions:
   - Account, Workers Scripts, Edit
   - Account, D1, Edit
   - Account, Workers AI, Read (Edit also works; needed because the Worker binds `AI`)
   - Account, Account Settings, Read (wrangler reads the account's subdomain and name)
   - Zone, Workers Routes, Edit (the `app.andthen.page` custom domain)
   - Zone, DNS, Edit (wrangler creates the DNS record for the custom domain)
   - Zone, Zone, Read
   - Account resources: your account only. Zone resources: `andthen.page` only.
   - The apex redirect rule is a one-time step in the dashboard, so CI needs no rule permission.
3. **Databases.** Log in once on your laptop (`pnpm wrangler login`), then:
   ```sh
   pnpm wrangler d1 create andthen-preview
   pnpm wrangler d1 create andthen-prod
   ```
   Each prints a `database_id`, which belongs in `env.preview` and `env.production` in `wrangler.jsonc`. Database IDs are identifiers, not secrets: without an API token they grant nothing, so they are committed. A fork that deploys for itself replaces them with its own. The top-level ID (all zeros) is a stand-in for local development, which never reads it.
4. **GitHub secrets and environments.** In the repository settings:
   - Environments: create `preview` and `production`. Add protection rules where you want them. A required reviewer on `production` makes every deploy wait for you; restricting `production` to the `main` branch is a good minimum.
   - Secrets: add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as secrets of each environment, never as repository secrets. The `preview` job builds and runs code from a pull request while it holds the token, and the permissions above also cover the production database and Worker. An environment secret reaches only jobs that name that environment, so `preview` jobs never see the production one. Nothing else is needed, and no secret belongs in the repo.
   - Hardening, optional: give `preview` its own narrower token (for example without the zone permissions, which only production's custom domain needs), and add a deployment branch rule on `production` that allows only `main`.
   - Settings, Actions, General, Fork pull request workflows: leave "Require approval" on. `deploy.yml` also refuses to run for a fork, and forks never receive secrets.
5. **workers.dev subdomain.** The first preview deploy needs the account to have a `workers.dev` subdomain: dashboard, Workers & Pages, Subdomain. Preview is then served at `andthen-preview.<account-subdomain>.workers.dev`.
6. **Workers AI budget.** Not needed on the Free plan; set one if you upgrade (see "Accepted risks"). Dashboard, Manage Account, Notifications, Add: pick the Workers AI usage (or billing) alert and set a threshold you are comfortable with.

## iOS push key

The iOS app's "your turn" notifications go through Expo's push service, which signs with an Apple Push Notifications (APNs) key held on EAS, not in the Worker. The key is assigned to the app (`@ad_ebh/andthen`, bundle ID `page.andthen.app`) and was made with `pnpm eas credentials --platform ios`, in its Push Notifications menu. Nothing in the repo or the Worker's secrets holds it. To replace it, run the same command and choose the new key there.

- **A build carries the push entitlement.** The `expo-notifications` plugin in `app.json` adds it, which changes the app's fingerprint: an over-the-air update cannot add push to an older build, so a new TestFlight build is needed (see "Ship an iOS build to TestFlight").
- **A store build talks to the production Worker**, so a notification reaches a TestFlight build only after the Worker with the app push code and migration `0009` are deployed to production.
- **Android needs its own credentials** (a Firebase project and an FCM v1 key), tracked in [#275](https://github.com/ebh/andthen/issues/275).

## Web Push keys

"Your turn" notifications are signed with a VAPID key pair (RFC 8292). Each environment has its own pair, so a leak in preview cannot send as production. The public key is a plain var in `wrangler.jsonc` (`VAPID_PUBLIC_KEY`, set under each environment because `vars` do not inherit). The private key is a Worker secret (`VAPID_PRIVATE_KEY`) and never goes in the repo.

Make a pair, print it and keep the private line out of shell history and logs:

```sh
pnpm vapid-keys
```

Then, for each of `preview` and `production`:

1. Put the `VAPID_PUBLIC_KEY` line's value in that environment's `vars` in `wrangler.jsonc`.
2. Store the private key, pasting it at the prompt: `pnpm wrangler secret put VAPID_PRIVATE_KEY --env preview` (or `production`).
3. Run `pnpm cf-typegen` and commit `worker-configuration.d.ts` if it changed. It reads only the committed `.env`, never `.dev.vars`, so a local secret stays out of the generated types.

- **Set the secret before the Worker with the push code deploys.** Without it nothing crashes: the key route and every story route keep working, and each push that would be sent to a browser is skipped with a "Web Push is not configured" error in the logs that names `VAPID_PRIVATE_KEY`. But no browser is notified until the secret is set. `wrangler secret put` on an environment whose Worker does not exist yet offers to create it.
- **The public and private key must be a pair.** A mismatch is not detected here: the push service rejects the signature (usually 401 or 403) and the Worker logs `Push to <host> answered <status>`. Change both together.
- **Changing a key** invalidates every stored subscription, because browsers bind a subscription to the public key they subscribed with. The routes need no change, but each browser must subscribe again. Rotate only when the private key leaks.
- **Local.** `wrangler.jsonc` carries a public key for `pnpm dev` whose private half is not kept, so the "your turn" push is skipped locally and logs why. To receive a real push locally, run `pnpm vapid-keys` and put both lines in `.dev.vars` (see `.dev.vars.example`); `.dev.vars` overrides the var in `wrangler.jsonc`. Browsers only accept a push service from a secure origin, which includes `http://localhost`.

## Clerk accounts

Accounts are optional and come from Clerk. The app works without one, and a fresh clone needs no Clerk setup. Two Clerk instances serve the three setups: the development instance serves local and preview, and the production instance serves `app.andthen.page`. No Clerk secret key is used anywhere.

Where each key lives:

- **Development publishable key:** committed in `.env` as `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=<PUBLISHABLE_KEY>`. Expo reads it for `pnpm dev`, the CI build, the e2e run and the preview deploy. A publishable key is public: it only names the instance.
- **Production publishable key:** the variable `CLERK_PUBLISHABLE_KEY` on the GitHub `production` environment. It is a variable, not a secret. The production Build step in `.github/workflows/deploy.yml` passes it as `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`, which beats `.env`. An empty value beats `.env` too, and the app then throws on every load, so the step fails the build when the variable is empty.
- **Instance public key:** `CLERK_JWT_KEY` in the `vars` of `wrangler.jsonc`, a public key in PEM form that the Worker uses to check session tokens without a network call. The development key is in the local and preview blocks. The production block holds the production instance's key.
- **Wrangler reads `.env`.** `pnpm cf-typegen` and `wrangler dev` read the committed `.env`, so `worker-configuration.d.ts` lists `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` as a Worker var. That does no harm, because the key is public. This is how it works today; whether to change it is undecided.

First-time Clerk setup:

1. **Create the application** in the Clerk dashboard, with a development and a production instance.
2. **Keep email verification on** for sign-up.
3. **Production DNS.** Add the DNS records the production instance lists for `andthen.page`, each as DNS-only (grey cloud), not proxied.
4. **GitHub variable.** Set `CLERK_PUBLISHABLE_KEY` to the production instance's publishable key, on the `production` environment.
5. **Instance public keys.** The dashboard shows no "Show JWT public key" button. Fetch `/.well-known/jwks.json` from the instance's Frontend API domain and convert its RSA key to a PEM. In Node, `crypto.createPublicKey({ key: jwk, format: "jwk" }).export({ type: "spki", format: "pem" })` does it, where `jwk` is the entry of the `keys` array. Put the PEM in `CLERK_JWT_KEY`, with newlines written as `\n`, in the production block of `wrangler.jsonc`. The key must be an RSA-2048 key in SPKI form (`-----BEGIN PUBLIC KEY-----`).
6. **Regenerate the types.** Run `pnpm cf-typegen` and commit `worker-configuration.d.ts` if it changed.
7. **Google credentials.** Clerk's shared Google credentials work only in the development instance. A production instance with Google switched on and no credentials of its own sends people to Google's "Missing required parameter: client_id" page. Make credentials of your own, and keep the client secret out of the repo, chats and files: it goes only into the Clerk dashboard.
   - **Project and consent screen.** In Google Cloud (the free tier needs no billing account), create a project and open Google Auth Platform. Set the audience to External. Enter the app name `And then` and a support email; Google lists only the signed-in account and Google Groups you manage, so an address on another domain is not offered. Under Branding, set the home page to `https://app.andthen.page` and the privacy policy link to `https://app.andthen.page/legal/privacy-policy`, and add `andthen.page` as an authorised domain. Leave the logo empty, because a logo can start Google's brand verification.
   - **Publish the app.** Under Audience, publish the app so its status is In production. A Testing app lets only listed test users sign in and expires their grant after 7 days. Google refuses to publish until the name, support email, home page and privacy policy link are set. Clerk asks Google only for the sign-in, email and profile scopes, which need no verification.
   - **OAuth client.** Under Clients, create a client of type Web application (not iOS: Clerk finishes the sign-in in a browser window). Add `https://app.andthen.page` as an authorised JavaScript origin. As the authorised redirect URI, add the value the Google connection shows as "Authorized Redirect URI" in the Clerk production dashboard (SSO connections, Google, with "Use custom credentials" on).
   - **Save in Clerk.** Paste the client ID and secret into that Google connection and save. Check from outside the dashboard with the Clerk plugin's `get_deploy_oauth_providers`, which reports `configured: true`; the secret stays redacted.
8. **Sign in with Apple.** The iOS app shows Apple's own sheet and Clerk's web form redirects to Apple, so the two need different setup. Clerk's web form shows the Apple button as soon as Apple is on, so switch it on in the production instance only as the last step. A store build that has Apple's button cannot sign anyone in with it until then, so finish this before that build reaches testers. The steps follow Clerk's guides for [web](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/apple) and [Expo](https://clerk.com/docs/expo/guides/configure/auth-strategies/sign-in-with-apple).
   - **Native app.** On each Clerk instance, under Native applications, register the iOS app with its App ID Prefix (shown on the App ID in the Apple developer account) and the bundle ID `page.andthen.app`, and keep the Native API on. Without it Clerk refuses the token from Apple's sheet. Keep the first and last name fields on and optional: the app passes on the name Apple gives at the first sign-in.
   - **Development instance.** Under SSO connections, add Apple and switch it on. Clerk's shared credentials are enough there, so the Services ID, the key and the relay below are for production only.
   - **App ID.** In the Apple developer account, under Certificates, IDs and Profiles, check that the App ID `page.andthen.app` has Sign in with Apple switched on.
   - **Start the Clerk connection.** In the production instance, under SSO connections, add Apple for all users and switch on "Use custom credentials", leaving "Enable for sign-up and sign-in" off and the form unsaved. Copy the two values it shows: the Return URL and the Email Source for Apple Private Email Relay. Keep the page open.
   - **Services ID.** Under Identifiers, add a Services ID. Open it, switch on Sign in with Apple and configure it: the primary App ID is `page.andthen.app`, the domain is the production instance's Frontend API domain, `clerk.andthen.page`, with no `https://`, and the Return URL is the one copied from Clerk.
   - **Key.** Under Keys, add a key with Sign in with Apple switched on, its primary App ID set to `page.andthen.app`. Note the Key ID and download the private key file. Apple lets you download it once. Keep it out of the repo, chats and logs: it goes only into the Clerk dashboard.
   - **Private email relay.** Under Services, configure "Sign in with Apple for Email Communication" and add the Email Source copied from Clerk as an email address. Wait until Apple shows the address as verified, and ask it to check again if it does not. Without it, mail that Clerk sends to a hidden address is not delivered.
   - **Save in Clerk.** Back on the Apple connection, enter the Services ID, the Key ID, the Team ID (from Membership details) and the whole private key file, including its BEGIN and END lines, then save.
   - **Switch Apple on.** Switch on "Enable for sign-up and sign-in" for the connection.

Sign-ups from a clone land in the development instance, which the project owns.

## Native builds

The iOS and Android apps are built with [EAS Build](https://docs.expo.dev/build/introduction/). Run with `--local`, the build happens on your machine or a GitHub Actions runner, which is free for a public repository and does not use Expo's monthly allowance of cloud builds. It still needs a free Expo account, because EAS keeps the build numbers. `app.json` holds the app's identity and `eas.json` holds the build profiles. The app ID is `page.andthen.app` on both platforms. It is permanent once a build reaches a store, so do not change it after that.

| Profile       | Builds                                                   | Update channel | Needs                               |
| ------------- | -------------------------------------------------------- | -------------- | ----------------------------------- |
| `development` | Development client for the iOS simulator and Android APK | none           | Expo account                        |
| `preview`     | iOS simulator build and Android APK, shared by link      | `preview`      | Expo account                        |
| `production`  | Store builds; EAS raises the build number on each build  | `production`   | Apple and Google developer accounts |

- **Versions.** `version` in `app.json` is the user-facing version. The iOS build number and Android version code live on EAS (`appVersionSource: "remote"`), and the `production` profile raises them on every build. Never edit them in a file.
- **Targets.** React Native 0.88 sets Android `targetSdkVersion` 36, which meets Google Play's target API level. iOS builds use the `auto` image, which for Expo SDK 58 is Xcode 27.1, so the iOS 26 SDK minimum is met. Check both when upgrading Expo. Do not pin an image in `eas.json`.
- **iPad.** `ios.supportsTablet` is on, so the iOS app is a universal app and fills an iPad. Expo's defaults keep every orientation and leave Split View and Stage Manager allowed (`UIRequiresFullScreen` is false). Declaring iPad changes the native build, so it needs a new store build, and App Store Connect then asks for iPad screenshots. To try it on an iPad simulator, build with `xcodebuild -destination id=<simulator ID>` and install the `.app` with `xcrun simctl install`: `expo run:ios --device` treats that ID as a physical device and stops for code signing.
- **Pinned tools.** `eas.json` pins the Node and pnpm versions to `engines` and `packageManager` in `package.json`. The EAS CLI is a dev dependency, so run it as `pnpm eas …`; never install it globally.
- **Generated CSS.** The root layout imports `tamagui.generated.css`, which `pnpm build` writes and git ignores, so a cloud build has none. The `eas-build-post-install` script in `package.json` creates an empty file (`tools/build/ensureGeneratedCss.ts`). Native ignores CSS.
- **Browser-only code stays off native.** The service worker, the install prompt and Web Push throw in the store apps. Two routes keep them away. A part used only in the browser (the controls `InstallButton` and `TurnAlertsSwitch`) has a `.native.tsx` file, so Metro leaves its browser code out of the native bundle. `src/entry.ts`, the web entry, listens for the install prompt; `src/entry.native.ts` does not. `AppNavigator.native.tsx` opens the story of a tapped notification. `UpdateReady` and `UpdateRequired` are shared, and read the update through `platformAppUpdate` (see Updates below); `UpdateRequired` has a native file that offers a downloaded update and otherwise tells the reader to install the latest version. On iOS it adds an "Open the App Store" button that opens the app's App Store page (`IOS_APP_STORE_URL` in `src/client/logic/appStoreLink.ts`, built from the same Apple ID as `ascAppId` in `eas.json`). Android has no button until it has a Play Store page ([#121](https://github.com/ebh/andthen/issues/121)). Sign-in is shared: `SignInStatus` and `AccountSessionProvider` have no native files. `SignIn.native.tsx` puts our own email form (`EmailSignIn`) in the page that `SignIn.tsx` fills with Clerk's web-only form, so email sign-in needs no native module. On iOS the page adds Apple's button, a native view from `expo-apple-authentication`. A client hook that a shared component needs has a platform file where the two differ: `turnAlerts.ts` takes the app's alerts from `platformTurnAlerts` (empty in the browser, `platformTurnAlerts.native.ts` in the store apps). `TurnAlertsSwitch.native.tsx` is the app's own switch; push is in "Push" in `docs/api.md`.
- **Updates.** The apps carry `expo-updates`, so JavaScript-only changes reach an installed app over the air from [EAS Update](https://docs.expo.dev/eas-update/introduction/), and only a change to native code needs a new store build.
  - **Runtime version.** `runtimeVersion` is `{ "policy": "fingerprint" }` in `app.json`: Expo hashes everything native (packages with native code, config plugins, the Expo config, and the icon and splash images `assets/generated/icon.png` and `splash-icon.png`, plus `adaptive-icon.png` for Android; so a brand-art change is a native change that needs a store build, and so is a change to `tools/build/renderIcons.ts` or a `@resvg/resvg-wasm` bump, because the images are generated by them) and an update is offered only to builds with the same hash. `fingerprint.config.cjs` skips the `package.json` scripts and `.gitignore`, so a tooling change does not need a store build. Print it with `pnpm expo-updates fingerprint:generate --platform ios`. When it changes, publish nothing over the air to old builds; make a new build.
  - **Channels.** A build asks for the channel in its profile (`preview` or `production`, set in `eas.json`), and an update is published to a channel. The `development` profile has none: the development client loads its bundle from the dev server, and `expo-updates` is off there (`isEnabled` is false in development, so the update module does nothing).
  - **Publish with `--environment production`.** `pnpm eas update --channel production --environment production …`. A build fetches the EAS variables of its profile's environment by itself, but `eas update` bundles on your machine and fetches them only when given `--environment`. Without it the update is bundled with the development key from `.env`, and a TestFlight build that loads it fails every request after sign-in. The origin also shapes the native config (`app.config.ts`), so the update would carry a different runtime version and no store build would load it.
  - **Published from CI on every merge.** The `ota-update` job in `deploy.yml` runs after the production Worker deploy, for the commit that deployed, and publishes the iOS bundle to the `production` channel. It first checks that the `production` EAS environment has an `https` API origin and a `pk_live_` Clerk key, and that a finished `eas submit` of a build with this commit's native fingerprint exists (`eas submit:list`). Without such a build the job fails, because no installed app could run the update: run `testflight.yml`, then re-run the `ota-update` job of the latest Deploy run (a job of an older run skips itself, so an old bundle never replaces a newer one). A finished submit means the upload to App Store Connect completed, not that Apple has processed the build. A manual publish from a fresh checkout needs `node tools/build/ensureGeneratedCss.ts` first, or the export fails on the missing `tamagui.generated.css`. Every merge publishes, even one that changes nothing the app uses, and each publish is a new update that installed apps download and offer. To undo a bad update, use `pnpm eas update:republish` or `pnpm eas update:rollback`. Android is not published: it has no production build yet ([#387](https://github.com/ebh/andthen/issues/387)).
  - **In the app.** `src/client/services/nativeAppUpdate.ts` holds the logic behind the same `AppUpdate` interface as the web's service worker. `platformAppUpdate.native.ts` only wires `expo-updates` and `AppState` to it. `expo-updates` checks and downloads at start-up. The module checks again on every change to the `active` state, which includes returning from the background and from iOS's `inactive` state (Control Centre, the share sheet), and only one check runs at a time, downloads what it finds, and `UpdateReady` then shows "A new version is ready" until the person taps Update, which restarts the app on the new bundle. The module keeps checking while one waits, so a newer update replaces it. A downloaded update also applies by itself at the next cold start. The module acts only on an update that is new to the running build. A roll-back to the embedded build, which `expo-updates` can serve, lands at the next cold start with no notice. If the restart is refused, the notice stays and the person can tap again. An open update screen asks for an update when it appears and again each minute, so a build refused by the Worker finds a published fix without being backgrounded.
  - **What it sends.** Each check goes to `u.expo.dev` with an identifier made for each copy of the app on a phone (`EAS-Client-ID`), the platform, the runtime version, the channel, the current and embedded update IDs and any recently failed update IDs, and Expo sees the IP address. After a crash the next check also sends the serialised fatal error (`Expo-Fatal-Error`, up to 1024 characters), which can include text that was on screen. The privacy policy (version 6) describes it at category level: an identifier, technical details about the app, and the crash record.
- **Safe area.** `SafeAreaFrame` pads the root layout by the device's insets (status bar, notch, home indicator) in the store apps. On the web the browser keeps the page clear of the notch, and the frame fills only the part of the window that shows (`visualViewport`), so the page ends above a phone's on-screen keyboard.
- **Fonts and theme.** Inter and Source Serif 4 load with `useFonts` from the bundled `@expo-google-fonts` files, and `tamagui.config.ts` maps each weight to its registered name through `face`. The theme comes from the same config on every platform.
- **The Tamagui compiler is left as the Metro plugin has it, on for production exports and off in dev.** The plugin cannot be switched per platform without custom Metro code, so a native production bundle goes through the compiler's native target, which only inlines static styles; the runtime styles still apply. An iOS export with the compiler off differs in size by 0.4% (6.66 MB against 6.69 MB), so the choice changes little. Revisit it if a device shows a style that web does not.
- **Placeholder art.** `assets/generated/icon.png`, `adaptive-icon.png` and `splash-icon.png` are rendered from `assets/brand/icon-foreground.svg` on `pnpm install`, so a build runner has them too.
- **Sign in with Apple.** The `expo-apple-authentication` and `@clerk/expo` plugins both add the Sign in with Apple entitlement to the iOS app, with the same value. A build for a real iPhone therefore needs an App ID with that capability. The simulator build does not. The package is native code, so adding it changed the app's fingerprint: the `ota-update` job fails from that merge until a build with the new fingerprint has been submitted to TestFlight.
- **Privacy manifest.** Apple requires a declared reason for each use of certain system APIs, and warns by email (`ITMS-91053`) after an upload that lacks one. The repo declares none itself: Expo merges its libraries' declarations into the app's `PrivacyInfo.xcprivacy`. Production build 16 (version 1.0.0) was checked by comparing the manifests in its `.ipa` with the restricted APIs its binaries name, and Apple sent no `ITMS-91053` email about it. Every category found is declared, so `app.json` needs no `ios.privacyManifests`. Check again after adding a library with native code or upgrading Expo.
  - The app's own manifest declares user defaults (`CA92.1`), file timestamps (`C617.1`) and system boot time (`35F9.1`).
  - Disk space (`E174.1`, `85F4.1`) is declared only in the manifest inside `ExpoFileSystem.framework`, the one binary found using it.
  - `hermesvm.framework` reads file timestamps and ships no manifest. The app's own manifest declares that category.
- **Associated Domains.** `app.config.ts` adds the Associated Domains entitlement (universal links) to a build whose `EXPO_PUBLIC_API_ORIGIN` is https. The App ID needs that capability too. Enable it on the App ID in the developer account and leave it on: `eas build` syncs capabilities with Apple and turns off one that the config it reads doesn't need. The TestFlight workflow reads the config without the production origin, so it has no Associated Domains entitlement and the sync would switch the capability off, which then fails signing ("doesn't include the Associated Domains capability"). The workflow sets `EXPO_NO_CAPABILITY_SYNC=1` for that reason, so a new capability has to be enabled by hand too. After enabling the capability, delete the provisioning profile (`EXPO_NO_CAPABILITY_SYNC=1 pnpm eas credentials -p ios`, then Provisioning Profile: Delete) and let the next build or the "All" setup make a new one, because an existing profile keeps the capabilities it was made with.

Environment variables are set on EAS (`pnpm eas env:set`), one value per environment, and chosen by the profile's `environment` field. Expo inlines `EXPO_PUBLIC_*` values into the JavaScript bundle at build time.

| Variable                            | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_API_ORIGIN`            | The Worker's origin, such as `https://app.andthen.page`, with no path. `parseApiOrigin` (`src/client/api/apiOrigin.ts`) reads it when the app starts and throws if it is missing or not an origin. A release build (every EAS profile but `development`) accepts only `https`, so a build whose environment has no value stops at start-up instead of shipping the local one. The committed `.env` sets `http://localhost:8787` for a development build on the iOS simulator against `pnpm dev`; an EAS environment variable beats it, as for the Clerk key. A phone cannot reach localhost, so a build for a real iPhone needs its own value. |
| `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` | The Clerk key for that environment. The `production` environment holds the production instance's key (`pk_live_…`, plaintext, because a publishable key is public and Expo inlines it into the bundle). Development and preview use the key in `.env`. An EAS variable beats `.env`, so a production build and a production update carry the production key.                                                                                                                                                                                                                                                                                   |

### Make a preview build from a clean clone

1. Install as in the README, then log in to an Expo account: `pnpm eas login`.
2. Link the project once: `pnpm eas init`. It writes `extra.eas.projectId` into `app.json`, and `owner` when the project belongs to a team. A fork links its own project and replaces the ID.
3. Add the variables above to the `preview` environment: `pnpm eas env:set preview --name <NAME> --value <VALUE> --visibility plaintext`.
4. Build: `pnpm eas build --local --profile preview --platform ios` (or `android`). A local build needs the platform's toolchain: for iOS, Xcode and the Ruby in `.ruby-version` with the `fastlane` and `cocoapods` gems (the build runs both, and macOS's own Ruby is too old for `fastlane`); for Android, the Android SDK and a JDK. Leave out `--local` to build on Expo's servers instead, which counts against the free allowance.
5. Install it.
   - iOS: unpack the `.tar.gz` the build wrote (or downloaded from the build page) and run `xcrun simctl install booted <path to .app>` on a booted simulator.
   - Android: copy the APK to the phone and open it, or run `adb install <file.apk>`.

### Builds on GitHub Actions

`.github/workflows/native-build.yml` builds the preview iOS simulator app and Android APK with `eas build --local` on GitHub's runners, for a pull request that changes `app.json`, `app.config.ts`, `eas.json`, `assets/`, the icon scripts, the dependencies or the workflow itself. It uploads each build as an artifact of the run. A fork's pull request does not build, because forks get no secrets.

To set it up, create the GitHub environment `native-preview` and give it one secret, `EXPO_TOKEN`: an Expo [access token](https://expo.dev/settings/access-tokens). The token reaches only the build step, as in `deploy.yml`. The `ota-update` job of `deploy.yml` also reuses it, on the steps that talk to EAS. The `preview` EAS environment variables are fetched by that step, so they must exist on Expo first. `testflight.yml` reuses this environment for its production builds, which fetch the `production` variables.

Every pull request also runs `expo export --platform ios` in the `check` job of `ci.yml`, after `pnpm build`, whatever files it changes. It runs through `node` directly, not `pnpm exec`, because pnpm sets `NODE_PATH` and that hid a missing dependency (`metro-resolver`) that broke the first EAS cloud build. It writes to `$RUNNER_TEMP`, needs no secrets or environment variables, and took about 10 seconds on a laptop. It fails when Metro cannot bundle the app for iOS: an unresolvable import, a syntax error, or a platform file that imports something missing. It does not run the bundle, so code that bundles but throws when it starts, such as a top-level `window.addEventListener` or a missing `Intl.Segmenter`, passes. `store-app.yml` runs a release build on a simulator, which catches those ([verification.md](verification.md#release-builds-in-ci)). Android is not exported yet.

### Ship an iOS build to TestFlight

The Apple account, the App Store Connect app, the distribution certificate, the provisioning profile and an App Store Connect API key are set up on EAS, so neither the build nor the submission asks for an Apple login. The `production` environment sets `EXPO_PUBLIC_API_ORIGIN`.

1. Start the workflow from `main`: `gh workflow run testflight.yml --ref main`, or Actions, TestFlight, Run workflow in GitHub. `.github/workflows/testflight.yml` does nothing on any other branch, and a merge never starts it, because the build runs on Expo's servers and counts against the free monthly allowance. It took about 6 minutes in the hand builds (5 of them building). It reuses the `native-preview` environment for `EXPO_TOKEN`, so it needs no new secret.
2. The job runs `eas build -p ios --profile production --auto-submit`. EAS raises the build number, waits for the build, then uploads it with `submit.production.ios.ascAppId` from `eas.json`. Runs queue one at a time, but stopping a run does not stop the build on EAS, so rerunning after a cancel can make a second build. Building by hand still works: `pnpm eas build -p ios --profile production`, then `pnpm eas submit -p ios --latest`.
3. App Store Connect processes the upload, typically within half an hour (not timed here), and then lists it under TestFlight. A build shows to the "Internal testers" group once it is processed and any export-compliance question is answered.
4. A tester sees it only if they are a user of the App Store Connect team (Users and Access) and on the "Internal testers" list (TestFlight tab, Internal Testing), and signs in to the TestFlight app with that Apple ID. A tester who is missing from the group sees no build.

The EAS submission finishing means the upload worked, not that Apple has processed it.

The store apps keep browser-only code off native and read the Worker's origin from `EXPO_PUBLIC_API_ORIGIN` ([#100](https://github.com/ebh/andthen/issues/100)), and a preview build of `main` starts on the iOS simulator and reaches the preview Worker, and the Maestro flows ([docs/verification.md](verification.md#store-app-end-to-end-tests)) drive it. A store build installed from TestFlight opens and loads a story on a real iPhone, and Android has not run ([#213](https://github.com/ebh/andthen/issues/213)).

## Store app end-to-end tests

The Maestro flows in `e2e/store-app/` drive the installed store app on the iOS Simulator. How to install Maestro, build the app and run the flows is in [docs/verification.md](verification.md#store-app-end-to-end-tests).

## The domain

The app lives on `app.andthen.page`. The bare `andthen.page` is left free for a later marketing page and, until then, redirects to the app.

- **`app.andthen.page`** is a Workers custom domain, declared in `env.production.routes`. The first production deploy creates its DNS record and certificate. Do not create an `app` DNS record yourself: wrangler refuses to take over an existing one.
- **`.page` is on the HSTS preload list**, so browsers refuse plain HTTP for every name under it. HTTPS is mandatory, which Cloudflare provides by default. Do not turn off "Always Use HTTPS" or try to serve anything over HTTP.

### Apex redirect: `andthen.page/*` to `https://app.andthen.page/<path>`

A redirect rule only runs for traffic that goes through Cloudflare's proxy, and the bare domain has no record yet. So first add a proxied placeholder, then the rule.

Dashboard steps:

1. `andthen.page`, DNS, Records, Add record: type `A`, name `@`, IPv4 `192.0.2.1`, proxy status **Proxied** (orange cloud). `192.0.2.1` is a reserved address that is never contacted, because the rule answers first.
2. Rules, Redirect Rules, Create rule, wildcard pattern:
   - Rule name: `apex to app`
   - Request URL: `https://andthen.page/*`
   - Target URL: `https://app.andthen.page/${1}`
   - Status code **301**, and tick **Preserve query string**
   - Deploy.
3. Check: `curl -sI "https://andthen.page/abc12?x=1"` returns `301` with `location: https://app.andthen.page/abc12?x=1`. A freshly created record can take a few minutes to resolve on your machine. To check against Cloudflare's resolver meanwhile, use `dig @1.1.1.1 andthen.page`, or `curl --resolve` with an address that `dig` returned.

## First deploy, in order

1. Do the setup above: the databases, the API token, the GitHub environments and secrets, the Web Push keys (the `VAPID_PRIVATE_KEY` secret of each environment) and the Clerk setup (the production instance, the `CLERK_PUBLISHABLE_KEY` variable and the production `CLERK_JWT_KEY`).
2. Open the pull request. `deploy.yml` applies the migrations to `andthen-preview` and deploys `andthen-preview`. Its log prints the `workers.dev` URL.
3. Run the preview smoke test below.
4. Merge. CI runs on `main`; when it passes, `deploy.yml` migrates `andthen-prod` and deploys `andthen`, which also creates `app.andthen.page`. If you set a required reviewer on `production`, approve the deployment in the Actions run.
5. Add the apex redirect (above). Run the production smoke test.

To deploy by hand instead (first deploy from a laptop, or a rescue), after `pnpm wrangler login`:

```sh
pnpm wrangler d1 migrations apply DB --env preview --remote
pnpm build && pnpm wrangler deploy --env preview
```

For production, use `production` in both places, and build with the production Clerk key as `deploy.yml` does. Without it the site is built with the development key from `.env`, and nobody can sign in:

```sh
EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY="$(gh variable get CLERK_PUBLISHABLE_KEY --env production)" pnpm build
```

A new D1 change is a new file in `migrations/`. `deploy.yml` applies it to the database before the Worker that needs it goes out, so write migrations that the previous Worker version can still run against. `0005_users.sql` is the one exception; see "Accepted risks".

## Smoke tests

The app has only the start page and the not-found page so far. Until the story, join and your-stories pages return, do the first two items and check the rest against the API (`docs/api.md`).

Preview, on the `workers.dev` URL, with two browsers (or a normal and a private window):

- [ ] The home page loads over HTTPS and `/api/health` returns JSON.
- [ ] Window A creates a story. The URL becomes `/<5 characters>`, the opening passage shows, and the browser has the `__Host-andthen_bt` cookie.
- [ ] Window B opens the invite link, sees only the join form, joins, and gets the turn.
- [ ] Window A shows B's join without a reload (the live socket works through the edge).
- [ ] B writes a passage. A shows it without a reload, and the turn moves to A.
- [ ] B asks for suggestions on a later turn: three real suggestions appear in a sheet, picking one fills the composer, and nothing is sent. A fourth request in an hour shows the rate-limit message.
- [ ] With a third window, skip the turn holder.
- [ ] `GET /api/vapid-public-key` returns the environment's `VAPID_PUBLIC_KEY`. Then, with a real subscription (the "Notify me when it’s my turn" switch in the app), have another window pass the turn to the subscribed one: the push arrives, and the Workers logs show no "Web Push is not configured", "Turn push failed" or `Push to … answered` line.
- [ ] `/legal/privacy-policy` loads while signed out and shows the current version. An old version, such as `/legal/privacy-policy/v1`, loads too.
- [ ] `/support` loads while signed out and shows `support@andthen.page`.
- [ ] Reload every window: the story and the turn are unchanged.
- [ ] Sign in with an email from the home page ("Sign in"). The stories started before signing in are still listed, and a second browser signed in to the same account lists them too. Sign out: the list is empty again.
- [ ] Leave a window open for a few minutes with nothing happening, then have the other window write. The idle window still updates (the Durable Object woke from hibernation).
- [ ] The Workers logs (dashboard, Workers, `andthen-preview`, Logs) show no `internal_error`.

Production, on `https://app.andthen.page`: repeat the list above, and also:

- [ ] `curl -sI https://andthen.page/abc12?x=1` is a 301 to `https://app.andthen.page/abc12?x=1`.
- [ ] `curl -sI http://app.andthen.page` ends on HTTPS.
- [ ] Paste `https://app.andthen.page/legal/privacy-policy` as the privacy policy URL in the app store listings.
- [ ] Paste `https://app.andthen.page/support` as the support URL in the app store listings.
- [ ] Look at the Workers AI usage page after the suggestions test. If the account is on a paid plan, check the budget alert exists; on the Free plan it is not needed.

Installed app, after the production smoke test, on a real Android phone (Chrome) and a real iPhone (Safari):

- [ ] Android Chrome: the browser offers "Install app", and the installed app opens full screen with the right name and icon.
- [ ] iPhone Safari: "Add to Home Screen" gives the right name and icon, and the app opens full screen.
- [ ] With the app open once, switch on airplane mode and reopen it: the start page loads, and an invite link opens the app, which says the story is unavailable.
- [ ] After the next deploy, reopen the installed app: "A new version is ready." appears, "Update" reloads the app, and the notice does not return.
- [ ] After a deploy that raises `MIN_API_LEVEL`, an app opened from before it shows the update screen, and "Update now" brings the new version.

TestFlight build on a real iPhone, with the production Worker. This locks out every installed build below the new minimum, so run it while the only users are testers. `N` is the build's `API_LEVEL`:

- [ ] Raise both `API_LEVEL` and `MIN_API_LEVEL` in `src/shared/apiLevel.ts` to `N + 1` in one commit, and merge it. The Worker deploys, and the `ota-update` job then publishes the update from the same commit, so its bundle carries the new `API_LEVEL`. The update screen shows only in the few minutes between the Worker deploy and the publish.
- [ ] With the app open on the build, its next request shows the update screen with "Open the App Store". The button opens the app's App Store page, or the App Store app on the right app ID before the app is public.
- [ ] Publish the update from the same commit: `ota-update` does it on merge, or by hand `node tools/build/ensureGeneratedCss.ts && pnpm eas update --channel production --environment production --platform ios --message "<note>"`. Within a minute the update screen shows "Update now", and pressing it restarts the app on the new bundle, which loads a story.

### Universal links

An invite link opens the iOS app because `public/.well-known/apple-app-site-association` names the app and the story-link paths, and `app.config.ts` gives each build an `applinks:<host>` entitlement from `EXPO_PUBLIC_API_ORIGIN`. A store build claims only its own Worker's host, so a preview build opens preview links and a production build opens production links. The entitlement is native config, so a new link domain needs a new store build, not an update.

- [ ] `curl -i https://<host>/.well-known/apple-app-site-association` answers 200 with `Content-Type: application/json` and the JSON, not the app's page. Apple's copy at `https://app-site-association.cdn-apple.com/a/v1/<host>` matches it.
- [ ] On a real iPhone with a production build (TestFlight; the preview build is a simulator build), tap an invite link in Messages. The app opens on the story. Long-press the link and choose "Open in Safari" once: iOS then remembers the choice, so reinstall the app to reset it.
- [ ] On an iPhone without the app, the same link opens the story in Safari.

## Trying the real model locally

`pnpm dev` uses the fake provider and needs no login. To call Workers AI from your machine, which can cost money:

```sh
pnpm wrangler login
echo 'AI_PROVIDER=workers-ai' >> .dev.vars    # .dev.vars is gitignored
AI_REMOTE=1 pnpm dev
```

`AI_REMOTE` must be a shell variable: `tools/dev/dev.ts` reads it to leave out wrangler's `--local` flag, and `.dev.vars` is read only by the Worker. Without it, the `AI` binding is never started and the Worker throws on `env.AI.run`. See `.dev.vars.example`.

This path has not been run against the real model. The Workers AI call is covered only by tests with a stand-in; see "Proven only locally" below.

## Accepted risks

These were chosen for the first release. None has a mitigation in the code.

- **Hiding your email from Apple makes a separate account.** Clerk joins sign-ins by email address, and Apple's "Hide My Email" gives a relay address. Someone who already has an account under their real address, and then signs in with Apple with their email hidden, gets a second, empty account.
- **An Apple Account with no email address probably cannot sign in.** Some hold only a phone number, and both Clerk instances require an email address. The page would say that Apple didn’t finish signing the person in. They can sign in with an email address instead.
- **The preview Worker is public and uses real Workers AI.** Anyone who finds its `workers.dev` address can use it, and its suggestions are billed only on a paid plan; on the Free plan, requests fail past the allowance. It has its own database, so it cannot touch production stories.
- **Pull request code runs with the preview token.** A same-repo pull request can change `deploy.yml` or the build and so use the `preview` environment's secrets. That is why they must be environment secrets, and why the preview token should be narrow. Only people with write access can open such a pull request.
- **The Expo token can start store builds.** `testflight.yml` reuses the `native-preview` environment, which any same-repo pull request can use, and its `main` check is a guard against mistakes, not a security boundary: someone with write access can change the workflow on a branch and start a production build and submission. A separate environment limited to `main` would close this. It would hold its own token. A TestFlight build goes only to invited testers, and each build uses the free allowance. The same token publishes over-the-air updates, which reach every installed app within minutes of a merge, until a release flag separates releasing from merging ([#396](https://github.com/ebh/andthen/issues/396)).
- **Story IDs are guessable.** 5 characters from `[a-z0-9]` is about 60 million values, and the link is the only secret. A guessed ID can be joined, and a 403 versus a 404 tells a prober whether a story exists.
- **No rate limit on creating or joining stories.** Anyone can create stories or join them as fast as D1 allows, and every new cookie is a new participant. A Cloudflare rate-limiting rule on `POST /api/stories*` is the fix when it matters.
- **The suggestion quota is per participant.** Someone who clears cookies and joins again gets 3 fresh requests. On the Free plan, requests fail past the allowance; see "Cost exposure depends on the Cloudflare plan" below.
- **Cost exposure depends on the Cloudflare plan.** The account runs on the Free plan (check the plan under Workers & Pages, Plans in the dashboard). Past the daily or monthly allowances of Workers, D1, Durable Objects and Workers AI, requests fail instead of being billed, so the app can stop working but cannot produce a bill. A failed suggestion shows "suggestions unavailable". Cloudflare offers no hard spending cap on paid plans, only notifications, so moving to a paid plan removes this protection. Before doing so, add a global daily cap on suggestion requests, because the per-participant limit (3 per hour) can be bypassed by clearing cookies.
- **A user's list of stories is paged in the response only.** `GET /api/stories` takes `limit` and `cursor`, but it still reads every story the user is in before it cuts the page, and nothing limits how many a user can start (see "No rate limit on creating or joining stories"). Each home page load reads them all. Paging in SQL needs a sort key that does not depend on the clock, which would drop "your turn first" from the order.
- **Clearing cookies loses an anonymous user's stories at once.** The cookie is the only link between an anonymous user and their stories, and it is HttpOnly, so it can't be exported or restored. The stories stay, and the writer can only come back as a new participant through an invite link. A user who signs in first keeps their stories, because the account, not the cookie, names them.
- **Migration `0005_users.sql` breaks the rule that a migration works with the previous Worker.** It rebuilds `participants` and `push_subscriptions` around a new `users` table. Between the migration and the Worker deploy, the old Worker fails on its first query of those tables. That lasts the seconds the deploy takes. Other open pull requests' previews break the same way until they rebase onto this change and redeploy.
- **Preview uses the Clerk development instance, which allows 100 users.** Sign-ups past that fail. Delete test users in the Clerk dashboard when it fills.
- **Sessions last 7 days on Clerk's Hobby plan.** A signed-in user must sign in again after that, whatever the app does.
- **A story with no writers left is on no one's list.** Leaving keeps the story open to anyone with its link, but nobody's list shows it, so only someone holding the link can reach it. A writer who left can still get back through the link they used.
- **A story holds at most 50 participants** (`MAX_PARTICIPANTS`), so a link that leaks cannot grow a story without bound, but it can still fill one. Only writers still in the story count, so a leaver frees a place.
- **A push token is the only credential for it.** Anyone who holds an store app push token can replace or delete it through the Worker, and can push to that phone directly through Expo: the Worker sends no Expo access token, and Expo's enhanced push security is off ([#278](https://github.com/ebh/andthen/issues/278)).
- **Nothing limits how many push endpoints one user registers.** `PUT /api/push-subscriptions/:pushSubscriptionId` accepts only endpoints on the known push service hosts (`isPushServiceEndpoint` in `src/shared/api.ts`), so the Worker cannot be pointed at other sites. But a user can still store any number of endpoints on those hosts, and each is posted to when that user is handed the turn. A rate limit on the route, or a cap per user, is the fix when it matters.
- **"Update now" switches notifications off.** When no waiting build can take over, the update screen's fallback unregisters the service worker, and that drops the browser's push subscription. The load that follows re-checks, finds none and shows the switch off, so the user has to switch it on again. The Worker keeps its row until a push to it answers 404 or 410. Nothing in the code works around this.
- **A push can be lost without the app knowing.** A push service that fails or rejects a message is logged and not retried. The page still shows the turn on the next visit.
- **A story mid-turn when the alarm code deploys gets no timer until its next write.** The room arms its alarm only when a write notifies it, so a turn already running at deploy time lapses without a push. After that write the story is covered. There is no backfill.
- **`suggestion_requests` rows are never deleted.** The table grows by one row per suggestion request. Each is small, and D1's free storage is large, but it needs a cleanup job before heavy use.
- **`/api/health` runs a D1 query for any caller.** It is exempt from the request guards so a monitor works, which also lets anyone spend D1 reads on it. Review its cost and exposure before real traffic.
- **Android invite links open the browser, not the app.** Only iOS has universal links. Android app links need the signing key's fingerprint, which waits on the Android store credentials ([#275](https://github.com/ebh/andthen/issues/275)), tracked in [#304](https://github.com/ebh/andthen/issues/304). Until then an Android store app shares the https link, and the person who opens it joins in the browser, whose story never appears in the app.

## Proven only locally

Everything below passed against Miniflare, workerd or test doubles, never against Cloudflare. Check each on the real preview after the first deploy, and fix this page with what you find.

- **Workers AI.** The real output shape (`{response}` as an object or as JSON text), the `response_format: { type: "json_schema", … }` input, the exact `JSON Mode couldn't be met` error text, quota and rate-limit error shapes, latency against the 25 s timeout, and billing.
- **Web Push through real push services.** The encryption and VAPID signing are tested against the real library in Node, and it was run once in local workerd without `nodejs_compat`, but no message has been delivered to a real push service. Check on preview that FCM (Chrome), Mozilla and Apple accept the signature, that a 404 or 410 really removes the subscription, and that `TTL`, `Topic` and `Urgency` are honoured.
- **The turn timeout alarm on Cloudflare.** Locally, workerd fires the alarm and `this.env.DB` works inside it. Not checked on the real platform: that an alarm set to a deadline 24 hours away survives eviction and fires on time, that a write's `setAlarm` replaces the earlier one, that a thrown alarm is retried, and that the timeout push reaches a real device. Check on preview with a story whose turn lapses (shorten `TURN_WINDOW_MS` in a throwaway build).
- **Story ID collision retry on real D1.** The code tells a collision from other failures by re-reading the row, not by the error text, because Miniflare and D1 word the error differently. A collision cannot be provoked by hand at this ID size, so this stays a code-reading check.
- **Durable Object hibernation and eviction.** Locally the object is never evicted. Confirm that an idle socket still gets a message after the object has been evicted, and that a reconnect refetches.
- **The `__Host-` cookie over real HTTPS.** Checked on `http://localhost` only, where the cookie has a different name and no `Secure`. Confirm that the cookie is set, kept and sent on `workers.dev` and on `app.andthen.page`, and that a second browser gets a different participant.
- **The live WebSocket through the real edge.** The upgrade, the 25 s ping, reconnects and the same-origin check on `Origin`, behind Cloudflare's proxy and, for production, the custom domain.
- **Custom domain and redirect.** The first `app.andthen.page` deploy, its certificate, and the apex 301.
- **Notifications on real devices.** The switch, the key, `PUT` and `DELETE` were run against `wrangler dev` in headless Chromium with a stand-in for the browser's push service (`e2e/web/turnAlerts.spec.ts`), because headless Chromium reports notifications as denied and has no push service. Never checked on a real browser or phone: the permission prompt, a real `subscribe` (including Brave with its Google push setting off), a notification appearing from the service worker's `push` handler, a tap focusing or opening the story, and Safari's declarative push alongside the `push` handler (the notification's `tag` is meant to stop a second copy, untested). On iOS, check that the Home Screen app offers the switch and that the permission prompt appears from the tap.
- **The service worker on real devices.** Registration, install prompts, offline loading and the update flow were tested in Chromium against `wrangler dev` only. Safari and Firefox behaviour, the install prompt, and Cloudflare's `max-age=0, must-revalidate` on `/sw.js` need the smoke tests above on the real preview.
- **Native builds.** The `preview` profile built on GitHub Actions for both platforms. Earlier iOS builds exited at start-up: first with `TypeError: undefined cannot be used as a constructor` while the JavaScript bundle loaded (`Intl.Segmenter`, now polyfilled), then with `Cannot read property 'ErrorBoundary' of undefined`, because the root layout called `window.addEventListener` at module load ([#100](https://github.com/ebh/andthen/issues/100) fixed both). A preview build of `main` now starts on an iPhone 17 Pro simulator, and the Maestro flows ("Store app end-to-end tests") ran against the preview Worker: the native API origin, the device token and the live socket all worked there. The preview Worker has not been rerun since. The flows now run against a release build and a local Worker ([verification.md](verification.md#release-builds-in-ci)). An over-the-air update reached an installed TestFlight build ([#101](https://github.com/ebh/andthen/issues/101)): after a deploy raised `MIN_API_LEVEL`, the build showed the update screen, an update published by hand to the `production` channel made it offer "Update now", and pressing it restarted the app on the new bundle. The `ota-update` job published the first merge's update ([#398](https://github.com/ebh/andthen/pull/398)), and no installed build was checked after it. Not run: the "new version is ready" bar on a build that is not locked out, and whether a build whose fingerprint differs from an update's correctly ignores it. The `production` profile built on EAS's cloud (build number 3) and `eas submit` uploaded it to App Store Connect; a build that bundled for the simulator had failed there before, on the `metro-resolver` dependency. A development build on an iPad Pro 11-inch simulator, in portrait and landscape, light and dark, loads the home page, starts a story and opens it; no iPad build has run on a device, in Split View, in Stage Manager or on another iPad size. A `production` build installed from TestFlight on one iPhone opens and loads a story; other iPhones, and every other screen on a device, were not checked. Not run: the Android APK on any device or emulator ([#213](https://github.com/ebh/andthen/issues/213)), the `development` profile, and a Play-signed build.
- **Sign-in with the production key on a real iPhone.** The `production` EAS environment sets `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`, so a store build made after that carries the production key. Not checked: a TestFlight build signing in against the production Worker, and a published update carrying the key. A build made before the variable existed still has the development key and must be replaced.
- **Sign-in on the deployed apps.** Sign-in, session token checks and the merge ran locally against the development instance and with test-signed tokens. Not checked: sign-in on the preview address, and anything against the production instance except the Google and Apple sign-ins below. Check that Clerk accepts `app.andthen.page` as an origin and that a browser token's `azp` equals it. The Worker rejects a token whose `azp` is not the request's origin, and a token without `azp` unless the request carries a well-formed `X-Device-Token` (`src/worker/http/sessionToken.ts`). A token that `@clerk/expo` issues in a store app has no `azp` (read from a real one on the iOS simulator, against the development instance), and the tests sign a token with the same claims. Sign-in in the store app itself ran on the simulator through Maestro (`e2e/store-app/06-sign-in.yaml`). Google sign-in ran once on an iPhone, from a TestFlight build made with the development Clerk key and the preview Worker: the app opened Google's page, came back through `andthen://sso-callback` and showed the person signed in. Google against the production instance, with the credentials from the Clerk accounts section above, signed a person in on a real iPhone from a TestFlight build ([#416](https://github.com/ebh/andthen/issues/416)). Sign in with Apple did the same on a real iPhone, and made a new account without asking for a password, although the instance requires one for an email sign-up. Not checked: Apple on the web, and Apple with an address that already has an account ([#106](https://github.com/ebh/andthen/issues/106)).
