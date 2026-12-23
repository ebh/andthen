import { describe, expect, it } from "vitest";

import { storyDock, toolsInPage, type DockFacts } from "./storyDock";

const facts = (change: Partial<DockFacts>): DockFacts => ({
  layout: "phone",
  keyboardUp: false,
  passagePicked: false,
  composing: false,
  fieldFocused: false,
  idle: false,
  fieldBelowScreen: false,
  arrived: false,
  myTurn: false,
  hasDraft: false,
  sendFailed: false,
  ...change,
});

const myTurn = { myTurn: true, composing: true, idle: true };
const writing = { myTurn: true, composing: true, hasDraft: true };

describe("storyDock", () => {
  it.each([
    ["nothing while someone else writes", {}, { type: "empty" }],
    ["the way to the field on my turn", myTurn, { type: "go", label: "Write your passage" }],
    [
      "the writing bar once the field has focus",
      { ...writing, fieldFocused: true },
      { type: "write", author: false },
    ],
    ["the writing bar for a draft in view", writing, { type: "write", author: false }],
    [
      "the way back to a draft off screen",
      { ...writing, fieldBelowScreen: true },
      { type: "go", label: "Back to your passage" },
    ],
    [
      "the way back to a passage that failed to send",
      { ...writing, fieldBelowScreen: true, sendFailed: true },
      { type: "go", label: "Not added yet. Back to your passage" },
    ],
    ["the author of a picked passage", { ...myTurn, passagePicked: true }, { type: "author" }],
    [
      "the author above the bar while writing",
      { ...writing, fieldFocused: true, passagePicked: true },
      { type: "write", author: true },
    ],
    ["the sign for an arrival", { arrived: true }, { type: "arrived" }],
    ["the sign before the main button", { ...myTurn, arrived: true }, { type: "arrived" }],
    [
      "the bar for a draft whose turn has passed",
      { composing: true, hasDraft: true },
      { type: "write", author: false },
    ],
  ] as const)("holds %s on a phone", (_name, change, dock) => {
    expect(storyDock(facts(change))).toEqual(dock);
  });

  it("leaves a wide screen's bottom empty while the tools are in the page", () => {
    expect(storyDock(facts({ ...writing, layout: "desk" }))).toEqual({ type: "empty" });
    expect(storyDock(facts({ ...writing, layout: "pad" }))).toEqual({ type: "empty" });
    expect(storyDock(facts({ layout: "pad", passagePicked: true }))).toEqual({ type: "empty" });
  });

  it("moves an iPad's tools above its keyboard", () => {
    expect(toolsInPage("pad", true)).toBe(false);
    expect(toolsInPage("pad", false)).toBe(true);
    expect(toolsInPage("desk", true)).toBe(true);
    expect(toolsInPage("phone", false)).toBe(false);
    expect(
      storyDock(facts({ ...writing, layout: "pad", keyboardUp: true, fieldFocused: true })),
    ).toEqual({ type: "write", author: false });
  });

  it("offers the main button on a wide screen only while the field is below it", () => {
    expect(storyDock(facts({ ...myTurn, layout: "desk" })).type).toBe("empty");
    expect(storyDock(facts({ ...myTurn, layout: "desk", fieldBelowScreen: true })).type).toBe("go");
  });
});
