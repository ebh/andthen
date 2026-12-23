import { describe, expect, it } from "vitest";

import type { StoryView } from "../../shared/api";
import { ME, OTHER, storyView, userIdOf } from "../testing/testFixtures";
import { arrivalsAfter, openingArrivals } from "./storyArrivals";

function story(authors: string, holderId: string, version: number): StoryView {
  return {
    ...storyView({ participants: [ME, OTHER], holderId, lastWriterId: OTHER, version }),
    passages: Array.from(authors, String).map((author, index) => ({
      id: index.toString(),
      authorId: userIdOf(author === "m" ? ME : OTHER),
      authorName: author === "m" ? "Me" : "Sam",
      text: "Text.",
      startsParagraph: true,
      createdAt: 1,
    })),
  };
}

const before = story("oo", OTHER, 1);
const opening = openingArrivals("1");

describe("arrivalsAfter", () => {
  it("signs a passage that came in off screen, and marks it as new", () => {
    expect(
      arrivalsAfter(openingArrivals(null), {
        before,
        after: story("ooo", ME, 2),
        endInView: false,
      }),
    ).toEqual({
      firstNewPassageId: "2",
      fresh: ["2"],
      offScreen: { passageId: "2", text: "Sam added a passage. It’s your turn" },
      justAdded: false,
      announcement: "Sam added a passage. It’s your turn",
    });
  });

  it.each([true, false])(
    "leaves a mark where it is when a passage comes in, with the end in view: %s",
    (endInView) => {
      const after = arrivalsAfter(opening, { before, after: story("ooo", OTHER, 2), endInView });

      expect(after.firstNewPassageId).toBe("1");
      expect(after.offScreen === null).toBe(endInView);
      expect(after.announcement).toBe("Sam added a passage");
    },
  );

  it("marks nothing as new when the passage came in on screen", () => {
    const after = arrivalsAfter(openingArrivals(null), {
      before,
      after: story("ooo", OTHER, 2),
      endInView: true,
    });

    expect(after.firstNewPassageId).toBeNull();
  });

  it("keeps the mark at the first of several that came in unseen", () => {
    const first = arrivalsAfter(openingArrivals(null), {
      before,
      after: story("ooo", OTHER, 2),
      endInView: false,
    });
    const second = arrivalsAfter(first, {
      before: story("ooo", OTHER, 2),
      after: story("oooo", OTHER, 3),
      endInView: false,
    });

    expect(second.firstNewPassageId).toBe("2");
    expect(second.offScreen?.passageId).toBe("3");
  });

  it("clears the mark once I add a passage, and says so", () => {
    const after = arrivalsAfter(opening, {
      before,
      after: story("oom", OTHER, 2),
      endInView: true,
    });

    expect(after).toEqual({
      firstNewPassageId: null,
      fresh: ["2"],
      offScreen: null,
      justAdded: true,
      announcement: "Added.",
    });
    expect(
      arrivalsAfter(after, {
        before: story("oom", OTHER, 2),
        after: story("oom", OTHER, 2),
        endInView: true,
      }),
    ).toBe(after);
    expect(
      arrivalsAfter(after, {
        before: story("oom", OTHER, 2),
        after: story("oom", ME, 3),
        endInView: true,
      }).justAdded,
    ).toBe(false);
  });
});
