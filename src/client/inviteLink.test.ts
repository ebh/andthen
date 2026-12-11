// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { inviteLinkUrl } from "./inviteLink";

describe("inviteLinkUrl", () => {
  it("is the page's origin followed by the story ID", () => {
    expect(inviteLinkUrl("abc12")).toBe(`${window.location.origin}/abc12`);
  });
});
