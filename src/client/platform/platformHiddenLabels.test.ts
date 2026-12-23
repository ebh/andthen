import { describe, expect, it } from "vitest";

import { hiddenLabels } from "./platformHiddenLabels";
import { hiddenLabels as storeAppHiddenLabels } from "./platformHiddenLabels.native";

// Pins that nobody is told they blocked someone unless the list says so.
describe("the label of a hidden passage", () => {
  it.each([
    ["blocked", "Hidden passage. You blocked Ben. Show it once", "Hidden: you blocked Ben"],
    [
      "blocksUnknown",
      "Hidden passage, hidden until your blocked users load. Show it once",
      "Hidden passage",
    ],
    [
      "authorUnknown",
      "Hidden passage, hidden because its author isn’t known. Show it once",
      "Hidden passage",
    ],
  ] as const)("gives the reason when it is %s", (reason, inBrowser, inStoreApp) => {
    expect(hiddenLabels.passage("Ben", reason)).toBe(inBrowser);
    expect(storeAppHiddenLabels.passage("Ben", reason)).toBe(inStoreApp);
  });
});

describe("the label of a hidden opening", () => {
  it.each([
    ["blocked", "Opening passage, hidden because you blocked its author"],
    ["blocksUnknown", "Opening passage, hidden until your blocked users load"],
    ["authorUnknown", "Opening passage, hidden because its author isn’t known"],
  ] as const)("gives the reason in a browser when it is %s", (reason, inBrowser) => {
    expect(hiddenLabels.opening(reason)).toBe(inBrowser);
    expect(storeAppHiddenLabels.opening(reason)).toBe("Hidden opening");
  });
});
