// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { inviteLinkUrl, shareContent } from "./inviteLink";

describe("inviteLinkUrl", () => {
  it("is the page's origin followed by the story ID", () => {
    expect(inviteLinkUrl("abc12")).toBe(`${window.location.origin}/abc12`);
  });

  it("is the app's own link in a store app, because the https link would open Safari", () => {
    const connection = {
      origin: "https://app.andthen.page",
      deviceToken: () => Promise.resolve(""),
    };

    expect(inviteLinkUrl("abc12", connection)).toBe("andthen://abc12");
  });
});

describe("shareContent", () => {
  it("is a link on iOS and plain text elsewhere, never both", () => {
    expect(shareContent("https://app.andthen.page/abc12", "ios")).toEqual({
      url: "https://app.andthen.page/abc12",
    });
    expect(shareContent("https://app.andthen.page/abc12", "android")).toEqual({
      message: "https://app.andthen.page/abc12",
    });
  });
});
