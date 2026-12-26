import { describe, expect, it } from "vitest";

import type { StorySummary } from "../../shared/api";
import { ME, OTHER, storyView, userIdOf } from "../testing/testFixtures";
import { withoutStory, withStoryShown } from "./storyInList";

const listed = (id: string, isMyTurn: boolean): StorySummary => ({
  id,
  opening: "Rain fell.",
  openingAuthorId: "u1",
  openingIsMine: false,
  holderName: isMyTurn ? "Me" : "Kim",
  isMyTurn,
  endsAt: 1,
  writerCount: 2,
});
const stories = [listed("mine1", true), listed("mine2", true), listed("wait1", false)];
const theirTurn = storyView({ participants: [ME, OTHER], holderId: OTHER, lastWriterId: ME });
const myTurn = storyView({ participants: [ME, OTHER], holderId: ME, lastWriterId: OTHER });

const ids = (list: readonly StorySummary[]): string[] => list.map(({ id }) => id);

describe("withStoryShown", () => {
  it("moves a story whose turn has passed to the top of those waiting on someone else", () => {
    const list = withStoryShown(stories, "mine1", theirTurn);

    expect(ids(list)).toEqual(["mine2", "mine1", "wait1"]);
    expect(list[1]).toEqual({
      id: "mine1",
      opening: "Once upon a time.",
      openingAuthorId: userIdOf(ME),
      openingIsMine: true,
      holderName: "Sam",
      isMyTurn: false,
      endsAt: theirTurn.turn.endsAt,
      writerCount: 2,
    });
  });

  it("says that the opening was removed", () => {
    const passages = theirTurn.passages.map((passage) => ({
      ...passage,
      text: "",
      removed: true,
    }));

    const list = withStoryShown(stories, "mine1", { ...theirTurn, passages });

    expect(list[1]).toMatchObject({ opening: "", openingRemoved: true });
  });

  it("moves a story to the top once it is the reader's turn", () => {
    const list = withStoryShown(stories, "wait1", myTurn);

    expect(ids(list)).toEqual(["wait1", "mine1", "mine2"]);
    expect(list[0]).toMatchObject({ isMyTurn: true, openingIsMine: false, holderName: "Me" });
  });

  it("leaves a story in its place while it is still the same person's turn", () => {
    const list = withStoryShown(stories, "mine2", myTurn);

    expect(ids(list)).toEqual(["mine1", "mine2", "wait1"]);
    expect(list[1]?.opening).toBe("Once upon a time.");
  });

  it("adds a story that has only just started", () => {
    const waiting = storyView({ participants: [ME], holderId: null, lastWriterId: ME });
    const list = withStoryShown(stories, "new01", waiting);

    expect(ids(list)).toEqual(["mine1", "mine2", "new01", "wait1"]);
    expect(list[2]).toMatchObject({ holderName: null, endsAt: null, writerCount: 1 });
  });

  it("changes nothing for a story with no passages", () => {
    expect(withStoryShown(stories, "mine1", { ...myTurn, passages: [] })).toEqual(stories);
  });
});

it("takes a story out of the list", () => {
  expect(ids(withoutStory(stories, "mine2"))).toEqual(["mine1", "wait1"]);
});
