import { expect, it } from "vitest";

import { errorReportsContent } from "./errorReportsText";

const REACH = "It covers this browser.";

it("says what the switch covers once the choice is kept", () => {
  const { notes, problem } = errorReportsContent({ isOn: false, isKept: true }, REACH);
  expect(notes).toEqual([expect.stringMatching(/^An error report says/), REACH]);
  expect(problem).toBeNull();
});

// Pins that nobody is left to think a choice lasts when the browser kept nothing.
it.each([
  { isOn: false, comesBack: "on" },
  { isOn: true, comesBack: "off" },
])(
  "says that reports turn $comesBack again when the choice was not kept",
  ({ isOn, comesBack }) => {
    const { notes, problem } = errorReportsContent({ isOn, isKept: false }, REACH);
    expect(problem).toBe(
      `Couldn’t save your choice. Error reports turn ${comesBack} again next time you visit.`,
    );
    expect(notes).not.toContain(REACH);
  },
);
