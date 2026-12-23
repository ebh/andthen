import { describe, expect, it } from "vitest";

import type { StoryView } from "../../shared/api";
import { ME, OTHER, storyView, userIdOf } from "../testing/testFixtures";
import { firstNewPassageId, openingPlace, openingScroll } from "./storyOpening";

/** A story whose passages are by me ("m") or someone else ("o"), with IDs "0", "1" and so on. */
function story(authors: string, lastReadPassageId: string | null): StoryView {
  return {
    ...storyView({ participants: [ME, OTHER], holderId: OTHER, lastWriterId: OTHER }),
    lastReadPassageId,
    passages: Array.from(authors, String).map((author, index) => ({
      id: index.toString(),
      authorId: userIdOf(author === "m" ? ME : OTHER),
      authorName: author,
      text: "Text.",
      startsParagraph: true,
      createdAt: 1,
    })),
  };
}

describe("firstNewPassageId", () => {
  it("is the first passage by someone else after the last read passage", () => {
    expect(firstNewPassageId(story("oomoo", "1"))).toBe("3");
  });

  it("is null when nothing is new, or nobody knows what was read", () => {
    expect(firstNewPassageId(story("oom", "1"))).toBeNull();
    expect(firstNewPassageId(story("ooo", "2"))).toBeNull();
    expect(firstNewPassageId(story("ooo", null))).toBeNull();
    expect(firstNewPassageId(story("ooo", "gone"))).toBeNull();
  });
});

describe("openingPlace", () => {
  it.each([
    ["at the first new passage", story("ooooo", "2"), { type: "new", passageId: "3" }],
    ["at the end when everything is read", story("ooooo", "4"), { type: "end" }],
    [
      "after my last passage when nobody knows",
      story("omoo", null),
      { type: "after-mine", passageId: "2" },
    ],
    ["at the end when mine is the last", story("ooom", null), { type: "end" }],
    ["at the start for someone who has not written", story("oooo", null), { type: "start" }],
    ["at the start of a story that fits on a screen", story("om", null), { type: "start" }],
  ] as const)("opens %s", (_name, view, place) => {
    expect(openingPlace(view)).toEqual(place);
  });
});

describe("openingScroll", () => {
  const page = { barHeight: 100, viewportHeight: 800 };

  it("puts the first new passage about a quarter of the way down", () => {
    expect(openingScroll({ ...page, top: 2000, contentHeight: 5000 })).toBe(1792);
  });

  it("goes to the end when the new passage still shows there", () => {
    expect(openingScroll({ ...page, top: 2000, contentHeight: 2676 })).toBe(1876);
    expect(openingScroll({ ...page, top: 2000, contentHeight: 2677 })).toBe(1792);
  });

  it("never scrolls above the start", () => {
    expect(openingScroll({ ...page, top: 150, contentHeight: 5000 })).toBe(0);
  });
});
