import { describe, expect, it } from "vitest";

import { notifiedStoryPath } from "./notifiedStory";

describe("notifiedStoryPath", () => {
  it("opens the story the notification carries", () => {
    expect(notifiedStoryPath({ storyId: "abc12" })).toBe("/abc12");
  });

  it.each([
    ["no data", undefined],
    ["data with no story", {}],
    ["a story ID that is not a number", { storyId: 5 }],
    ["a story ID that is not in its canonical form", { storyId: "ABC12" }],
    ["a story ID that is a path", { storyId: "../sign-in" }],
    ["a story ID that is a link", { storyId: "https://example.test/abc12" }],
  ])("opens nothing for %s", (_name, data) => {
    expect(notifiedStoryPath(data)).toBeUndefined();
  });
});
