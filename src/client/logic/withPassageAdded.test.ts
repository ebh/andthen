import { describe, expect, it } from "vitest";

import { TURN_WINDOW_MS } from "../../shared/validation";
import { ME, OTHER, THIRD, storyView, userIdOf } from "../testing/testFixtures";
import { withPassageAdded, type AddedPassage } from "./withPassageAdded";

const NOW = 1_000_000;
const added: AddedPassage = {
  storyId: "abc12",
  participantId: ME,
  turnVersion: 3,
  passageId: "c2",
  text: " The gate creaked ",
  startsParagraph: true,
};
const mine = storyView({ participants: [OTHER, ME, THIRD], holderId: ME, lastWriterId: OTHER });

describe("withPassageAdded", () => {
  it("puts the passage at the end and gives the next writer a full turn", () => {
    expect(withPassageAdded(mine, added, NOW)).toEqual({
      ...mine,
      passages: [
        ...mine.passages,
        {
          id: "c2",
          authorId: userIdOf(ME),
          authorName: "Me",
          text: "The gate creaked",
          startsParagraph: true,
          createdAt: NOW,
        },
      ],
      turn: { holderId: THIRD, endsAt: NOW + TURN_WINDOW_MS, version: 4 },
    });
  });

  it("goes back to the first writer after the last", () => {
    const last = storyView({ participants: [OTHER, ME], holderId: ME, lastWriterId: OTHER });

    expect(withPassageAdded(last, added, NOW).turn.holderId).toBe(OTHER);
  });

  it("waits for someone to join when the reader is alone", () => {
    const alone = storyView({ participants: [ME], holderId: ME, lastWriterId: OTHER });

    expect(withPassageAdded(alone, added, NOW).turn).toEqual({
      holderId: null,
      endsAt: null,
      version: 4,
    });
  });

  it.each([
    {
      story: "has moved on to a later turn",
      view: { ...mine, turn: { ...mine.turn, version: 4 } },
    },
    {
      story: "shows someone else's turn",
      view: storyView({ participants: [OTHER, ME], holderId: OTHER, lastWriterId: ME }),
    },
    { story: "is shown to someone else", view: { ...mine, me: OTHER } },
    {
      story: "no longer lists the reader",
      view: { ...mine, participants: mine.participants.slice(0, 1) },
    },
  ])("changes nothing when the story $story", ({ view }) => {
    expect(withPassageAdded(view, added, NOW)).toBe(view);
  });
});
