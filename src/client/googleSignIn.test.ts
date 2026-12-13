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
      message: "Google didn't finish signing you in. Try again.",
    });
  });

  it("fails when Clerk has not loaded and never opened the browser", async () => {
    const start = flow({ createdSessionId: null, authSessionResult: null });

    expect(await signInWithGoogle(start)).toEqual({
      type: "failed",
      message: "Sign-in isn't ready yet. Try again in a moment.",
    });
  });

  it.each([
    ["a Clerk error's long message", { message: "short", longMessage: "Long form." }, "Long form."],
    ["an Error's message", new Error("Network down"), "Network down"],
    ["anything else", "boom", "Couldn't sign in with Google. Try again."],
  ])("reports %s when the flow throws", async (_name, thrown, message) => {
    const start = vi.fn<StartSSOFlow>().mockRejectedValue(thrown);

    expect(await signInWithGoogle(start)).toEqual({ type: "failed", message });
  });
});
