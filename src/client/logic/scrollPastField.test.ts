import { describe, expect, it } from "vitest";

import { caretLineShows, scrollPastField, type WrittenField } from "./scrollPastField";

const visible = { top: 50, bottom: 300 };
// At this width a line holds 30 characters.
const width = 335;
const type = { fontSize: 20, lineHeight: 36 };

/** Ten lines, each 30 tall, with the caret at the end of line `caretLine`. */
function tenLines(top: number, caretLine: number, line = "x".repeat(29)): WrittenField {
  const text = Array.from({ length: 10 }, () => line).join("\n");

  return { top, bottom: top + 300, width, text, caret: caretLine * (line.length + 1) - 1, ...type };
}

describe("scrollPastField at the end of the text", () => {
  it.each([9, 10])("shows the end of the target with the caret on line %i of ten", (line) => {
    const field = tenLines(60, line);

    expect(scrollPastField(visible, { top: 60, bottom: 420 }, field)).toBe(120);
  });

  it("does not scroll back for a target that already shows", () => {
    const field = tenLines(-50, 10);

    expect(scrollPastField(visible, { top: -50, bottom: 260 }, field)).toBe(0);
  });

  it("keeps the caret's line when the target below it is taller than the room", () => {
    const field = tenLines(60, 10);

    expect(scrollPastField(visible, { top: 60, bottom: 900 }, field)).toBe(280);
  });

  it("treats an empty field as its own end", () => {
    const field = { top: 250, bottom: 330, width, text: "", caret: 0, ...type };

    expect(scrollPastField(visible, { top: 250, bottom: 340 }, field)).toBe(40);
  });
});

describe("scrollPastField further up the text", () => {
  it("does not scroll while the caret's line shows", () => {
    expect(scrollPastField(visible, { top: 60, bottom: 420 }, tenLines(60, 1))).toBe(0);
  });

  it("scrolls only until the caret's line shows", () => {
    // Line 8 ends at 60 + 8 * 30 = 300, and needs a line of room under it.
    expect(scrollPastField(visible, { top: 60, bottom: 420 }, tenLines(60, 8))).toBe(36);
  });

  it("scrolls no further than the end of the target", () => {
    expect(scrollPastField(visible, { top: 60, bottom: 310 }, tenLines(60, 8))).toBe(10);
  });

  // Pins that lines are counted, not characters: ten short lines are 20 characters, so a caret at the
  // start is still nine lines from the end.
  it("does not take a draft of short lines for its own end", () => {
    const field = { ...tenLines(60, 1, "a"), caret: 0 };

    expect(scrollPastField(visible, { top: 60, bottom: 600 }, field)).toBe(0);
  });

  it("never scrolls back to a line above the page", () => {
    expect(scrollPastField(visible, { top: -200, bottom: 420 }, tenLines(-200, 1))).toBe(0);
  });
});

describe("scrollPastField with a larger text size", () => {
  // Pins that lines are judged at the size the reader sees. At three times the size a line holds 10
  // characters, so the draft is 24 lines, not 8, and the caret is on line 13.
  it("finds the caret in the middle of a draft that wraps sooner", () => {
    const large = { fontSize: 60, lineHeight: 108 };
    const text = "x".repeat(240);
    const field = { top: 0, bottom: 2400, width, text, caret: 125, ...large };

    // Line 13 ends at 1300, and needs a line of room under it.
    expect(scrollPastField({ top: 50, bottom: 600 }, { top: 0, bottom: 2600 }, field)).toBe(808);
  });
});

describe("caretLineShows", () => {
  // Line 8 of ten runs from 270 to 300 in a field that starts at 60.
  it.each([
    { title: "all of the line", visible: { top: 50, bottom: 300 }, shows: true },
    { title: "the top of the line", visible: { top: 50, bottom: 271 }, shows: true },
    { title: "nothing from the line down", visible: { top: 50, bottom: 270 }, shows: false },
    { title: "the bottom of the line", visible: { top: 299, bottom: 500 }, shows: true },
    { title: "nothing from the line up", visible: { top: 300, bottom: 500 }, shows: false },
  ])("is $shows when the page shows $title", ({ visible: shown, shows }) => {
    expect(caretLineShows(shown, tenLines(60, 8))).toBe(shows);
  });
});
