import { expect, it, vi } from "vitest";

import { createReturnScroll } from "./returnScroll";

const VIEWPORT = 600;

function setUp(y: number) {
  const scrollTo = vi.fn<(y: number) => void>();
  const back = createReturnScroll(y);

  return {
    back,
    scrollTo,
    grownTo: (height: number) => {
      back.sized(height - VIEWPORT, scrollTo);
    },
  };
}

it("waits for a page that is short at first, and goes back once", () => {
  const { back, scrollTo, grownTo } = setUp(340);

  grownTo(700);
  expect(scrollTo).toHaveBeenLastCalledWith(340);
  // The browser stops at the end of the short page, which is not where the reader was.
  expect(back.isReaders(100, 100)).toBe(false);

  grownTo(2000);
  expect(scrollTo).toHaveBeenCalledTimes(2);
  grownTo(2400);
  expect(scrollTo).toHaveBeenCalledTimes(2);
  expect(back.isReaders(20, 1800)).toBe(true);
});

it("takes a scroll of more than a rounding error for the reader's", () => {
  const { back, grownTo } = setUp(340);
  grownTo(700);

  expect(back.isReaders(98, 100)).toBe(false);
  expect(back.isReaders(100, 98)).toBe(false);
  expect(back.isReaders(97, 100)).toBe(true);
});

it("needs a page that goes just as far as the place", () => {
  const { back, scrollTo, grownTo } = setUp(340);

  grownTo(VIEWPORT + 340);
  grownTo(2000);

  expect(scrollTo).toHaveBeenCalledOnce();
  expect(back.isReaders(340, 1400)).toBe(true);
});

it("lets a reader who has scrolled the short page stay where they are", () => {
  const { back, scrollTo, grownTo } = setUp(340);
  grownTo(700);

  expect(back.isReaders(40, 100)).toBe(true);
  grownTo(2000);

  expect(scrollTo).toHaveBeenCalledOnce();
});

it("lets the place go once the reader takes over", () => {
  const { back, scrollTo, grownTo } = setUp(340);
  grownTo(700);

  back.stop();
  grownTo(2000);

  expect(scrollTo).toHaveBeenCalledOnce();
  expect(back.isReaders(100, 1400)).toBe(true);
});

it("does not take a scroll for the reader's when the page has just grown", () => {
  const { back, scrollTo, grownTo } = setUp(340);
  grownTo(700);

  expect(back.isReaders(900, 1400)).toBe(false);
  grownTo(2000);

  expect(scrollTo).toHaveBeenCalledTimes(2);
});

it("goes back as the page comes up", () => {
  const { back, scrollTo } = setUp(340);

  back.attach(scrollTo);
  back.attach(scrollTo);

  expect(scrollTo).toHaveBeenCalledExactlyOnceWith(340);
  // The browser can report that scroll before the page has been measured.
  expect(back.isReaders(100, 100)).toBe(false);
});

it("does nothing for a page that opens at its top", () => {
  const { back, scrollTo, grownTo } = setUp(0);

  back.attach(scrollTo);
  grownTo(2000);

  expect(scrollTo).not.toHaveBeenCalled();
  expect(back.isReaders(0, 1400)).toBe(true);
});
