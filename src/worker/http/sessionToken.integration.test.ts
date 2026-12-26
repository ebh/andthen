import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { myStoriesResponseSchema } from "../../shared/api";
import { findUserByClerkUserId } from "../db/userRepo";
import {
  createBrowser,
  createPhone,
  createStory,
  createTestApp,
  readError,
  T0,
  type Browser,
  type Clock,
  nameInTest,
  COPYRIGHT_TERMS_VERSION,
} from "../testing/browser";
import { signSessionToken, type SessionTokenOptions } from "../testing/sessionToken";
import { createTestEnv, type TestEnv } from "../testing/testEnv";

const ORIGIN = "http://localhost";

describe("session tokens", () => {
  let testEnv: TestEnv;
  const clock: Clock = { now: T0 };
  const app = createTestApp(clock);

  beforeAll(async () => {
    testEnv = await createTestEnv();
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  function newBrowser(): Browser {
    return createBrowser(app, testEnv.env, ORIGIN);
  }

  async function signedIn(clerkUserId: string, options?: SessionTokenOptions): Promise<Browser> {
    const browser = newBrowser();
    browser.sessionToken = await signSessionToken(clerkUserId, ORIGIN, options);

    return browser;
  }

  describe("a valid token", () => {
    it("reads as a user with no stories and issues no cookie", async () => {
      const browser = await signedIn("user_reads");

      const response = await browser.get("/api/stories");

      expect(response.status).toBe(200);
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(await storyIds(browser)).toEqual([]);
    });

    it("makes an account user on the first write, once, and issues no cookie", async () => {
      const first = await signedIn("user_writes");
      const second = await signedIn("user_writes");

      const storyId = await createStory(first);
      // The account user already has a name from the first story, so this one sends none.
      const again = await second.post("/api/stories", {
        copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
        opening: "Once more.",
      });
      expect(again.status).toBe(201);

      expect(first.cookies.size).toBe(0);
      const users = await testEnv.env.DB.prepare(
        "SELECT COUNT(*) AS count FROM users WHERE clerk_user_id = ?",
      )
        .bind("user_writes")
        .first();
      expect(z.object({ count: z.number() }).parse(users).count).toBe(1);
      expect(await storyIds(second)).toContain(storyId);
    });

    it("finds the same account user from another browser with no cookie", async () => {
      const phone = await signedIn("user_two_devices");
      const storyId = await createStory(phone);
      const laptop = await signedIn("user_two_devices");

      expect(await storyIds(laptop)).toEqual([storyId]);
      expect(await findUserByClerkUserId(testEnv.env.DB, "user_two_devices")).not.toBeNull();
    });

    it("decides alone: the browser token's user is not consulted", async () => {
      const anonymous = newBrowser();
      await createStory(anonymous);
      anonymous.sessionToken = await signSessionToken("user_not_the_cookie", ORIGIN);

      expect(await storyIds(anonymous)).toEqual([]);
    });
  });

  // Clerk leaves `azp` out of tokens issued to native apps. The rule itself is unit tested in
  // src/worker/http/sessionToken.test.ts; this pins that the request's header reaches it.
  describe("a token without azp", () => {
    it("is accepted from a store app, which sends X-Device-Token", async () => {
      const phone = createPhone(app, testEnv.env);
      phone.sessionToken = await signSessionToken("user_native", ORIGIN, {
        nativeToken: true,
      });

      const storyId = await createStory(phone);

      expect(await storyIds(phone)).toEqual([storyId]);
      expect(await findUserByClerkUserId(testEnv.env.DB, "user_native")).not.toBeNull();
    });

    it("is refused from a browser, even one that sends no Origin", async () => {
      const browser = await signedIn("user_browser_no_azp", { nativeToken: true });
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

      const response = await browser.get("/api/stories");

      expect(response.status).toBe(401);
      expect(await readError(response)).toBe("invalid_session_token");
      warn.mockRestore();
    });

    it.each(["", "not-a-device-token"])(
      "is refused when X-Device-Token is %j, which is no device token",
      async (header) => {
        const browser = await signedIn("user_bad_header", { nativeToken: true });
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

        const response = await browser.get("/api/stories", {
          headers: { "X-Device-Token": header },
        });

        expect(response.status).toBe(401);
        warn.mockRestore();
      },
    );

    it("is refused from a store app when the token's azp names another origin", async () => {
      const phone = createPhone(app, testEnv.env);
      phone.sessionToken = await signSessionToken("user_x", "https://evil.example");
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

      const response = await phone.get("/api/stories");

      expect(response.status).toBe(401);
      warn.mockRestore();
    });
  });

  describe("a token that is present and bad", () => {
    // Why a token fails is unit tested in src/worker/http/sessionToken.test.ts. This pins that a
    // rejection reaches the client as 401 with its challenge and that the server logs it.
    it("is refused with 401 and a challenge", async () => {
      const browser = newBrowser();
      browser.sessionToken = await signSessionToken("user_x", ORIGIN, { expiresInSeconds: -120 });
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

      const response = await browser.get("/api/stories");

      expect(response.status).toBe(401);
      expect(response.headers.get("WWW-Authenticate")).toBe('Bearer error="invalid_token"');
      expect(await readError(response)).toBe("invalid_session_token");
      expect(warn).toHaveBeenCalledOnce();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("Session token rejected: "));
      warn.mockRestore();
    });

    it("never falls back to the browser token", async () => {
      const browser = newBrowser();
      const storyId = await createStory(browser);
      browser.sessionToken = "not-a-jwt";
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

      const response = await browser.get(`/api/stories/${storyId}`);

      expect(response.status).toBe(401);
      warn.mockRestore();
    });

    it("refuses an Authorization header that is not a Bearer token", async () => {
      const browser = newBrowser();

      const response = await browser.get("/api/stories", {
        headers: { Authorization: "Basic dXNlcjpwYXNz" },
      });

      expect(response.status).toBe(401);
      expect(response.headers.get("WWW-Authenticate")).toBe('Bearer error="invalid_token"');
      expect(await readError(response)).toBe("invalid_session_token");
    });

    it("issues no cookie and creates nothing on a write", async () => {
      const browser = newBrowser();
      browser.sessionToken = await signSessionToken("user_x", ORIGIN, { expiresInSeconds: -120 });
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

      const response = await browser.post("/api/stories", {
        copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
        displayName: nameInTest("Ana"),
        opening: "Once upon a time.",
      });

      expect(response.status).toBe(401);
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(await findUserByClerkUserId(testEnv.env.DB, "user_x")).toBeNull();
      warn.mockRestore();
    });
  });
});

async function storyIds(browser: Browser): Promise<string[]> {
  const response = await browser.get("/api/stories");
  expect(response.status).toBe(200);

  return myStoriesResponseSchema.parse(await response.json()).stories.map((story) => story.id);
}
