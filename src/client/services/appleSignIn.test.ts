import { describe, expect, it, vi } from "vitest";

import { signInWithApple, type StartAppleFlow } from "./appleSignIn";

type FlowResult = Awaited<ReturnType<StartAppleFlow>>;
type Ids = readonly (string | undefined)[];

const setActive = () => vi.fn<NonNullable<FlowResult["setActive"]>>().mockResolvedValue(undefined);

/** A flow that ends with `result`, having left the client's attempts at `after`. */
function environment(result: FlowResult, before: Ids = [], after: Ids = before) {
  let ids = before;

  return {
    startAppleFlow: vi.fn<StartAppleFlow>(() => {
      ids = after;

      return Promise.resolve(result);
    }),
    attemptIds: () => ids,
  };
}

const noSession = () => ({ createdSessionId: null, setActive: setActive() });

describe("signInWithApple", () => {
  it("activates the session Clerk made and reports it as signed in", async () => {
    const activate = setActive();

    const outcome = await signInWithApple(
      environment({ createdSessionId: "sess_1", setActive: activate }),
    );

    expect(outcome).toEqual({ type: "signed_in" });
    expect(activate).toHaveBeenCalledWith({ session: "sess_1" });
  });

  it("fails when the session can't be activated", async () => {
    const activate = setActive().mockRejectedValue({ errors: [{ code: "too_many_requests" }] });

    const outcome = await signInWithApple(
      environment({ createdSessionId: "sess_1", setActive: activate }),
    );

    expect(outcome).toEqual({
      type: "failed",
      message: "Too many attempts. Wait a moment, then try again.",
    });
  });

  it("fails when Clerk has not loaded", async () => {
    const outcome = await signInWithApple(environment({ createdSessionId: null }));

    expect(outcome).toEqual({
      type: "failed",
      message: "Sign-in isn’t ready yet. Try again in a moment.",
    });
  });

  it.each<[string, Ids]>([
    ["no attempt exists", [undefined, undefined]],
    // Left by the email form, Google or an earlier try with Apple, whatever its status.
    ["earlier attempts are still there", ["sia_1", "sua_1"]],
  ])("treats no session as cancelled when %s and none is new", async (_name, ids) => {
    const outcome = await signInWithApple(environment(noSession(), ids));

    expect(outcome).toEqual({ type: "cancelled" });
  });

  // A stale attempt can expire while the sheet is open; losing one is not making one.
  it("treats an attempt that went away as cancelled", async () => {
    const outcome = await signInWithApple(
      environment(noSession(), ["sia_1", "sua_1"], [undefined, undefined]),
    );

    expect(outcome).toEqual({ type: "cancelled" });
  });

  it.each<[string, Ids, Ids]>([
    ["a first sign-up", [undefined, undefined], [undefined, "sua_1"]],
    ["a sign-up after an unfinished one", [undefined, "sua_1"], [undefined, "sua_2"]],
    ["a sign-in, as for an existing account", ["sia_1", "sua_1"], ["sia_2", "sua_1"]],
  ])("fails when %s ends with no session", async (_name, before, after) => {
    const outcome = await signInWithApple(environment(noSession(), before, after));

    expect(outcome).toEqual({
      type: "failed",
      message: "Apple didn’t finish signing you in. Try again.",
    });
  });

  it.each([
    [
      "a Clerk failure with a known code",
      { errors: [{ code: "too_many_requests" }] },
      "Too many attempts. Wait a moment, then try again.",
    ],
    ["any other error", new Error("Not available"), "Couldn’t sign in with Apple. Try again."],
  ])("fails with our own sentence when the flow throws %s", async (_name, thrown, message) => {
    const outcome = await signInWithApple({
      startAppleFlow: vi.fn<StartAppleFlow>().mockRejectedValue(thrown),
      attemptIds: () => [],
    });

    expect(outcome).toEqual({ type: "failed", message });
  });
});
