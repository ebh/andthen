import { describe, expect, it } from "vitest";

import {
  signSessionToken,
  TEST_JWT_KEY,
  type SessionTokenOptions,
} from "../../test/support/sessionToken";
import { selectSessionVerifier } from "./sessionToken";

const ORIGIN = "http://localhost";
const browserRequest = { origin: ORIGIN, fromStoreApp: false };
const storeAppRequest = { origin: ORIGIN, fromStoreApp: true };

describe("the session verifier", () => {
  const verify = selectSessionVerifier({ CLERK_JWT_KEY: TEST_JWT_KEY });

  it("returns the Clerk user id of a valid token", async () => {
    const verdict = await verify(await signSessionToken("user_verified", ORIGIN), browserRequest);

    expect(verdict).toEqual({ type: "valid", clerkUserId: "user_verified" });
  });

  it("rejects with a reason for the server log and never throws", async () => {
    const verdict = await verify(
      await signSessionToken("user_x", "https://evil.example"),
      browserRequest,
    );

    expect(verdict.type).toBe("rejected");
    expect(verdict.type === "rejected" ? verdict.reason.trim() : "").not.toBe("");
  });

  it.each<[string, SessionTokenOptions]>([
    ["has expired", { expiresInSeconds: -120 }],
    ["is signed with another key", { signWithOtherKey: true }],
  ])("rejects a token that %s", async (_name, options) => {
    const verdict = await verify(await signSessionToken("user_x", ORIGIN, options), browserRequest);

    expect(verdict.type).toBe("rejected");
  });

  it("rejects a token without azp unless the request is from a store app", async () => {
    const token = await signSessionToken("user_native", ORIGIN, {
      omitAuthorizedParty: true,
    });

    expect((await verify(token, browserRequest)).type).toBe("rejected");
    expect(await verify(token, storeAppRequest)).toEqual({
      type: "valid",
      clerkUserId: "user_native",
    });
  });

  it("still checks the origin of a token with azp when the request is from a store app", async () => {
    const token = await signSessionToken("user_x", "https://evil.example");

    expect((await verify(token, storeAppRequest)).type).toBe("rejected");
  });

  it("rejects a token that is not a JWT", async () => {
    const verdict = await verify("not-a-jwt", browserRequest);

    expect(verdict.type).toBe("rejected");
  });

  it("rejects every token when the key is not a public key", async () => {
    const badKey = selectSessionVerifier({ CLERK_JWT_KEY: "not-a-public-key" });

    const verdict = await badKey(await signSessionToken("user_x", ORIGIN), browserRequest);

    expect(verdict.type).toBe("rejected");
  });
});
