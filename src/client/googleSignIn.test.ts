import { describe, expect, it, vi } from "vitest";

import { signInWithGoogle, type StartSSOFlow } from "./googleSignIn";

function flow(result: Awaited<ReturnType<StartSSOFlow>>) {
  return vi.fn<StartSSOFlow>().mockResolvedValue(result);
}

describe("signInWithGoogle", () => {
  it("asks Clerk for Google and reports a created session as signed in", async () => {
    const start = flow({ createdSessionId: "sess_1", authSessionResult: { type: "success" } });

    expect(await signInWithGoogle(start)).toEqual({ type: "signed_in" });
    expect(start).toHaveBeenCalledWith({ strategy: "oauth_google" });
  });

  it.each(["cancel", "dismiss"])(
    "treats a browser that ended with %s as cancelled",
    async (type) => {
      const start = flow({ createdSessionId: null, authSessionResult: { type } });

      expect(await signInWithGoogle(start)).toEqual({ type: "cancelled" });
    },
  );

  it("fails when the browser returned but Clerk made no session", async () => {
    const start = flow({ createdSessionId: null, authSessionResult: { type: "success" } });

    expect(await signInWithGoogle(start)).toEqual({
      type: "failed",
      message: "Google didn’t finish signing you in. Try again.",
    });
  });

  it("fails when Clerk has not loaded and never opened the browser", async () => {
    const start = flow({ createdSessionId: null, authSessionResult: null });

    expect(await signInWithGoogle(start)).toEqual({
      type: "failed",
      message: "Sign-in isn’t ready yet. Try again in a moment.",
    });
  });

  it.each([
    ["a Clerk API error's code", { errors: [{ code: "too_many_requests" }] }],
    ["a Clerk runtime error's code", { code: "too_many_requests", message: "Clerk’s own text." }],
  ])("replaces %s with our own sentence when the flow throws", async (_name, thrown) => {
    const start = vi.fn<StartSSOFlow>().mockRejectedValue(thrown);

    expect(await signInWithGoogle(start)).toEqual({
      type: "failed",
      message: "Too many attempts. Wait a moment, then try again.",
    });
  });

  it.each([
    ["an error with no known code", new Error("Network down")],
    ["anything else", "boom"],
  ])("falls back to a general sentence for %s", async (_name, thrown) => {
    const start = vi.fn<StartSSOFlow>().mockRejectedValue(thrown);

    expect(await signInWithGoogle(start)).toEqual({
      type: "failed",
      message: "Couldn’t sign in with Google. Try again.",
    });
  });
});
