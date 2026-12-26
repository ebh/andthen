import { describe, expect, it } from "vitest";

import { isModerator } from "./moderator";

const secret = "s".repeat(32);

describe("isModerator", () => {
  it("accepts the secret as a bearer token", () => {
    expect(isModerator({ MODERATION_SECRET: secret }, `Bearer ${secret}`)).toBe(true);
  });

  it.each([undefined, "", secret, `Bearer ${secret}x`, `Bearer ${secret.slice(1)}`, "Bearer "])(
    "refuses the header %j",
    (header) => {
      expect(isModerator({ MODERATION_SECRET: secret }, header)).toBe(false);
    },
  );

  it("refuses everything while there is no secret", () => {
    expect(isModerator({}, "Bearer undefined")).toBe(false);
    expect(isModerator({ MODERATION_SECRET: "" }, "Bearer ")).toBe(false);
  });

  it("refuses a secret shorter than 32 characters, even when it matches", () => {
    const short = "s".repeat(31);

    expect(isModerator({ MODERATION_SECRET: short }, `Bearer ${short}`)).toBe(false);
  });
});
