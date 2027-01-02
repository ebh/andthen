import { expect, type Page } from "@playwright/test";

import { startVersionProxy, type VersionProxy } from "./versionProxy.ts";
import { PHONE, addPassage, apiWriter, joinStory, startStory, storyText, test } from "./writers.ts";

// The config blocks service workers so route mocks keep working; these tests are about the worker.
test.use({ serviceWorkers: "allow" });

test("the service worker registers and controls the page", async ({ page }) => {
  await page.goto("/");

  await expectControlled(page);
  expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toMatch(
    /\/sw\.js$/,
  );
});

test("the app shell loads offline, on the start page and on a deep link", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expectControlled(page);

  await context.setOffline(true);

  await expectShellFromWorker(page, "/");
  await expectShellFromWorker(page, "/abcde");
});

test("legal pages are served as static pages, not the app shell", async ({ page }) => {
  await page.goto("/");
  await expectControlled(page);

  const current = await page.goto("/legal/privacy-policy");

  expect(current?.fromServiceWorker()).toBe(false);
  await expect(page.getByRole("heading", { level: 1, name: "Privacy policy" })).toBeVisible();
  await expect(page).toHaveTitle(/^Privacy policy, version \d+$/);

  await page.goto("/legal/privacy-policy/v1");

  await expect(page).toHaveTitle("Privacy policy, version 1");
  await expect(page.getByText("Version 1 · Effective")).toBeVisible();
});

test("the link card's picture is served as a picture, not the app shell", async ({ page }) => {
  await page.goto("/");
  await expectControlled(page);

  const response = await page.goto("/link-card.png");

  expect(response?.fromServiceWorker()).toBe(false);
  expect(response?.headers()["content-type"]).toBe("image/png");
});

// The app stores link to the help docs from outside the app, and published legal documents link to the
// old addresses, so each must load for someone who has the app open.
for (const { address, path, title } of [
  { address: "/docs/support", path: "/docs/support", title: "Get help with And then" },
  { address: "/support", path: "/docs/support", title: "Get help with And then" },
  { address: "/support/", path: "/docs/support", title: "Get help with And then" },
  { address: "/support?from=store", path: "/docs/support", title: "Get help with And then" },
  { address: "/support.html", path: "/docs/support", title: "Get help with And then" },
  {
    address: "/docs/delete-account",
    path: "/docs/delete-account",
    title: "Delete your And then account or data",
  },
  {
    address: "/delete-account",
    path: "/docs/delete-account",
    title: "Delete your And then account or data",
  },
  {
    address: "/delete-account.html",
    path: "/docs/delete-account",
    title: "Delete your And then account or data",
  },
  {
    address: "/delete-account?x=1",
    path: "/docs/delete-account",
    title: "Delete your And then account or data",
  },
]) {
  test(`${address} leads to the help doc at ${path}, not the app shell`, async ({ page }) => {
    await page.goto("/");
    await expectControlled(page);

    const response = await page.goto(address);

    expect(response?.fromServiceWorker()).toBe(false);
    expect(new URL(page.url()).pathname).toBe(path);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole("link", { name: "support@andthen.page" })).toHaveAttribute(
      "href",
      "mailto:support@andthen.page",
    );
  });
}

// No page is at these addresses, so these check only that the worker leaves them to the network.
for (const address of ["/docs", "/docs?from=store", "/docs/a-help-doc"]) {
  test(`${address} goes to the network, not the app shell`, async ({ page }) => {
    await page.goto("/");
    await expectControlled(page);

    const response = await page.goto(address);

    expect(response?.fromServiceWorker()).toBe(false);
  });
}

test("the API is never answered from the cache", async ({ page, context }) => {
  await page.goto("/");
  await expectControlled(page);
  expect(await fetchStatus(page, "/api/health")).toBe(200);

  await context.setOffline(true);

  expect(await fetchStatus(page, "/api/health")).toBe("network error");
});

test("a new version waits, is offered in a notice, and takes over when the user taps Update", async ({
  page,
  request,
  baseURL,
}) => {
  const proxy = await startVersionProxy(baseURL ?? "");

  try {
    await page.goto(proxy.url);
    await expectControlled(page);
    expect(await whichVersion(page)).toBe("no answer");

    // A new deploy: the same worker plus a reply that names the build.
    const current = await (await request.get("/sw.js")).text();
    proxy.replaceWorkerScript(`${current}
self.addEventListener("message", (event) => {
  if (event.data === "WHICH_VERSION") event.source.postMessage("new");
});`);

    await page.evaluate(async () => {
      await (await navigator.serviceWorker.ready).update();
    });

    await expect(
      page.getByRole("status").filter({ hasText: "A new version is ready." }),
    ).toBeVisible();
    expect(await whichVersion(page)).toBe("no answer");

    await Promise.all([
      page.waitForEvent("load"),
      page.getByRole("button", { name: "Update" }).click(),
    ]);

    await expect(page.getByRole("heading", { level: 1, name: "And then…" })).toBeVisible();
    await expect.poll(() => whichVersion(page)).toBe("new");
    await expect(page.getByRole("button", { name: "Update" })).toHaveCount(0);
  } finally {
    await proxy.close();
  }
});

