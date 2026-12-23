import { describe, expect, it } from "vitest";

import type { PassagePlace } from "./marginPlaces";
import { isFurther, lastPassageReached } from "./lastPassageReached";

const passages = ["p1", "p2", "p3"].map((id) => ({
  id,
  authorId: "u1",
  authorName: "Ana",
  text: "Once.",
  startsParagraph: false,
  createdAt: 0,
}));

describe("lastPassageReached", () => {
  const places = new Map([
    ["p1", endsAt(100)],
    ["p2", endsAt(200)],
    ["p3", endsAt(300)],
  ]);

  it.each([
    { title: "is null before the end of the first passage", bottom: 99, reached: null },
    { title: "counts a passage once its last line shows", bottom: 200, reached: "p2" },
    { title: "is the last one at the end of the story", bottom: 900, reached: "p3" },
  ])("$title", ({ bottom, reached }) => {
    expect(lastPassageReached(passages, places, bottom)).toBe(reached);
  });

  it("does not count a passage that has not been measured", () => {
    expect(lastPassageReached(passages, new Map([["p1", endsAt(100)]]), 900)).toBe("p1");
  });
});

describe("isFurther", () => {
  it.each([
    { passageId: "p2", readTo: "p1", further: true },
    { passageId: "p2", readTo: "p2", further: false },
    { passageId: "p1", readTo: "p3", further: false },
    { passageId: "p1", readTo: null, further: true },
  ])("is $further for $passageId after reading to $readTo", ({ passageId, readTo, further }) => {
    expect(isFurther(passages, passageId, readTo)).toBe(further);
  });
});

function endsAt(bottom: number): PassagePlace {
  return { lineTop: bottom - 32, lineHeight: 32, bottom };
}
