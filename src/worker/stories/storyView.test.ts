import { describe, expect, it } from "vitest";

import { NO_RESERVATION } from "../testing/reservations";
import { TURN_WINDOW_MS } from "../../shared/validation";
import type { ParticipantRow } from "../db/rows";
import type { LoadedStory } from "../db/typeSchemas";
import { buildStoryView, openingAndWriters } from "./storyView";

const ana: ParticipantRow = {
  id: "p0",
  displayName: "Ana",
  position: 0,
  userId: "u0",
  leftAt: null,
  lastReadPassageId: null,
  displayNameKey: null,
};

const ben: ParticipantRow = {
  id: "p1",
  displayName: "Ben",
  position: 1,
  userId: "u1",
  leftAt: null,
  lastReadPassageId: null,
  displayNameKey: null,
};

const waiting: LoadedStory = {
  story: {
    id: "abc12",
    createdAt: 0,
    turnVersion: 0,
    lastContributorPosition: 0,
    ...NO_RESERVATION,
    currentPosition: null,
    turnStartedAt: null,
  },
  participants: [ana],
  activeParticipants: [ana],
  nextPosition: 1,
  state: {
    turnVersion: 0,
    lastContributorPosition: 0,
    participantPositions: [0],
    reservation: null,
    currentPosition: null,
    turnStartedAt: null,
  },
};

describe("buildStoryView", () => {
  it("shows a waiting story with no holder and no end time", () => {
    expect(buildStoryView(waiting, [], ana, 5).turn).toEqual({
      holderId: null,
      endsAt: null,
      version: 0,
    });
  });

  // After a merge, the only writer waiting can turn out to be the one who wrote last.
  it("gives a reserved turn no end when nobody is next", () => {
    const reserved: LoadedStory = {
      ...waiting,
      story: { ...waiting.story, reservedUserId: "u9" },
      state: { ...waiting.state, reservation: { position: 1, until: 1000, emptiedAt: null } },
    };

    expect(buildStoryView(reserved, [], ana, 5).turn).toMatchObject({
      reservedTurn: { nextHolderId: null, endsAt: null },
    });
  });

  it("names the holder and the end of the turn", () => {
    const running: LoadedStory = {
      ...waiting,
      state: { ...waiting.state, turnVersion: 1, currentPosition: 0, turnStartedAt: 100 },
    };

    const view = buildStoryView(running, [], ana, 100);

    expect(view).toEqual({
      passages: [],
      participants: [{ id: "p0", userId: "u0", displayName: "Ana" }],
      turn: {
        holderId: "p0",
        holderIsWriting: false,
        endsAt: 100 + TURN_WINDOW_MS,
        version: 1,
      },
      me: "p0",
      lastReadPassageId: null,
    });
  });

  // Each participant's place is private: only the caller's own goes out.
  it("shows the caller their own last read passage and nobody else's", () => {
    const read = { ...ana, lastReadPassageId: "c1" };
    const both = [read, { ...ben, lastReadPassageId: "c2" }];
    const loaded = { ...waiting, participants: both, activeParticipants: both };

    const view = buildStoryView(loaded, [], read, 5);

    expect(view.lastReadPassageId).toBe("c1");
    expect(JSON.stringify(view)).not.toContain("c2");
  });

  it("leaves out participants who have left, and does not let them hold the turn", () => {
    const benLeft = { ...ben, leftAt: 50 };
    const afterLeave: LoadedStory = {
      ...waiting,
      participants: [ana, benLeft],
      activeParticipants: [ana],
      state: { ...waiting.state, currentPosition: 0, turnStartedAt: 100 },
    };

    const view = buildStoryView(afterLeave, [], ana, 100);

    expect(view.participants).toEqual([{ id: "p0", userId: "u0", displayName: "Ana" }]);
    expect(view.turn.holderId).toBe("p0");
  });

  it("fails fast when the stored holder is not a participant", () => {
    const broken: LoadedStory = {
      ...waiting,
      state: { ...waiting.state, currentPosition: 7, turnStartedAt: 100 },
    };

    expect(() => buildStoryView(broken, [], ana, 100)).toThrow(
      "Story abc12 has no participant at position 7",
    );
  });
});

describe("openingAndWriters", () => {
  const passage = {
    id: "g0",
    authorId: "u0",
    authorName: "Ana",
    text: "Once upon a time.",
    startsParagraph: true,
    createdAt: 0,
    removed: undefined,
    authorDeleted: undefined,
  };

  // Pins what a stranger may see: nothing past the opening, and nobody who has left.
  it("gives the first passage and the writers who have not left", () => {
    const loaded = {
      ...waiting,
      participants: [{ ...ana, leftAt: 5 }, ben],
      activeParticipants: [ben],
    };
    const later = { ...passage, id: "g1", authorId: "u1", text: "The end." };

    expect(openingAndWriters({ loaded, passages: [passage, later] })).toEqual({
      opening: "Once upon a time.",
      openingAuthorId: "u0",
      writerNames: ["Ben"],
    });
  });

  it("throws for a story with no passages, which the database never holds", () => {
    expect(() => openingAndWriters({ loaded: waiting, passages: [] })).toThrow(
      "Story abc12 has no passages",
    );
  });

  it("marks an opening that was removed", () => {
    const loaded = { ...waiting, activeParticipants: [ben] };
    const removed = { ...passage, text: "", removed: true as const };

    expect(openingAndWriters({ loaded, passages: [removed] })).toEqual({
      opening: "",
      openingAuthorId: "u0",
      openingRemoved: true,
      writerNames: ["Ben"],
    });
  });
});