test("the notice stays at the foot of the page while a story opens for the first time", async ({
  page,
  names,
  baseURL,
}) => {
  const proxy = await startVersionProxy(baseURL ?? "");

  try {
    const storyId = await apiWriter().start("The lighthouse went dark at noon.", names.ben);
    await joinStory(page, `/${storyId}`, names.ana);
    await page.goto(proxy.url);
    await offerNewVersion(page, proxy);
    // A page that is empty for a few frames lets the notice up to the top, too briefly for a check
    // that waits for the page to settle.
    await page.evaluate(() => {
      const tops = new Set<number>();
      const look = (): void => {
        const notice = [...document.querySelectorAll("[role=status]")].find(({ textContent }) =>
          textContent.includes("A new version is ready."),
        );
        tops.add(Math.round(notice?.getBoundingClientRect().top ?? -1));
        requestAnimationFrame(look);
      };
      look();
      Object.assign(window, { noticeTops: tops });
    });

    await page.getByRole("region", { name: "Your stories" }).getByRole("link").click();
    await expect(page.getByLabel("Your passage")).toBeVisible();

    const places = await page.evaluate(() =>
      "noticeTops" in window && window.noticeTops instanceof Set ? window.noticeTops.size : 0,
    );
    expect(places).toBe(1);
  } finally {
    await proxy.close();
  }
});

test("once one tab has updated, another offers to reload and keeps its draft", async ({
  page,
  context,
  names,
  baseURL,
}) => {
  const proxy = await startVersionProxy(baseURL ?? "");

  try {
    const storyId = await apiWriter().start("The lighthouse went dark at noon.", names.ben);
    await joinStory(page, `/${storyId}`, names.ana);
    await page.goto(`${proxy.url}/${storyId}`);
    await page.getByLabel("Your passage").fill("A boat drifted in.");
    await expectControlled(page);
    // The slow way to update clears every cache and the worker, and turn notifications with it.
    await page.evaluate(async () => {
      await caches.open("still here");
    });
    const other = await context.newPage();
    await other.goto(proxy.url);
    await offerNewVersion(other, proxy);
    await update(other);

    await expect(page.getByLabel("Your passage")).toHaveValue("A boat drifted in.");
    await update(page);

    await expect(page.getByLabel("Your passage")).toHaveValue("A boat drifted in.");
    await expect(page.getByRole("button", { name: "Update" })).toHaveCount(0);
    expect(await page.evaluate(async () => caches.has("still here"))).toBe(true);
  } finally {
    await proxy.close();
  }
});

test("a new version is not offered when the server no longer has its script", async ({
  page,
  baseURL,
}) => {
  const proxy = await startVersionProxy(baseURL ?? "");

  try {
    await page.goto(proxy.url);
    await expectControlled(page);
    const current = await (await page.request.get("/sw.js")).text();
    const gone = current.replaceAll(/entry-[0-9a-f]+\.js/g, "entry-0123.js");
    expect(gone).not.toBe(current);
    proxy.replaceWorkerScript(gone);

    const outcome = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      const installing = await new Promise<ServiceWorker | null>((resolve) => {
        registration.addEventListener("updatefound", () => {
          resolve(registration.installing);
        });
        void registration.update();
      });
      await new Promise<void>((resolve) => {
        installing?.addEventListener("statechange", () => {
          resolve();
        });
      });

      return installing?.state;
    });

    expect(outcome).toBe("redundant");
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "And then…" })).toBeVisible();
    await expect(page.getByText("A new version is ready.")).toHaveCount(0);
  } finally {
    await proxy.close();
  }
});

// This build has every page in one script, so the tests ask for a file that is not there, just after
// moving in the app, as an older build does to open a page.
test.describe("a tab that asks for a file an older build had", () => {
  test("reloads once, on the story its reader has just opened", async ({ page, names }) => {
    const opening = "The lighthouse went dark at noon.";
    const storyId = await apiWriter().start(opening, names.ben);
    await joinStory(page, `/${storyId}`, names.ana);
    // A worker that becomes active after the next page is requested, but before it arrives, does not
    // control that page until a reload.
    await expectControlled(page);
    await page.goto("/");
    await expectControlled(page);
    await page.getByRole("region", { name: "Your stories" }).getByRole("link").click();
    await expect(page).toHaveURL(`/${storyId}`);

    await expectOneReload(page);

    await expect(page).toHaveURL(`/${storyId}`);
    await expect(storyText(page)).toContainText(opening);
  });

  test("reloads on the story its writer has just started", async ({ page, names }) => {
    const opening = "Rain fell on the empty station.";
    await page.goto("/");
    await expectControlled(page);
    const story = await startStory(page, names.ana, opening);

    await expectOneReload(page);

    await expect(page).toHaveURL(story);
    await expect(storyText(page)).toContainText(opening);
  });
});

