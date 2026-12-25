import { runInNewContext } from "node:vm";

import { afterEach, expect, it, vi } from "vitest";

import { forgetReloadedPage, scriptOrReload } from "./staleTab";

const PATH = "/_expo/static/js/web/[storyId]-0123.js";

afterEach(() => {
  sessionStorage.clear();
});

const gone = () => Promise.resolve(new Response(null, { status: 404 }));

/** Runs the answer the way a page would, and counts how often it reloads. */
async function reloadsFrom(response: Response): Promise<number> {
  const reload = vi.fn<() => void>();
  runInNewContext(await response.text(), { location: { reload }, sessionStorage });

  return reload.mock.calls.length;
}

it("passes on a script that the server has", async () => {
  const script = new Response("run()", { headers: { "content-type": "text/javascript" } });

  await expect(scriptOrReload(PATH, () => Promise.resolve(script))).resolves.toBe(script);
});

it("passes on a failure that does not say the script is gone", async () => {
  const busy = new Response(null, { status: 503 });

  await expect(scriptOrReload(PATH, () => Promise.resolve(busy))).resolves.toBe(busy);
  await expect(
    scriptOrReload(PATH, () => Promise.reject(new TypeError("offline"))),
  ).rejects.toThrow("offline");
});

it.each([
  ["the app's page stands in for it", 200, "text/html; charset=utf-8"],
  ["the server says so", 404, "text/plain"],
])("reloads the page once for a script that is gone, when %s", async (_name, status, type) => {
  const answer = () =>
    scriptOrReload(PATH, () =>
      Promise.resolve(new Response("", { status, headers: { "content-type": type } })),
    );

  const response = await answer();
  expect(response.headers.get("content-type")).toBe("text/javascript");
  expect(await reloadsFrom(response)).toBe(1);

  expect(await reloadsFrom(await answer())).toBe(0);
});

it("reloads again for another script, which a later build has replaced", async () => {
  expect(await reloadsFrom(await scriptOrReload(PATH, gone))).toBe(1);
  expect(await reloadsFrom(await scriptOrReload("/_expo/other.js", gone))).toBe(1);
});

it("forgets the address it reloaded at, which can name a story", async () => {
  await reloadsFrom(await scriptOrReload(PATH, gone));

  forgetReloadedPage({
    write: (key, value) => {
      sessionStorage.setItem(key, value);
    },
  });

  expect(sessionStorage.getItem("reloadedFor")).toBe("");
});
