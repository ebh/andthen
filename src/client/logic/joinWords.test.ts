import { describe, expect, it } from "vitest";

import { MAX_PARTICIPANTS } from "../../shared/validation";
import { isStoryFull, writersLine } from "./joinWords";

describe("writersLine", () => {
  it.each([
    [["Ada"], "Ada is writing"],
    [["Ada", "Ben"], "Ada and Ben are writing"],
    [["Ada", "Ben", "Cy"], "Ada, Ben and Cy are writing"],
    [["Ada", "Ben", "Cy", "Di"], "Ada, Ben and 2 others are writing"],
    [["Ada", "Ben", "Cy", "Di", "Ed"], "Ada, Ben and 3 others are writing"],
  ])("names %j", (names, start) => {
    expect(writersLine(names)).toBe(`${start} this story. Join to add to it when it’s your turn.`);
  });

  it("invites someone to a story that everyone has left", () => {
    expect(writersLine([])).toBe("Nobody is writing this story right now. Join to carry it on.");
  });

  it("fences off a right-to-left name, so the words after it keep their order", () => {
    expect(writersLine(["נועה"])).toContain("\u2068נועה\u2069 is writing");
  });
});

describe("isStoryFull", () => {
  it.each([
    [MAX_PARTICIPANTS - 1, false],
    [MAX_PARTICIPANTS, true],
  ])("with %d writers: %s", (count, full) => {
    expect(isStoryFull(Array.from({ length: count }, () => "Ada"))).toBe(full);
  });
});
