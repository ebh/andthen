import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { errorBodySchema } from "../../shared/api";
import { LINK_CARD_TIMEOUT_MS } from "../config";
import {
  createBrowser,
  createStory,
  createTestApp,
  joinStory,
  nameInTest,
  T0,
} from "../testing/browser";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { userIdOf } from "../testing/users";

const ORIGIN = "https://app.example";
const SHELL = "<html><head><title>And then…</title></head><body></body></html>";
const ETAG = '"shell"';

const never = () => new Promise(() => undefined);

/** A database that records whether a card was looked up. */
const unusedDatabase = () => ({ prepare: vi.fn<Env["DB"]["prepare"]>() });

/** Stands in for the static files: the shell for every page, and 304 to a browser that has it. */
function fakeAssets(respond?: (request: Request) => Response) {
  const asked: Request[] = [];
  const fetch = (input: Request) => {
    asked.push(input);
    if (respond !== undefined) {
      return Promise.resolve(respond(input));
    }
    const headers = {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=0, must-revalidate",
      "Content-Length": String(new TextEncoder().encode(SHELL).length),
      ETag: ETAG,
    };
    return Promise.resolve(
      input.headers.get("If-None-Match") === ETAG
        ? new Response(null, { status: 304, headers })
        : new Response(input.method === "HEAD" ? null : SHELL, { headers }),
    );
  };

  return { fetch, asked };
}

