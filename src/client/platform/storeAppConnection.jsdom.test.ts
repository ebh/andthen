import { describe, expect, it } from "vitest";

import { replaceDeviceToken } from "./storeAppConnection";

describe("replaceDeviceToken on the web", () => {
  // Pins the cookie's name: the Worker reads `andthen_bt` on http://localhost. A different name
  // would leave the seeded story opening as a stranger.
  it("sets the device token cookie the Worker reads on localhost", async () => {
    await replaceDeviceToken("ab".repeat(32));

    expect(document.cookie).toContain(`andthen_bt=${"ab".repeat(32)}`);
  });

  it("refuses a malformed token and sets no cookie", () => {
    expect(() => replaceDeviceToken("abc")).toThrow("must match pattern");
    expect(document.cookie).not.toContain("abc");
  });
});
