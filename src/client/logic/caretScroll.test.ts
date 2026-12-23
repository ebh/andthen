import { describe, expect, it } from "vitest";

import { caretScroll } from "./caretScroll";

const page = {
  scrolledTo: 1000,
  viewportHeight: 800,
  covered: { top: 100, bottom: 400 },
  below: 14,
};
const line = (top: number) => ({ top, bottom: top + 32 });

describe("caretScroll", () => {
  it("leaves the page alone while the caret's line shows", () => {
    expect(caretScroll({ ...page, caret: line(1100) })).toBeNull();
    expect(caretScroll({ ...page, caret: line(1354) })).toBeNull();
    expect(caretScroll({ ...page, caret: line(1355) })).toBeNull();
  });

  it("brings a line behind the keyboard just clear of it", () => {
    expect(caretScroll({ ...page, caret: line(1364) })).toBe(1010);
  });

  it("brings back a line above the screen, with one line above it", () => {
    expect(caretScroll({ ...page, caret: line(1099) })).toBe(967);
    expect(caretScroll({ ...page, caret: line(20) })).toBe(0);
  });

  // Pins a phone on its side, where the space above the keyboard may be barely a line tall.
  it("gives up the line above when there is no room for it", () => {
    const roomFor = (height: number) => ({ top: 0, bottom: page.viewportHeight - height });

    expect(caretScroll({ ...page, covered: roomFor(64), caret: line(1300) })).toBe(1268);
    expect(caretScroll({ ...page, covered: roomFor(63), caret: line(1300) })).toBe(1283);
    expect(caretScroll({ ...page, covered: roomFor(30), caret: line(1300) })).toBe(1300);
  });

  it("never pushes the caret's line off the top to fit what is under it", () => {
    expect(caretScroll({ ...page, caret: line(1300), below: 900 })).toBe(1168);
  });
});
