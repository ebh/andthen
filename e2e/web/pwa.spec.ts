import { expect, type Page } from "@playwright/test";

import { startVersionProxy, type VersionProxy } from "./versionProxy.ts";
import { PHONE, addPassage, apiWriter, joinStory, test } from "./writers.ts";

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
