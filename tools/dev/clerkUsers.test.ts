import { describe, expect, it } from "vitest";

import {
  isNotFound,
  requireTestKey,
  testUserEmail,
  withTestUser,
  type TestUserApi,
} from "./clerkUsers.ts";
import { isClerkTestUser } from "./devClean.ts";

function fakeApi(): TestUserApi & { calls: string[] } {
  const live = new Set<string>();
  const calls: string[] = [];

  return {
    calls,
    create: (email) => {
      calls.push(`create ${email}`);
      live.add("user_1");

      return Promise.resolve("user_1");
    },
    remove: (id) => {
      calls.push(`remove ${id}`);
      live.delete(id);

      return Promise.resolve();
    },
    exists: (id) => Promise.resolve(live.has(id)),
  };
}

describe("requireTestKey", () => {
  it("returns a development key", () => {
    expect(requireTestKey("sk_test_abc")).toBe("sk_test_abc");
  });

  it.each([["sk_live_abc"], ["abc"], [""]])("refuses %j", (key) => {
    expect(() => requireTestKey(key)).toThrow("sk_test_");
  });

  it("says where the key goes when there is none", () => {
    expect(() => requireTestKey(null)).toThrow(".dev.vars");
  });
});

describe("testUserEmail", () => {
  it("makes an address that the cleaner counts as a test user", () => {
    const email = testUserEmail("web-ab12");

    expect(email).toBe("web-ab12+clerk_test@example.com");
    expect(isClerkTestUser({ id: "u", emailAddresses: [email], createdAt: 0 })).toBe(true);
  });
});

describe("isNotFound", () => {
  it.each([
    [{ status: 404, clerkError: true }, true],
    [{ status: 500 }, false],
    [new Error("404"), false],
    [null, false],
  ])("%j is %s", (error, expected) => {
    expect(isNotFound(error)).toBe(expected);
  });
});

describe("withTestUser", () => {
  it("keeps the work's error and says the delete failed too", async () => {
    const api: TestUserApi = {
      ...fakeApi(),
      remove: () => Promise.reject(new Error("rate limited")),
    };
    const failure = await withTestUser(api, "a+clerk_test@example.com", () =>
      Promise.reject(new Error("boom")),
    ).catch((error: unknown) => error);

    expect(failure).toMatchObject({
      message: "boom (The test user user_1 was not deleted: rate limited)",
      cause: new Error("boom"),
    });
  });

  it("throws the delete's error when the work succeeded", async () => {
    const api: TestUserApi = {
      ...fakeApi(),
      remove: () => Promise.reject(new Error("rate limited")),
    };

    await expect(
      withTestUser(api, "a+clerk_test@example.com", () => Promise.resolve(1)),
    ).rejects.toThrow("rate limited");
  });

  it("makes the user, runs the work with it and deletes the user", async () => {
    const api = fakeApi();

    const run = await withTestUser(api, "a+clerk_test@example.com", ({ id, email }) =>
      Promise.resolve(`${id} ${email}`),
    );

    expect(run).toEqual({ result: "user_1 a+clerk_test@example.com", removed: true });
    expect(api.calls).toEqual(["create a+clerk_test@example.com", "remove user_1"]);
  });

  it("deletes the user when the work throws, and passes the error on", async () => {
    const api = fakeApi();

    await expect(
      withTestUser(api, "a+clerk_test@example.com", () => Promise.reject(new Error("boom"))),
    ).rejects.toThrow("boom");

    expect(api.calls).toEqual(["create a+clerk_test@example.com", "remove user_1"]);
  });

  it("reports a user that is still listed after the delete", async () => {
    const api: TestUserApi = { ...fakeApi(), exists: () => Promise.resolve(true) };

    expect(
      (await withTestUser(api, "a+clerk_test@example.com", () => Promise.resolve(1))).removed,
    ).toBe(false);
  });

  it("refuses an address that is not a test address, without making a user", async () => {
    const api = fakeApi();

    await expect(withTestUser(api, "real@example.com", () => Promise.resolve(1))).rejects.toThrow(
      "+clerk_test",
    );
    expect(api.calls).toEqual([]);
  });
});
