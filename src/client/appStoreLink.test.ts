import { describe, expect, it } from "vitest";

import { IOS_APP_STORE_URL } from "./appStoreLink";

describe("IOS_APP_STORE_URL", () => {
  // Pins the address format: the `/app/id<number>` path is what makes iOS open the App Store app
  // rather than a web page.
  it("is the app's App Store address", () => {
    expect(IOS_APP_STORE_URL).toBe("https://apps.apple.com/app/id6846195400");
  });
});