async function expectOneReload(page: Page): Promise<void> {
  let loads = 0;
  page.on("request", (request) => {
    loads += request.isNavigationRequest() && request.frame() === page.mainFrame() ? 1 : 0;
  });
  const askForGoneFile = (): Promise<void> =>
    page.evaluate(() => {
      const script = document.createElement("script");
      script.src = "/_expo/static/js/web/gone-0123.js";
      document.body.append(script);
    });

  // Listened for first: until the new page arrives, `waitForLoadState` answers for the old one.
  const reloaded = page.waitForEvent("load");
  await askForGoneFile();
  await reloaded;
  expect(loads).toBe(1);
  // Asking again must not start a loop.
  await askForGoneFile();
  await page.waitForTimeout(1500);
  expect(loads).toBe(1);
}

// A story fills the window and keeps bars of its own at the foot of it, where the notice also sits.
// Playwright clicks only what a pointer can reach, so a bar laid over the notice fails these.
for (const { name, viewport } of [
  { name: "a laptop", viewport: { width: 1440, height: 800 } },
  { name: "a tablet", viewport: { width: 820, height: 1180 } },
  { name: "a phone", viewport: PHONE },
]) {
  test(`on ${name} a writer can update in the middle of a turn, and keeps the draft`, async ({
    page,
    names,
    baseURL,
  }) => {
    const proxy = await startVersionProxy(baseURL ?? "");

    try {
      await page.setViewportSize(viewport);
      const storyId = await apiWriter().start("The lighthouse went dark at noon.", names.ben);
      await joinStory(page, `/${storyId}`, names.ana);
      // A cookie belongs to a host, not a port, so the writer is still herself through the proxy.
      await page.goto(`${proxy.url}/${storyId}`);
      const draft = "A boat drifted in, and nobody was aboard. ".repeat(6).trim();
      await page.getByLabel("Your passage").fill(draft);
      await offerNewVersion(page, proxy);

      const send = page.getByRole("button", { name: "Add to the story" });
      await expect(send).toBeInViewport({ ratio: 1 });
      await send.click({ trial: true });
      await update(page);

      await expect(page).toHaveURL(`${proxy.url}/${storyId}`);
      await expect(page.getByLabel("Your passage")).toHaveValue(draft);
      await expect(page.getByRole("button", { name: "Update" })).toHaveCount(0);
    } finally {
      await proxy.close();
    }
  });

  test(`on ${name} a writer can update while someone else has the turn`, async ({
    page,
    names,
    baseURL,
  }) => {
    const proxy = await startVersionProxy(baseURL ?? "");

    try {
      await page.setViewportSize(viewport);
      const storyId = await apiWriter().start("The lighthouse went dark at noon.", names.ben);
      await joinStory(page, `/${storyId}`, names.ana);
      await addPassage(page, "A boat drifted in.");
      await page.goto(`${proxy.url}/${storyId}`);
      await expect(page.getByText("A boat drifted in.")).toBeVisible();
      await offerNewVersion(page, proxy);

      await update(page);

      await expect(page.getByText("A boat drifted in.")).toBeVisible();
      await expect(page.getByRole("button", { name: "Update" })).toHaveCount(0);
    } finally {
      await proxy.close();
    }
  });
}

/** Deploys a build that differs only by a comment, and waits until the page offers it. */
async function offerNewVersion(page: Page, proxy: VersionProxy): Promise<void> {
  await expectControlled(page);
  const current = await (await page.request.get("/sw.js")).text();
  proxy.replaceWorkerScript(`${current}\n// A newer build.`);
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });

  await expect(page.getByText("A new version is ready.")).toBeInViewport({ ratio: 1 });
}

async function update(page: Page): Promise<void> {
  await Promise.all([
    page.waitForEvent("load"),
    page.getByRole("button", { name: "Update" }).click(),
  ]);
}

async function expectShellFromWorker(page: Page, path: string): Promise<void> {
  const response = await page.goto(path);

  expect(response?.fromServiceWorker()).toBe(true);
  await expect(page).toHaveTitle("And then…");
  await expect(page.getByRole("heading", { level: 1, name: "And then…" })).toBeVisible();
}

async function expectControlled(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
}

async function fetchStatus(page: Page, path: string): Promise<number | "network error"> {
  return page.evaluate(
    (url) =>
      fetch(url).then(
        (response) => response.status,
        () => "network error" as const,
      ),
    path,
  );
}

/** Asks the page's service worker which build it is: only the replacement answers. */
async function whichVersion(page: Page): Promise<string> {
  return page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        navigator.serviceWorker.addEventListener(
          "message",
          (event) => {
            resolve(String(event.data));
          },
          { once: true },
        );
        navigator.serviceWorker.controller?.postMessage("WHICH_VERSION");
        setTimeout(() => {
          resolve("no answer");
        }, 500);
      }),
  );
}
