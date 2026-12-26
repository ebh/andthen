import { afterEach, describe, expect, it, vi } from "vitest";

import { clerkUserDeleter, selectClerkUserDeleter } from "./clerkUsers";

afterEach(() => {
  vi.restoreAllMocks();
});

/** A Clerk call that fails with an error carrying `status`, as Clerk's errors do. */
const failing = (status: number | undefined) =>
  clerkUserDeleter(() => Promise.reject(Object.assign(new Error("Clerk"), { status })));

describe("clerkUserDeleter", () => {
  it("deletes the user it is asked to", async () => {
    const deleteUser = vi.fn<(clerkUserId: string) => Promise<unknown>>(() => Promise.resolve({}));

    expect(await clerkUserDeleter(deleteUser)("user_1")).toBe(true);
    expect(deleteUser).toHaveBeenCalledExactlyOnceWith("user_1");
  });

  it("counts a user that is already gone as deleted", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(await failing(404)("user_1")).toBe(true);
    expect(log).not.toHaveBeenCalled();
  });

  it.each([
    ["Clerk answers 500", 500, 500],
    ["Clerk refuses the key", 401, 401],
    ["the request never arrives", undefined, "none"],
  ])("fails, and logs no ID, when %s", async (_when, status, logged) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(await failing(status)("user_1")).toBe(false);
    expect(log).toHaveBeenCalledExactlyOnceWith("Clerk user not deleted", { status: logged });
  });
});

describe("selectClerkUserDeleter", () => {
  it.each([{}, { CLERK_SECRET_KEY: "" }])("has no deleter without the key: %o", (env) => {
    expect(selectClerkUserDeleter(env)).toBeNull();
  });

  it("has a deleter with the key", () => {
    expect(selectClerkUserDeleter({ CLERK_SECRET_KEY: "sk_test_stub" })).toBeTypeOf("function");
  });
});
