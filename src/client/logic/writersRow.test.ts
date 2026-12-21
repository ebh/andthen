import { describe, expect, it } from "vitest";

import { TURN_WINDOW_MS } from "../../shared/validation";
import { ME, OTHER, THIRD, storyView } from "../testing/testFixtures";
import { initialsOf, timeLeftPercent, WRITERS_SHOWN, writersRowContent } from "./writersRow";

describe("initialsOf", () => {
  it("takes the first letter of the first and last word, in capitals", () => {
    expect(initialsOf("ana maria de souza")).toBe("AS");
    expect(initialsOf("Ben")).toBe("B");
    expect(initialsOf("  Cy   Lee ")).toBe("CL");
  });

  it("keeps a letter outside the basic plane whole, and answers ? for a blank name", () => {
    expect(initialsOf("😀 Smile")).toBe("😀S");
    expect(initialsOf("   ")).toBe("?");
  });
});

describe("writersRowContent", () => {
  it("starts with the turn holder and goes round in turn order", () => {
    const view = storyView({ participants: [ME, OTHER, THIRD], holderId: OTHER, lastWriterId: ME });

    const { writers, hiddenCount } = writersRowContent(view);

    expect(writers.map(({ id }) => id)).toEqual([OTHER, THIRD, ME]);
    expect(writers.map(({ hasTurn }) => hasTurn)).toEqual([true, false, false]);
    expect(hiddenCount).toBe(0);
  });

  it("keeps the stored order while nobody holds the turn", () => {
    const view = storyView({ participants: [ME, OTHER], holderId: null, lastWriterId: ME });

    expect(writersRowContent(view).writers.map(({ hasTurn }) => hasTurn)).toEqual([false, false]);
    expect(writersRowContent(view).writers[0]?.id).toBe(ME);
  });

  it("folds writers beyond the limit into a count", () => {
    const names = Array.from(
      { length: WRITERS_SHOWN + 2 },
      (_, index) => `Writer ${String(index)}`,
    );
    const view = storyView({ participants: [ME, OTHER, THIRD], holderId: ME, lastWriterId: OTHER });
    const crowded = {
      ...view,
      participants: names.map((displayName, index) => ({
        id: `p${String(index)}`,
        userId: `u${String(index)}`,
        displayName,
      })),
      turn: { holderId: "p0", endsAt: 1, version: 1 },
    };

    const { writers, hiddenCount } = writersRowContent(crowded);

    expect(writers).toHaveLength(WRITERS_SHOWN);
    expect(hiddenCount).toBe(2);
  });
});

describe("timeLeftPercent", () => {
  it("is the share of the turn window left, kept between 0 and 100", () => {
    expect(timeLeftPercent(TURN_WINDOW_MS, 0)).toBe(100);
    expect(timeLeftPercent(TURN_WINDOW_MS / 4, 0)).toBe(25);
    expect(timeLeftPercent(10, 20)).toBe(0);
    expect(timeLeftPercent(TURN_WINDOW_MS * 2, 0)).toBe(100);
  });
});
