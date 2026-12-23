import { describe, expect, it } from "vitest";

import { describePassageTime } from "./passageTime";

const now = new Date(2026, 4, 20, 15, 0).getTime();
const at = (parts: readonly [number, number, number, number, number]): string =>
  describePassageTime(new Date(...parts).getTime(), now);

describe("describePassageTime", () => {
  it.each([
    ["Today, 9:41\u00A0am", [2026, 4, 20, 9, 41]],
    ["Yesterday, 11:59\u00A0pm", [2026, 4, 19, 23, 59]],
    ["Monday, 1:05\u00A0pm", [2026, 4, 18, 13, 5]],
    ["Thursday, 1:05\u00A0pm", [2026, 4, 14, 13, 5]],
    ["13 May", [2026, 4, 13, 13, 5]],
    ["13 May 2025", [2025, 4, 13, 13, 5]],
  ] as const)("says %s", (said, parts) => {
    expect(at(parts)).toBe(said);
  });

  it("says just now for the first minute, and when the server's clock is ahead", () => {
    expect(describePassageTime(now - 59_999, now)).toBe("Just now");
    expect(describePassageTime(now + 5000, now)).toBe("Just now");
    expect(describePassageTime(now - 60_000, now)).toBe("Today, 2:59\u00A0pm");
  });
});
