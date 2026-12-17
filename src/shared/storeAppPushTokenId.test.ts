import { describe, expect, it } from "vitest";

import { webSha256 } from "./pushSubscriptionId";
import { storeAppPushTokenIdOf } from "./storeAppPushTokenId";

describe("storeAppPushTokenIdOf", () => {
  it("is the SHA-256 of the token in lowercase hex", async () => {
    expect(await storeAppPushTokenIdOf("ExponentPushToken[abc]", webSha256)).toBe(
      "cd8bb09898bec01cffcbb2a3164e5294e9fec63d7de8ed644373335226bcaaf7",
    );
  });

  it("differs for tokens that differ by one character", async () => {
    expect(await storeAppPushTokenIdOf("ExponentPushToken[a]", webSha256)).not.toBe(
      await storeAppPushTokenIdOf("ExponentPushToken[b]", webSha256),
    );
  });
});
