import { afterEach, describe, expect, it, vi } from "vitest";

import { deleteMyData, type ApiResult } from "../api/api";
import { jsonResponse } from "../testing/testFixtures";
import { createDataDeletion, DELETE_CALLS, STEP_LIMIT_MS, type Deleter } from "./dataDeletion";
import { setSessionSource } from "./sessionToken";

const DELETED: ApiResult<null> = { ok: true, value: null };
const OFFLINE: ApiResult<null> = { ok: false, failure: { type: "network" } };
const UNFINISHED: ApiResult<null> = {
  ok: false,
  failure: { type: "rejected", status: 409, code: "stale_turn" },
};

afterEach(() => {
  setSessionSource(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A deletion whose every step notes itself in `steps`, and fails when its name is in `broken`. */
function deletion(answers: ApiResult<null>[] = [DELETED], broken: readonly string[] = []) {
  const steps: string[] = [];
  const step = (name: string) => (): Promise<void> => {
    steps.push(name);

    return broken.includes(name) ? Promise.reject(new Error(name)) : Promise.resolve();
  };
  const clearing = (name: string) => (): void => {
    steps.push(name);
    if (broken.includes(name)) {
      throw new Error(name);
    }
  };
  const service = createDataDeletion({
    deleteData: () => {
      steps.push("delete");

      return Promise.resolve(answers.shift() ?? DELETED);
    },
    clearDevice: [clearing("drafts"), clearing("kept values")],
    forgetDeviceToken: step("device token"),
  });
  const deleter: Deleter = {
    account: true,
    userId: "user_ana",
    signedInUserId: () => "user_ana",
    apple: false,
    forgetAlerts: step("alerts"),
    signOut: step("sign out"),
    recheckAccount: step("recheck account"),
  };

  return { service, steps, deleter };
}

const EVERY_STEP = ["delete", "drafts", "kept values", "alerts", "device token", "sign out"];

describe("createDataDeletion", () => {
  it("deletes, then clears the device, then signs out, and says it is done", async () => {
    const { service, steps, deleter } = deletion();

    const run = service.run({ ...deleter, apple: true });
    expect(service.getSnapshot()).toEqual({ type: "deleting" });
    await run;

    expect(steps).toEqual(EVERY_STEP);
    expect(service.getSnapshot()).toEqual({ type: "done", account: true, apple: true });
    service.finish();
    expect(service.getSnapshot()).toEqual({ type: "idle" });
  });

  // A sign-out that was already running ends with `finish`, which must not let a second run start.
  it("puts nothing away while it is still deleting", async () => {
    const { service, deleter } = deletion();

    const run = service.run(deleter);
    service.finish();

    expect(service.getSnapshot()).toEqual({ type: "deleting" });
    await run;
    expect(service.getSnapshot().type).toBe("done");
  });

  it("signs nobody out who had no account", async () => {
    const { service, steps, deleter } = deletion();

    await service.run({ ...deleter, account: false, userId: null });

    expect(steps).not.toContain("sign out");
    expect(service.getSnapshot()).toEqual({ type: "done", account: false, apple: false });
  });

  it("clears nothing when the deletion fails, and deletes on the next try", async () => {
    const { service, steps, deleter } = deletion([OFFLINE]);

    await service.run(deleter);

    expect(steps).toEqual(["delete"]);
    expect(service.getSnapshot()).toEqual({ type: "failed", userId: "user_ana", apple: false });
    await service.run(deleter);
    expect(service.getSnapshot().type).toBe("done");
  });

  it("calls again while the server has stories left, and gives up in the end", async () => {
    const some = deletion([UNFINISHED, UNFINISHED]);
    await some.service.run(some.deleter);
    expect(some.steps.filter((name) => name === "delete")).toHaveLength(3);
    expect(some.service.getSnapshot().type).toBe("done");

    const endless = deletion(Array.from({ length: DELETE_CALLS + 1 }, () => UNFINISHED));
    await endless.service.run(endless.deleter);
    expect(endless.steps).toHaveLength(DELETE_CALLS);
    expect(endless.service.getSnapshot()).toMatchObject({ type: "failed" });
  });

  it("runs every later step when one fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { service, steps, deleter } = deletion(
      [DELETED],
      ["drafts", "alerts", "device token", "sign out"],
    );

    await service.run(deleter);

    expect(steps).toEqual(EVERY_STEP);
    expect(service.getSnapshot().type).toBe("done");
  });

  it("does not wait for ever on a step that never answers", async () => {
    vi.useFakeTimers();
    const { service, deleter } = deletion();

    const run = service.run({ ...deleter, signOut: () => new Promise(() => undefined) });
    await vi.advanceTimersByTimeAsync(STEP_LIMIT_MS);
    await run;

    expect(service.getSnapshot().type).toBe("done");
  });

  // Pins that nobody who leaves in the middle misses how it ended, and that nobody is told twice.
  it("says it ended unseen only while the page that shows it is gone", async () => {
    const { service, deleter } = deletion([OFFLINE, OFFLINE]);
    service.pageShown();
    await service.run(deleter);
    expect(service.endedUnseen.getSnapshot()).toBe(false);
    expect(service.wasLeft()).toBe(false);
    service.markLeft();
    expect(service.endedUnseen.getSnapshot()).toBe(false);
    expect(service.wasLeft()).toBe(true);

    service.pageShown();
    const failing = service.run(deleter);
    service.markLeft();
    expect(service.endedUnseen.getSnapshot()).toBe(false);
    await failing;
    expect(service.endedUnseen.getSnapshot()).toBe(true);
    expect(service.wasLeft()).toBe(false);
    service.pageShown();
    expect(service.endedUnseen.getSnapshot()).toBe(false);

    const finishing = service.run(deleter);
    service.markLeft();
    await finishing;
    expect(service.endedUnseen.getSnapshot()).toBe(true);
    service.finish();
    expect(service.endedUnseen.getSnapshot()).toBe(false);
  });

  it("keeps a failure for its own page once another page's word of it is put away", async () => {
    const { service, deleter } = deletion([OFFLINE]);
    await service.run(deleter);

    service.putAway();

    expect(service.endedUnseen.getSnapshot()).toBe(false);
    expect(service.getSnapshot().type).toBe("failed");
    expect(service.wasLeft()).toBe(true);
  });

  // Pins that nobody is told that the account they have just signed in to is deleted.
  it("puts away how a deletion ended once someone else signs in", async () => {
    const { service, deleter } = deletion();
    await service.run(deleter);
    expect(service.endedUnseen.getSnapshot()).toBe(true);

    setSessionSource({ isLoaded: true, isSignedIn: true, getToken: () => Promise.resolve("ben") });

    expect(service.getSnapshot()).toEqual({ type: "idle" });
    expect(service.endedUnseen.getSnapshot()).toBe(false);
  });

  it("ignores a second press while it is deleting", async () => {
    const { service, steps, deleter } = deletion();

    await Promise.all([service.run(deleter), service.run(deleter)]);

    expect(steps.filter((name) => name === "delete")).toHaveLength(1);
  });
});

/** The real API client over a stubbed `fetch`, with Clerk as the test sets it. */
function againstServer(...answers: (() => Response)[]) {
  const clerk: { userId: string | null; token: string | null } = {
    userId: "user_ana",
    token: "token_ana",
  };
  const authorizations: (string | null)[] = [];
  const session = (userId: string | null, token = userId && `token_${userId}`): void => {
    clerk.userId = userId;
    clerk.token = token;
    setSessionSource({
      isLoaded: true,
      isSignedIn: userId !== null,
      getToken: () => Promise.resolve(clerk.token),
    });
  };
  vi.stubGlobal("fetch", (_url: string, init?: RequestInit) => {
    authorizations.push(new Headers(init?.headers).get("Authorization"));

    return Promise.resolve((answers.shift() ?? noContent)());
  });
  const signOut = vi.fn<() => Promise<void>>(() => Promise.resolve());
  const recheckAccount = vi.fn<() => Promise<void>>(() => Promise.resolve());
  const service = createDataDeletion({
    deleteData: deleteMyData,
    clearDevice: [],
    forgetDeviceToken: () => Promise.resolve(),
  });
  const deleter: Deleter = {
    account: true,
    userId: "user_ana",
    apple: true,
    signedInUserId: () => clerk.userId,
    forgetAlerts: () => Promise.resolve(),
    signOut,
    recheckAccount,
  };

  return { service, deleter, clerk, session, authorizations, signOut, recheckAccount };
}

const noContent = (): Response => new Response(null, { status: 204 });
const unfinished = (): Response => jsonResponse(409, { error: "stale_turn" });
const lost = (): Response => {
  throw new TypeError("Failed to fetch");
};
const merged = (): Response => jsonResponse(404, { error: "not_found" });
const broken = (): Response => jsonResponse(500, { error: "internal_error" });
const refused = (): Response => jsonResponse(401, { error: "invalid_session_token" });
const SIGNED_OUT = { type: "signedOut", account: true, apple: true };
const DEVICE_UNCONFIRMED = { type: "signedOut", account: false, apple: false };

describe("an account’s deletion", () => {
  // A request without a token would be answered for the device alone, with a 204 that the page
  // would report as the account gone.
  it("is not sent once the session is revoked, and says they were signed out", async () => {
    const { service, deleter, session, authorizations } = againstServer();
    session("user_ana", null);

    await service.run(deleter);
    expect(service.getSnapshot()).toMatchObject({ type: "failed" });
    session(null);

    expect(service.getSnapshot()).toEqual(SIGNED_OUT);
    session("user_ana", null);
    session(null);
    await service.run(deleter);
    expect(service.getSnapshot()).toEqual(SIGNED_OUT);
    expect(authorizations).toEqual([]);
  });

  it("is not repeated once they have signed out", async () => {
    const test = againstServer(() => {
      test.session(null);

      return unfinished();
    });
    test.session("user_ana");

    await test.service.run(test.deleter);

    expect(test.service.getSnapshot()).toEqual(SIGNED_OUT);
    expect(test.authorizations).toEqual(["Bearer token_user_ana"]);
    expect(test.signOut).not.toHaveBeenCalled();
  });

  it("is not repeated for whoever signed in meanwhile", async () => {
    const test = againstServer(() => {
      test.session(null);
      test.session("user_ben");

      return unfinished();
    });
    test.session("user_ana");

    await test.service.run(test.deleter);

    expect(test.service.getSnapshot()).toEqual({ type: "idle" });
    expect(test.service.endedUnseen.getSnapshot()).toBe(false);
    expect(test.authorizations).toHaveLength(1);
  });

  // The token that replaces a rejected one belongs to whoever is signed in by then.
  it("is not sent again with another account’s token", async () => {
    const test = againstServer(() => {
      test.session("user_ana", "token_ben");
      test.clerk.userId = "user_ben";

      return refused();
    });
    test.session("user_ana");

    await test.service.run(test.deleter);

    expect(test.authorizations).toEqual(["Bearer token_user_ana"]);
  });

  it("turns a failure on the page into being signed out, until a session appears", async () => {
    const { service, deleter, session, authorizations } = againstServer(broken);
    session("user_ana");

    await service.run(deleter);
    session(null);
    expect(service.getSnapshot()).toEqual(SIGNED_OUT);
    session("user_ana");

    expect(service.getSnapshot()).toEqual({ type: "idle" });
    expect(authorizations).toEqual(["Bearer token_user_ana"]);
  });

  // Clerk goes on showing the session of an account that was deleted while the answer was lost.
  it("asks Clerk about the account once a failure leaves no token to be had", async () => {
    const test = againstServer(lost, lost);
    test.session("user_ana");
    await test.service.run(test.deleter);
    expect(test.recheckAccount).not.toHaveBeenCalled();
    expect(test.service.getSnapshot()).toMatchObject({ type: "failed" });
    test.recheckAccount.mockImplementation(() => {
      test.session(null);

      return Promise.resolve();
    });

    test.session("user_ana", null);
    await test.service.run(test.deleter);

    expect(test.service.getSnapshot()).toEqual(SIGNED_OUT);
  });

  it("keeps the failure when Clerk can't be asked about the account", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const test = againstServer();
    test.recheckAccount.mockRejectedValue(new Error("offline"));
    test.session("user_ana", null);

    await test.service.run(test.deleter);

    expect(test.recheckAccount).toHaveBeenCalledOnce();
    expect(test.service.getSnapshot()).toMatchObject({ type: "failed", userId: "user_ana" });
  });

  // With no limit, a Clerk that never hands over the token would leave the page deleting for good.
  it("stops waiting for a token that never comes, and sends nothing", async () => {
    vi.useFakeTimers();
    const test = againstServer();
    test.session("user_ana");
    setSessionSource({
      isLoaded: true,
      isSignedIn: true,
      getToken: () => new Promise(() => undefined),
    });

    const run = test.service.run(test.deleter);
    // One limit for the call, and one for asking again before the account is rechecked.
    await vi.advanceTimersByTimeAsync(2 * STEP_LIMIT_MS);
    await run;

    expect(test.service.getSnapshot()).toMatchObject({ type: "failed" });
    expect(test.authorizations).toEqual([]);
  });

  it("says they were signed out when the server refuses the session twice", async () => {
    const { service, deleter, session } = againstServer(refused, refused);
    session("user_ana");

    await service.run(deleter);

    expect(service.getSnapshot()).toEqual(SIGNED_OUT);
  });
});

