import { describe, expect, it } from "vitest";

import type { StoryView } from "../../shared/api";
import { ME, OTHER, THIRD, storyView } from "../testing/testFixtures";
import {
  departedWriters,
  endsSoon,
  initialsOf,
  isolated,
  shortTimeLeft,
  shortenedName,
  timeLeftPercent,
  turnLine,
  turnWriters,
  whoIsNext,
} from "./turnSummary";

const MINUTE = 60_000;
const viewOf = (participants: string[], holderId: string | null, lastWriterId = OTHER): StoryView =>
  storyView({ participants, holderId, lastWriterId });

describe("initialsOf", () => {
  it.each([
    ["Ada", "A"],
    ["mary ann shelley", "MS"],
    ["  👩‍🚀 Li ", "👩‍🚀L"],
    ["", "?"],
  ])("draws %s as %s", (name, initials) => {
    expect(initialsOf(name)).toBe(initials);
  });
});

describe("turnWriters", () => {
  it("starts from the holder and marks who is next", () => {
    expect(
      turnWriters(viewOf([OTHER, THIRD, ME], THIRD)).map(({ id, hasTurn, isMe, isNext }) => ({
        id,
        hasTurn,
        isMe,
        isNext,
      })),
    ).toEqual([
      { id: THIRD, hasTurn: true, isMe: false, isNext: false },
      { id: ME, hasTurn: false, isMe: true, isNext: true },
      { id: OTHER, hasTurn: false, isMe: false, isNext: false },
    ]);
  });

  it("keeps the stored order, with nobody next, while the story waits", () => {
    const writers = turnWriters(viewOf([OTHER, ME], null));

    expect(writers.map(({ id }) => id)).toEqual([OTHER, ME]);
    expect(writers.some(({ isNext, hasTurn }) => isNext || hasTurn)).toBe(false);
  });
});

describe("departedWriters", () => {
  it("lists each author who is not in the turn order once", () => {
    const view = viewOf([ME], ME);
    const [passage] = view.passages;
    if (passage === undefined) {
      throw new Error("The fixture has a passage");
    }

    expect(departedWriters({ ...view, passages: [passage, { ...passage, id: "c2" }] })).toEqual([
      { userId: passage.authorId, displayName: "Sam", initials: "S" },
    ]);
    expect(departedWriters({ ...view, passages: [{ ...passage, authorDeleted: true }] })).toEqual(
      [],
    );
    expect(departedWriters(viewOf([ME, OTHER], ME))).toEqual([]);
  });
});

describe("whoIsNext", () => {
  it("names the next writer, says you, or says nothing while the story waits", () => {
    expect(whoIsNext(viewOf([ME, OTHER], ME))).toBe("then Sam");
    expect(whoIsNext(viewOf([ME, OTHER], OTHER))).toBe("you’re next");
    expect(whoIsNext(viewOf([ME], null))).toBe("");
  });
});

describe("turnLine", () => {
  const FOURTH = "p-fourth";

  it("counts the turns until mine", () => {
    expect(turnLine(viewOf([OTHER, ME], OTHER))).toEqual({
      now: "It’s Sam’s turn.",
      mine: "You’re next.",
    });
    expect(turnLine(viewOf([OTHER, THIRD, ME], OTHER))?.mine).toBe("Then Kim’s, then yours.");
    expect(turnLine(viewOf([OTHER, THIRD, FOURTH, ME], OTHER))?.mine).toBe(
      "Yours is 3 turns away.",
    );
  });

  it("says nothing on my turn or while the story waits", () => {
    expect(turnLine(viewOf([OTHER, ME], ME))).toBeNull();
    expect(turnLine(viewOf([ME], null))).toBeNull();
  });
});

describe("time left", () => {
  it("drops the minutes while there are hours", () => {
    expect(shortTimeLeft(5 * 60 * MINUTE + 59 * MINUTE, 0)).toBe("5h left");
    expect(shortTimeLeft(59 * MINUTE, 0)).toBe("59m left");
    expect(shortTimeLeft(MINUTE, 0)).toBe("1m left");
    expect(shortTimeLeft(MINUTE - 1, 0)).toBe("<1m left");
    expect(shortTimeLeft(0, 0)).toBe("ending now");
  });

  it("ends soon within the hour", () => {
    expect(endsSoon(60 * MINUTE, 0)).toBe(false);
    expect(endsSoon(60 * MINUTE - 1, 0)).toBe(true);
  });

  it("is a share of the whole turn, from 0 to 100", () => {
    expect(timeLeftPercent(6 * 60 * MINUTE, 0)).toBe(25);
    expect(timeLeftPercent(-1, 0)).toBe(0);
    expect(timeLeftPercent(48 * 60 * MINUTE, 0)).toBe(100);
  });
});

describe("shortenedName", () => {
  it.each([
    { name: "Ada", longest: 3, shown: "Ada" },
    { name: "Maximiliana Smith", longest: 13, shown: "Maximiliana…" },
    { name: "👩‍👩‍👧👩‍👩‍👧👩‍👩‍👧", longest: 2.8, shown: "👩‍👩‍👧…" },
  ])("shows $name in $longest characters as $shown", ({ name, longest, shown }) => {
    expect(shortenedName(name, longest)).toBe(shown);
  });
});

describe("isolated", () => {
  it("fences off a right-to-left name only", () => {
    expect(isolated("Ada")).toBe("Ada");
    expect(isolated("نور")).toBe("\u2068نور\u2069");
  });
});
