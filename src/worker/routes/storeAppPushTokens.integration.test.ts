import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { webSha256 } from "../../shared/pushSubscriptionId";
import { z } from "zod";

import { storeAppPushTokenIdOf } from "../../shared/storeAppPushTokenId";
import { loadStoreAppPushTokens } from "../db/storeAppPushTokenRepo";
import { findUserByClerkUserId } from "../db/userRepo";
import {
  createBrowser,
  createStory,
  createTestApp,
  newDisplayName,
  readError,
  T0,
  type Browser,
  type Clock,
} from "../testing/browser";
import { deleteStoreAppPushToken, putStoreAppPushToken } from "../testing/storeAppPushTokens";
import { signSessionToken } from "../testing/sessionToken";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { userIdOf } from "../testing/users";

const TOKEN = "ExponentPushToken[tokenOne0000000000000]";
const PATH = "/api/store-app-push-tokens";

async function pathOf(token: string): Promise<string> {
  return `${PATH}/${await storeAppPushTokenIdOf(token, webSha256)}`;
}

describe("store app push token routes", () => {
  let testEnv: TestEnv;
  const clock: Clock = { now: T0 };
  const app = createTestApp(clock);

  beforeAll(async () => {
    testEnv = await createTestEnv();
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  const newBrowser = () => createBrowser(app, testEnv.env);

  // A browser that has a cookie because it started a story.
  async function browserWithCookie(): Promise<{ browser: Browser; hash: string }> {
    const browser = newBrowser();
    await createStory(browser, newDisplayName());

    return { browser, hash: await userIdOf(testEnv.env.DB, browser) };
  }

  const storedFor = (userId: string) => loadStoreAppPushTokens(testEnv.env.DB, userId);

  async function storedTokens(token: string): Promise<string[]> {
    const stored = await testEnv.env.DB.prepare(
      "SELECT token FROM store_app_push_tokens WHERE token = ?",
    )
      .bind(token)
      .all();

    return z
      .array(z.object({ token: z.string() }))
      .parse(stored.results)
      .map((row) => row.token);
  }

  describe("PUT /api/store-app-push-tokens/:storeAppPushTokenId", () => {
    it("saves the token for the caller, keeps the last save time and answers 204", async () => {
      const { browser, hash } = await browserWithCookie();

      const response = await putStoreAppPushToken(browser, { token: TOKEN });
      clock.now = T0 + 5000;
      await putStoreAppPushToken(browser, { token: TOKEN, extra: true });
      clock.now = T0;

      expect(response.status).toBe(204);
      expect(await response.text()).toBe("");
      expect(await storedFor(hash)).toEqual([{ token: TOKEN }]);
      const stored = await testEnv.env.DB.prepare(
        "SELECT created_at FROM store_app_push_tokens WHERE token = ?",
      )
        .bind(TOKEN)
        .all();
      expect(stored.results).toEqual([{ created_at: T0 + 5000 }]);
    });

    it("moves a token to the user that saves it last", async () => {
      const [{ browser: first, hash: firstHash }, { browser: second, hash: secondHash }] =
        await Promise.all([browserWithCookie(), browserWithCookie()]);
      const token = "ExponentPushToken[shared00000000000000]";

      await putStoreAppPushToken(first, { token });
      await putStoreAppPushToken(second, { token });

      expect(await storedFor(firstHash)).toEqual([]);
      expect(await storedFor(secondHash)).toEqual([{ token }]);
    });

    it("takes all story events, and keeps it through an old app's PUT", async () => {
      const browser = newBrowser();
      await createStory(browser, newDisplayName());
      const token = "ExponentPushToken[allEvents0000000000000]";

      await putStoreAppPushToken(browser, { token, allStoryEvents: true });
      await putStoreAppPushToken(browser, { token });

      const stored = await testEnv.env.DB.prepare(
        "SELECT all_story_events FROM store_app_push_tokens WHERE token = ?",
      )
        .bind(token)
        .all();
      expect(stored.results).toEqual([{ all_story_events: 1 }]);
    });

    it("saves for the account user a session token names, with no cookie", async () => {
      const browser = newBrowser();
      browser.sessionToken = await signSessionToken("user_app_push", "http://localhost");
      await createStory(browser);
      const token = "ExponentPushToken[account0000000000000]";

      const response = await putStoreAppPushToken(browser, { token });

      expect(response.status).toBe(204);
      const user = await findUserByClerkUserId(testEnv.env.DB, "user_app_push");
      expect(await storedFor(user?.id ?? "")).toEqual([{ token }]);
    });

    it("answers 204 to a browser with no user, saves nothing and issues no cookie", async () => {
      const browser = newBrowser();
      const token = "ExponentPushToken[cookieless00000000000]";

      const response = await putStoreAppPushToken(browser, { token });

      expect(response.status).toBe(204);
      expect(browser.cookies.size).toBe(0);
      expect(await storedTokens(token)).toEqual([]);
    });

    it("drops the stored row when a request with no user sends its token", async () => {
      const { browser, hash } = await browserWithCookie();
      const token = "ExponentPushToken[signedout0000000000000]";
      await putStoreAppPushToken(browser, { token });

      const response = await putStoreAppPushToken(newBrowser(), { token });

      expect(response.status).toBe(204);
      expect(await storedFor(hash)).toEqual([]);
    });

    it("refuses a rejected session token rather than dropping the row", async () => {
      const { browser } = await browserWithCookie();
      const token = "ExponentPushToken[kept000000000000000]";
      await putStoreAppPushToken(browser, { token });
      const expired = newBrowser();
      expired.sessionToken = await signSessionToken("user_app_push", "http://localhost", {
        expiresInSeconds: -120,
      });
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

      const response = await putStoreAppPushToken(expired, { token });

      expect(response.status).toBe(401);
      expect(await readError(response)).toBe("invalid_session_token");
      expect(await storedTokens(token)).toEqual([token]);
      warn.mockRestore();
    });

    it.each([
      ["an empty token", { token: "" }],
      ["empty brackets", { token: "ExponentPushToken[]" }],
      ["another prefix", { token: "OtherPushToken[abc]" }],
      ["a token inside a URL", { token: "https://evil.example/ExponentPushToken[abc]" }],
      ["an over-long token", { token: `ExponentPushToken[${"a".repeat(100)}]` }],
      ["no token", {}],
      ["a non-object body", []],
    ])("answers 400 bad_request for %s", async (_name, body) => {
      const { browser } = await browserWithCookie();

      const response = await putStoreAppPushToken(browser, body);

      expect(response.status).toBe(400);
      expect(await readError(response)).toBe("bad_request");
    });

    it("answers 400 bad_request when the ID in the path is not the hash of the token", async () => {
      const { browser, hash } = await browserWithCookie();

      const response = await browser.put(await pathOf("ExponentPushToken[other0000000000000]"), {
        token: TOKEN,
      });

      expect(response.status).toBe(400);
      expect(await readError(response)).toBe("bad_request");
      expect(await storedFor(hash)).toEqual([]);
    });

    it("checks the body before the cookie, as other routes do", async () => {
      const response = await putStoreAppPushToken(newBrowser(), { token: "nope" });

      expect(response.status).toBe(400);
    });

    it("refuses another origin, a wrong content type and an oversize body", async () => {
      const { browser } = await browserWithCookie();

      const foreign = await putStoreAppPushToken(
        browser,
        { token: TOKEN },
        {
          origin: "https://evil.example",
        },
      );
      const noOrigin = await putStoreAppPushToken(browser, { token: TOKEN }, { origin: null });
      const wrongType = await putStoreAppPushToken(
        browser,
        { token: TOKEN },
        {
          contentType: "text/plain",
        },
      );
      const tooBig = await putStoreAppPushToken(browser, undefined, {
        rawBody: "x".repeat(9 * 1024),
      });

      expect([foreign.status, noOrigin.status, wrongType.status, tooBig.status]).toEqual([
        403, 403, 400, 413,
      ]);
      expect(await readError(foreign)).toBe("forbidden_origin");
    });
  });

  describe("DELETE /api/store-app-push-tokens/:storeAppPushTokenId", () => {
    it("removes only the caller's own token and answers 204", async () => {
      const { browser, hash } = await browserWithCookie();
      const keep = "ExponentPushToken[keep0000000000000]";
      await putStoreAppPushToken(browser, { token: TOKEN });
      await putStoreAppPushToken(browser, { token: keep });

      const response = await deleteStoreAppPushToken(browser, TOKEN);

      expect(response.status).toBe(204);
      expect(await storedFor(hash)).toEqual([{ token: keep }]);
    });

    it("answers 204 for a token that isn't stored, and leaves another user's alone", async () => {
      const [{ browser: owner, hash }, { browser: other }] = await Promise.all([
        browserWithCookie(),
        browserWithCookie(),
      ]);
      const token = "ExponentPushToken[owned00000000000000]";
      await putStoreAppPushToken(owner, { token });

      const unknown = await deleteStoreAppPushToken(other, "ExponentPushToken[none0000000000000]");
      const notYours = await deleteStoreAppPushToken(other, token);

      expect([unknown.status, notYours.status]).toEqual([204, 204]);
      expect(await storedFor(hash)).toEqual([{ token }]);
    });

    it("answers 204 to a browser with no cookie, deletes nothing and issues no cookie", async () => {
      const { browser, hash } = await browserWithCookie();
      const cookieless = newBrowser();
      const token = "ExponentPushToken[nocookie000000000000]";
      await putStoreAppPushToken(browser, { token });

      const response = await deleteStoreAppPushToken(cookieless, token);

      expect(response.status).toBe(204);
      expect(cookieless.cookies.size).toBe(0);
      expect(await storedFor(hash)).toEqual([{ token }]);
    });

    it("answers 400 bad_request to a DELETE that sends a body", async () => {
      const { browser, hash } = await browserWithCookie();
      const token = "ExponentPushToken[withbody0000000000000]";
      await putStoreAppPushToken(browser, { token });

      const response = await browser.delete(await pathOf(token), { token });

      expect(response.status).toBe(400);
      expect(await readError(response)).toBe("bad_request");
      expect(await storedFor(hash)).toEqual([{ token }]);
    });

    it("answers 404 not_found for an ID that can't be an store app push token ID", async () => {
      const { browser } = await browserWithCookie();

      const response = await browser.delete(`${PATH}/not-an-id`);

      expect(response.status).toBe(404);
      expect(await readError(response)).toBe("not_found");
    });

    it("refuses another origin", async () => {
      const { browser } = await browserWithCookie();

      const response = await deleteStoreAppPushToken(browser, TOKEN, {
        origin: "https://evil.example",
      });

      expect(response.status).toBe(403);
    });
  });
});