describe("a deletion with no account", () => {
  it("stops and asks about the account once someone is signed in", async () => {
    const test = againstServer(() => {
      test.session("user_ana");

      return unfinished();
    });
    test.session(null);

    await test.service.run({ ...test.deleter, account: false, userId: null });

    expect(test.service.getSnapshot()).toEqual({ type: "signedInMeanwhile" });
    expect(test.authorizations).toEqual([null]);
    test.service.finish();
    expect(test.service.getSnapshot()).toEqual({ type: "idle" });
  });

  // Left up, the question would greet whoever signs in next with deleting their account.
  it("drops the question about the account once that session ends", async () => {
    const test = againstServer(() => {
      test.session("user_ana");

      return unfinished();
    });
    test.session(null);
    await test.service.run({ ...test.deleter, account: false, userId: null });

    test.session(null);

    expect(test.service.getSnapshot()).toEqual({ type: "idle" });
  });

  // Its retry would be answered for the device alone, which holds nothing once they have signed in.
  it("drops a failure once someone signs in, so that signing out offers no retry", async () => {
    const test = againstServer(broken);
    test.session(null);
    await test.service.run({ ...test.deleter, account: false, userId: null });

    test.session("user_ana");
    test.session(null);

    expect(test.service.getSnapshot()).toEqual({ type: "idle" });
  });

  it("is not repeated once someone has signed in and out again during a call", async () => {
    const test = againstServer(() => {
      test.session("user_ana");
      test.session(null);

      return unfinished();
    });
    test.session(null);

    await test.service.run({ ...test.deleter, account: false, userId: null });

    expect(test.service.getSnapshot()).toEqual(DEVICE_UNCONFIRMED);
    expect(test.authorizations).toEqual([null]);
  });

  // The device's stories are in an account that another device signed in to. Only its session may
  // delete them, so "Try again" would fail for ever.
  it("asks someone to sign in when the server refuses the device alone", async () => {
    const test = againstServer(refused);
    test.session(null);

    await test.service.run({ ...test.deleter, account: false, userId: null });

    expect(test.service.getSnapshot()).toEqual(DEVICE_UNCONFIRMED);
    expect(test.authorizations).toEqual([null]);
  });

  // What the device held is an account's now, so a repeat would only find nobody again.
  it("is not repeated once a merge has taken what it was deleting", async () => {
    const test = againstServer(merged);
    test.session(null);

    await test.service.run({ ...test.deleter, account: false, userId: null });

    expect(test.service.getSnapshot()).toEqual(DEVICE_UNCONFIRMED);
    expect(test.authorizations).toEqual([null]);
  });
});
