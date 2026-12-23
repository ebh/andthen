import { describe, expect, it } from "vitest";

import { afterScroll, BAR_SHOWN, type BarHiding } from "./barHiding";

const VIEWPORT = 800;
const scroll = (positions: number[], contentHeight = 4000): BarHiding =>
  positions.reduce<BarHiding>(
    (bar, y) => afterScroll(bar, { y, viewportHeight: VIEWPORT, contentHeight }),
    BAR_SHOWN,
  );

describe("afterScroll", () => {
  it("hides after more than 24 down, however small the steps", () => {
    expect(scroll([10, 30, 34]).hidden).toBe(false);
    expect(scroll([10, 30, 35]).hidden).toBe(true);
  });

  it("shows again after more than 24 up from the lowest point", () => {
    expect(scroll([100, 500, 700, 676]).hidden).toBe(true);
    expect(scroll([100, 500, 700, 675]).hidden).toBe(false);
  });

  it("measures the way down from the highest point", () => {
    expect(scroll([500, 400, 420]).hidden).toBe(false);
    expect(scroll([500, 400, 425]).hidden).toBe(true);
  });

  it("shows near both ends of the page, and while the end bounces", () => {
    expect(scroll([500, 600, 10]).hidden).toBe(false);
    expect(scroll([500, 3000, 3180]).hidden).toBe(false);
    expect(scroll([500, 3000, 3260, 3230]).hidden).toBe(false);
  });

  it("stays on a page that hardly scrolls", () => {
    expect(scroll([30, 60, 90], 900).hidden).toBe(false);
  });
});
