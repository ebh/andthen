import { describe, expect, it } from "vitest";

import { newStoryState, onJoin, onLeave } from "../../shared/turnOrder";
import type { ParticipantRow } from "../db/rows";
import type { LoadedStory } from "../db/typeSchemas";
import { NO_RESERVATION } from "../testing/reservations";
import { writersAfter } from "./turnPush";

const T0 = 1_700_000_000_000;

function participant(position: number): ParticipantRow {
  return {
    id: `p${String(position)}`,
    displayName: `Writer ${String(position)}`,
    position,
    userId: `u${String(position)}`,
    leftAt: null,
    lastReadPassageId: null,
    displayNameKey: null,
  };
}

const writer = (position: number) => ({
  position,
  userId: `u${String(position)}`,
  name: `Writer ${String(position)}`,
});

describe("writersAfter", () => {
  const state = onJoin(newStoryState(), 1, T0);
  const rows = [participant(0), participant(1)];
  const loaded: LoadedStory = {
    story: { id: "abc12", createdAt: T0, ...NO_RESERVATION, ...state },
    participants: rows,
    activeParticipants: rows,
    nextPosition: 2,
    state,
  };

  it("adds whoever the write brought in", () => {
    expect(writersAfter(loaded, onJoin(state, 2, T0), writer(2))).toEqual([
      writer(0),
      writer(1),
      writer(2),
    ]);
  });

  it("leaves out whoever the write took out", () => {
    expect(writersAfter(loaded, onLeave(state, 1, T0))).toEqual([writer(0)]);
  });
});
