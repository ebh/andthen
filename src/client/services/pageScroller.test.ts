import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPageScroller, type PageScroller } from "./pageScroller";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function scroller() {
  const scrollTo = vi.fn<(options: object) => void>();
  const page = createPageScroller();
  page.attach({ scrollTo });
  page.moved({ y: 0, viewportHeight: 800, contentHeight: 3000 });

  return { page, scrollTo };
}

describe("createPageScroller", () => {
  it("scrolls the view, never above the top", () => {
    const { page, scrollTo } = scroller();

    page.scrollTo(-40, true);

    expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
  });

  it("counts a jump as made once it is asked for, no further than the end", () => {
    const { page } = scroller();

    page.scrollTo(1200, false);
    expect(page.position().y).toBe(1200);
    page.scrollTo(5000, false);
    expect(page.position().y).toBe(2200);
    page.scrollTo(100, true);
    expect(page.position().y).toBe(2200);
  });

  it("knows its own scrolling from the person's, until just after it arrives", () => {
    const { page } = scroller();

    expect(page.isScrollingItself()).toBe(false);
    page.scrollTo(5000, true);
    page.moved({ y: 1000 });
    vi.advanceTimersByTime(300);
    expect(page.isScrollingItself()).toBe(true);
    page.moved({ y: 2200 });
    expect(page.isScrollingItself()).toBe(true);
    vi.advanceTimersByTime(60);
    page.moved({ y: 2100 });
    expect(page.isScrollingItself()).toBe(false);
  });

  it("gives up on a scroll the person caught", () => {
    const { page } = scroller();

    page.scrollTo(2000, true);
    page.moved({ y: 900 });
    vi.advanceTimersByTime(1000);

    expect(page.isScrollingItself()).toBe(false);
  });

  it("knows its own jump when a busy browser reports it late", () => {
    const { page } = scroller();

    page.scrollTo(1200, false);
    vi.advanceTimersByTime(400);
    page.moved({ y: 1200 });
    expect(page.isScrollingItself()).toBe(true);

    page.moved({ y: 1100 });
    expect(page.isScrollingItself()).toBe(false);
  });

  it("does nothing without a view", () => {
    const page = createPageScroller();
    page.attach(null);

    expect(() => {
      page.scrollTo(10, false);
    }).not.toThrow();
  });

  // Pins that opening the details from the bar keeps the reader's place on an iPad, where the same
  // press also asks the system to scroll to the start.
  it("puts the page back when something else scrolls it just after it was told to stay", () => {
    const { page, scrollTo } = scroller();
    page.moved({ y: 1200 });
    page.stay();

    expect(page.moved({ y: 1100 }).y).toBe(1200);
    expect(scrollTo).toHaveBeenCalledWith({ y: 1200, animated: false });

    vi.advanceTimersByTime(600);
    expect(page.moved({ y: 1100 }).y).toBe(1100);
  });

  it.each([
    [
      "the person takes hold of the page",
      (page: PageScroller) => {
        page.grabbed();
      },
    ],
    [
      "the page is sent somewhere",
      (page: PageScroller) => {
        page.scrollTo(300, true);
      },
    ],
  ])("no longer stays once %s", (_what, act) => {
    const { page } = scroller();
    page.moved({ y: 1200 });
    page.stay();

    act(page);

    expect(page.moved({ y: 1100 }).y).toBe(1100);
  });

  it("moves for the reader from where it is, within the page, and leaves it in their hands", () => {
    const { page, scrollTo } = scroller();
    page.scrollTo(1000, true);
    page.moved({ y: 400 });

    page.moveBy(120, false);
    page.moveBy(120, false);
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 640, animated: false });
    expect(page.isInHand()).toBe(true);
    expect(page.isScrollingItself()).toBe(false);

    page.moveBy(-5000, false);
    expect(page.position().y).toBe(0);
    page.moveBy(5000, true);
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 2200, animated: true });
    expect(page.position().y).toBe(0);
  });

  // A held Page Down asks again long before the page has finished the last one.
  it("counts each quick press from where the last one is going", () => {
    const { page, scrollTo } = scroller();

    page.moveBy(600, true);
    page.moved({ y: 90 });
    page.moveBy(600, true);
    page.moved({ y: 300 });
    page.moveBy(600, true);

    expect(scrollTo).toHaveBeenLastCalledWith({ y: 1800, animated: true });
    expect(page.headingTo()).toBe(1800);
    expect(page.isInHand()).toBe(true);
    expect(page.isScrollingItself()).toBe(false);
  });

  it("counts a press from where the page was sending itself", () => {
    const { page, scrollTo } = scroller();
    page.scrollTo(1000, true);
    page.moved({ y: 400 });

    page.moveBy(600, true);

    expect(scrollTo).toHaveBeenLastCalledWith({ y: 1600, animated: true });
  });

  it.each([
    [
      "the reader takes the page",
      (page: PageScroller) => {
        page.grabbed();
      },
    ],
    [
      "that has had time to end",
      () => {
        vi.advanceTimersByTime(900);
      },
    ],
  ])("counts a press from where the page is once %s", (_what, act) => {
    const { page, scrollTo } = scroller();
    page.moveBy(600, true);
    page.moved({ y: 90 });

    act(page);
    page.moveBy(600, true);

    expect(scrollTo).toHaveBeenLastCalledWith({ y: 690, animated: true });
  });

  it("gives what it scrolls, until that has gone", () => {
    const { page } = scroller();
    expect(page.element()).not.toBeNull();

    page.attach(null);

    expect(page.element()).toBeNull();
  });
});
