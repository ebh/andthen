import { Serwist, type PrecacheEntry } from "serwist";

import { isPrecachedFile } from "../client/services/precachedFile";
import { openNotifiedStory, showPushedNotification } from "../client/services/pushHandlers";
import { scriptOrReload } from "../client/services/staleTab";
import { LEGAL_PAGE_PREFIX } from "../shared/legalPageUrl";
import { LINK_CARD_IMAGE_PATH } from "../shared/linkCardImage";

// Replaced with the list of files to precache when `tools/build/buildServiceWorker.ts` bundles this file.
declare const PRECACHE_ENTRIES: (PrecacheEntry | string)[];

// A new build installs and then waits: there is no `skipWaiting`, so it takes over only when a page
// sends it `{type: "SKIP_WAITING"}` (Serwist listens for that message itself). Nothing is cached at run
// time, so the Worker's own answers (`/api/*`, any non-GET) always reach the network.
const serwist = new Serwist({
  precacheEntries: PRECACHE_ENTRIES,
  clientsClaim: true,
  precacheOptions: {
    cleanupOutdatedCaches: true,
    // A file that is refused fails the install, so the old build stays until the next check. This takes
    // the place of Serwist's own check of the status.
    plugins: [
      {
        cacheWillUpdate: ({ request, response }) =>
          Promise.resolve(
            isPrecachedFile(new URL(request.url).pathname, response) ? response : null,
          ),
      },
    ],
    // The app is a single-page export, so any page address is served by the cached shell, except the API.
    navigateFallback: "/index.html",
    // Legal pages are static files, not app routes. The prefix ends in a slash, so `/legal` alone (a
    // valid story ID) still gets the shell. The help docs under `/docs` are static too, and
    // `public/_redirects` sends `/support` and `/delete-account` to two of them. The link card's
    // picture is a file that isn't precached, so opening it must reach the network. Each pattern is
    // matched against the path and the query together, so `/support?x=1` needs the `?`.
    navigateFallbackDenylist: [
      /^\/api(\/|$)/,
      new RegExp(`^${LEGAL_PAGE_PREFIX}`),
      /^\/(docs|support|delete-account)(\.html)?([/?]|$)/,
      new RegExp(`^${LINK_CARD_IMAGE_PATH.replace(".", "\\.")}([?]|$)`),
    ],
  },
});

serwist.addEventListeners();

// Browsers with declarative Web Push (Safari) show the notification themselves; the rest hand the
// same payload to this handler.
if (self instanceof ServiceWorkerGlobalScope) {
  const scope: ServiceWorkerGlobalScope = self;

  // Every script of this build is cached, and the cache answers first, so one that gets here belongs
  // to another build.
  serwist.registerCapture(
    ({ url, sameOrigin, request }) =>
      sameOrigin && request.destination === "script" && url.pathname.startsWith("/_expo/"),
    ({ url, request }) => scriptOrReload(url.pathname, () => scope.fetch(request)),
  );

  scope.addEventListener("push", (event) => {
    event.waitUntil(showPushedNotification(event.data?.text(), scope.registration));
  });

  scope.addEventListener("notificationclick", (event) => {
    event.notification.close();
    event.waitUntil(
      (async () => {
        const tabs = await scope.clients.matchAll({ type: "window", includeUncontrolled: true });
        await openNotifiedStory(event.notification.data, scope.location.origin, tabs, (url) =>
          scope.clients.openWindow(url),
        );
      })(),
    );
  });
}