describe("a story's page", () => {
  let testEnv: TestEnv;
  const app = createTestApp({ now: T0 });

  beforeAll(async () => {
    testEnv = await createTestEnv();
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  const newBrowser = () => createBrowser(app, testEnv.env);
  const envWith = (bindings: object) => ({
    DB: testEnv.env.DB,
    ASSETS: fakeAssets(),
    ...bindings,
  });
  const open = (path: string, init: RequestInit = {}, env: object = envWith({})) =>
    app.request(`${ORIGIN}${path}`, init, env);
  const startStory = async (opening: string) => {
    const ada = newBrowser();
    const name = nameInTest("Ada");

    return { ada, name, storyId: await createStory(ada, name, opening) };
  };
  const run = (sql: string, ...values: string[]) =>
    testEnv.env.DB.prepare(sql)
      .bind(...values)
      .run();

  it("carries the story's first words and its starter's name", async () => {
    const { name, storyId } = await startStory('The lake went "missing".');

    const response = await open(`/${storyId.toUpperCase()}?from=chat`);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
    expect([response.headers.get("ETag"), response.headers.get("Content-Length")]).toEqual([
      null,
      null,
    ]);
    const page = await response.text();
    expect(page).toContain('property="og:title" content="The lake went &quot;missing&quot;."');
    expect(page).toContain(`content="${name} started a story. Help write what happens next."`);
    expect(page).toContain(`property="og:url" content="${ORIGIN}/${storyId}"`);
    expect(page).toContain(`property="og:image" content="${ORIGIN}/link-card.png"`);
  });

  // Nothing on the card may tell these apart from a story that never was.
  it("says nothing of an unknown story, a removed opening, or a suspended or deleted starter", async () => {
    const removed = await startStory("A removed opening.");
    await run("UPDATE passages SET removed_at = 1 WHERE story_id = ?", removed.storyId);
    const suspended = await startStory("A suspended writer's opening.");
    await run(
      "UPDATE users SET suspended_at = 1 WHERE id = ?",
      await userIdOf(testEnv.env.DB, suspended.ada),
    );
    const deleted = await startStory("A deleted writer's opening.");
    expect((await deleted.ada.delete("/api/users/me")).status).toBe(204);

    const pages = await Promise.all(
      ["zzzzz", removed.storyId, suspended.storyId, deleted.storyId].map(async (storyId) => {
        const page = await (await open(`/${storyId}`)).text();
        return page.replaceAll(storyId, "ID");
      }),
    );

    expect(pages[0]).toContain('property="og:title" content="And then…"');
    expect(new Set(pages).size).toBe(1);
  });

  // The invite page names only writers still in the story. A merge can leave a user with a
  // participant who left beside the one who stayed.
  it("names the starter only while they are in the story", async () => {
    const { ada, name, storyId } = await startStory("Ada was here.");
    await joinStory(newBrowser(), storyId);
    await run(
      `INSERT INTO participants (id, story_id, user_id, position, joined_at, left_at,
         display_name, display_name_key)
       SELECT id || 'gone', story_id, user_id, 99, joined_at, 1, 'Before', 'before'
       FROM participants WHERE story_id = ? AND position = 0`,
      storyId,
    );

    const stayed = await (await open(`/${storyId}`)).text();
    expect((await ada.post(`/api/stories/${storyId}/leave`, {})).status).toBe(204);
    const left = await (await open(`/${storyId}`)).text();

    expect(stayed).toContain(`content="${name} started a story.`);
    expect(left).toContain('property="og:title" content="Ada was here."');
    expect(left).toContain('content="Help write what happens next."');
    expect(left).not.toContain(name);
  });

  it("answers a browser that already has the shell with a page, not 304", async () => {
    const { storyId } = await startStory("A second visit.");
    const assets = fakeAssets();

    const response = await open(
      `/${storyId}`,
      {
        headers: {
          "If-None-Match": ETAG,
          "If-Modified-Since": "Thu, 01 Jan 2026 00:00:00 GMT",
          Range: "bytes=0-1",
        },
      },
      envWith({ ASSETS: assets }),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toContain('content="A second visit."');
    expect(Array.from(assets.asked[0]?.headers.keys() ?? [])).toEqual([]);
  });

  it("is the plain page when the lookup fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = {
      prepare: () => {
        throw new Error("no database");
      },
    };

    const response = await open("/ab3de", {}, envWith({ DB: broken }));

    expect([response.status, await response.text()]).toEqual([200, SHELL]);
    expect(response.headers.get("ETag")).toBe(ETAG);
    expect(error).toHaveBeenCalledWith("Could not add the link card", expect.any(Error));
    error.mockRestore();
  });

  it("is the plain page when the lookup is slow", async () => {
    vi.useFakeTimers();
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const slow = { prepare: () => ({ bind: () => ({ all: never }) }) };

    const answer = Promise.resolve(open("/ab3de", {}, envWith({ DB: slow })));
    await vi.advanceTimersByTimeAsync(LINK_CARD_TIMEOUT_MS);

    expect(await (await answer).text()).toBe(SHELL);
    error.mockRestore();
    vi.useRealTimers();
  });

  it.each([
    ["the home page", "/", "GET", {}],
    ["a page inside a story's address", "/ab3de/more", "GET", {}],
    ["a request for headers alone", "/ab3de", "HEAD", {}],
    ["a request that is not a read", "/ab3de", "POST", {}],
    // Someone who has blocked the starter must not get their words back in the page's head.
    ["a browser with a cookie", "/ab3de", "GET", { Cookie: "andthen_bt=token" }],
  ])("leaves %s to the static files", async (_case, path, method, extra) => {
    const assets = fakeAssets();
    const database = unusedDatabase();
    const headers = new Headers(extra);
    headers.set("If-Modified-Since", "Thu, 01 Jan 2026 00:00:00 GMT");

    const response = await open(
      path,
      { method, headers },
      envWith({ ASSETS: assets, DB: database }),
    );

    expect(response.headers.get("ETag")).toBe(ETAG);
    expect(assets.asked).toHaveLength(1);
    // Passed on as it came, so the static files can still answer 304.
    expect(assets.asked[0]?.headers.has("If-Modified-Since")).toBe(true);
    expect(database.prepare).not.toHaveBeenCalled();
  });

  // `/index` is a story ID to the Worker and a redirect to the static files.
  it.each([
    ["a redirect", new Response(null, { status: 307, headers: { Location: "/" } })],
    ["a file that is not a page", new Response("a", { headers: { "Content-Type": "text/css" } })],
    [
      "a page that was not found",
      new Response("a", { status: 404, headers: { "Content-Type": "text/html" } }),
    ],
    ["an answer with no type", new Response(null)],
  ])("passes on %s for a story's address", async (_case, answer) => {
    const assets = fakeAssets(() => answer);

    const database = unusedDatabase();

    const response = await open("/index", {}, envWith({ ASSETS: assets, DB: database }));

    expect(response).toBe(answer);
    expect(database.prepare).not.toHaveBeenCalled();
  });

  it("passes on a page it can't add a card to", async () => {
    const assets = fakeAssets(
      () => new Response("<p>Hello</p>", { headers: { "Content-Type": "text/html" } }),
    );

    const response = await open("/ab3de", {}, envWith({ ASSETS: assets }));

    expect(await response.text()).toBe("<p>Hello</p>");
  });

  it("leaves an unknown API path to the API", async () => {
    const response = await open("/api/nothing", { headers: { "X-Api-Level": "1000" } });

    expect(response.status).toBe(404);
    expect(errorBodySchema.parse(await response.json())).toEqual({ error: "not_found" });
  });
});
