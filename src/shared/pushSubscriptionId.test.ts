import { describe, expect, it } from "vitest";

import { pushSubscriptionIdOf, webSha256 } from "./pushSubscriptionId";

const fakeDigest = (data: Uint8Array) => Promise.resolve(Uint8Array.of(1, 171, data.length).buffer);

describe("pushSubscriptionIdOf", () => {
  it("is the SHA-256 of the endpoint in lowercase hex", async () => {
    expect(await pushSubscriptionIdOf("https://fcm.googleapis.com/send/one", webSha256)).toBe(
      "eede65f7cc74374d0ae524cdec60a0b4a463bdf1ef3d7961643d2eec70eef886",
    );
  });

  it("hashes with the digest it is given", async () => {
    expect(await pushSubscriptionIdOf("abcd", fakeDigest)).toBe("01ab04");
  });

  it("differs for endpoints that differ by one character", async () => {
    expect(await pushSubscriptionIdOf("https://fcm.googleapis.com/send/a", webSha256)).not.toBe(
      await pushSubscriptionIdOf("https://fcm.googleapis.com/send/b", webSha256),
    );
  });
});
