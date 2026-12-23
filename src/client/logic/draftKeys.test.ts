import { describe, expect, it } from "vitest";

import { draftKeyAction } from "./draftKeys";

const facts = { caretAtStart: true, startsParagraph: false, suggestionUnchanged: false };

describe("draftKeyAction", () => {
  it.each([
    [{ key: "Enter", metaKey: true }, facts, "add"],
    [{ key: "Enter", ctrlKey: true }, { ...facts, caretAtStart: false }, "add"],
    [{ key: "Enter" }, facts, "start-paragraph"],
    [{ key: "Enter" }, { ...facts, startsParagraph: true }, null],
    [{ key: "Enter" }, { ...facts, caretAtStart: false }, null],
    [{ key: "Backspace" }, { ...facts, startsParagraph: true }, "join-paragraph"],
    [{ key: "Backspace" }, { ...facts, startsParagraph: true, caretAtStart: false }, null],
    [{ key: "Backspace", metaKey: true }, { ...facts, startsParagraph: true }, null],
    [{ key: "Backspace" }, facts, null],
    [{ key: "z", metaKey: true }, { ...facts, suggestionUnchanged: true }, "restore"],
    [{ key: "z", ctrlKey: true }, { ...facts, suggestionUnchanged: true }, "restore"],
    [{ key: "z", metaKey: true, shiftKey: true }, { ...facts, suggestionUnchanged: true }, null],
    [{ key: "z", metaKey: true }, facts, null],
    [{ key: "z" }, { ...facts, suggestionUnchanged: true }, null],
    [null, facts, null],
  ])("%j with %j is %s", (event, given, action) => {
    expect(draftKeyAction(event, given)).toBe(action);
  });
});
