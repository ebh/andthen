import { describe, expect, it } from "vitest";

import { onReservationRelease, onWriting } from "../../shared/reservedTurn";
import {
  afterContribution,
  newStoryState,
  onJoin,
  onLeave,
  onRejoin,
  resolveTurn,
  skip,
  type TurnResult,
  type TurnState,
} from "../../shared/turnOrder";
import { MAX_PARTICIPANTS, RESERVED_TURN_MS, TURN_WINDOW_MS } from "../../shared/validation";
import {
  storyEventNotifications,
  turnPassedToSomeoneOtherThanRequester,
  type Happened,
  type StoryEvent,
  type Writer,
} from "./storyEventNotifications";

const T0 = 1_700_000_000_000;
const ANA = 0;
const BEN = 1;
const CY = 2;
const DAN = 3;

// Ana wrote the opening, Ben holds the turn from T0 and Cy is next.
function benHolds(): TurnState {
  return onJoin(onJoin(newStoryState(), BEN, T0), CY, T0);
}

// Ana wrote last and is alone: Ben joined, then left.
function waitingWithAna(): TurnState {
  return onLeave(onJoin(newStoryState(), BEN, T0), BEN, T0);
}

function unwrap(result: TurnResult): TurnState {
  if (!result.ok) {
    throw new Error(`Expected the write to succeed, got ${result.reason}`);
  }

  return result.state;
}

describe("turnPassedToSomeoneOtherThanRequester", () => {
  it("returns the position of the writer a contribution passes the turn to", () => {
    const stored = benHolds();
    const saved = unwrap(
      afterContribution(stored, T0, { contributorPosition: BEN, turnVersion: stored.turnVersion }),
    );

    expect(turnPassedToSomeoneOtherThanRequester(stored, saved, BEN, T0)).toBe(CY);
  });

  it("returns null when the same person keeps the turn through a join", () => {
    const stored = benHolds();
    const saved = onJoin(stored, DAN, T0);

    expect(turnPassedToSomeoneOtherThanRequester(stored, saved, DAN, T0)).toBeNull();
  });

  it("returns null when the story goes to waiting, so no one is pushed for a turn that is not there", () => {
    const stored = onJoin(newStoryState(), BEN, T0);
    const saved = onLeave(stored, BEN, T0);

    expect(saved.currentPosition).toBeNull();
    expect(turnPassedToSomeoneOtherThanRequester(stored, saved, ANA, T0)).toBeNull();
  });

  // Without the exclusion the requester would be pushed for a turn they just took themselves.
  it.each([
    {
      name: "a joiner who starts a waiting story",
      stored: waitingWithAna(),
      saved: onJoin(waitingWithAna(), CY, T0),
      requester: CY,
    },
    {
      name: "a rejoiner who takes a waiting story",
      stored: waitingWithAna(),
      saved: onRejoin(waitingWithAna(), { previousPosition: BEN, position: CY }, T0),
      requester: CY,
    },
    {
      name: "a skipper who takes the turn",
      stored: benHolds(),
      saved: unwrap(
        skip(benHolds(), T0, { skipperPosition: CY, turnVersion: benHolds().turnVersion }),
      ),
      requester: CY,
    },
  ])("returns null for $name, and their position for any other requester", (scenario) => {
    const { stored, saved, requester } = scenario;

    expect(turnPassedToSomeoneOtherThanRequester(stored, saved, requester, T0)).toBeNull();
    expect(turnPassedToSomeoneOtherThanRequester(stored, saved, ANA, T0)).toBe(requester);
  });

  it("returns the holder whose time ran out, when a skip gives the turn straight back", () => {
    const stored = benHolds();
    const now = T0 + TURN_WINDOW_MS + 1000;
    const saved = unwrap(
      skip(stored, now, { skipperPosition: ANA, turnVersion: stored.turnVersion + 1 }),
    );

    expect(saved.currentPosition).toBe(BEN);
    expect(turnPassedToSomeoneOtherThanRequester(stored, saved, ANA, now)).toBe(BEN);
  });

  // The join saves the turn that time started, so the alarm has nothing left to tell Cy.
  it("returns the writer whose turn time started, when an unrelated write saves it first", () => {
    const stored = benHolds();
    const saved = onJoin(stored, DAN, T0 + TURN_WINDOW_MS + 1000);

    expect(turnPassedToSomeoneOtherThanRequester(stored, saved, DAN, T0)).toBe(CY);
  });
});

const NAMES = ["Ana", "Ben", "Cy", "Dan", "Eve", "Fay"];

const writersOf = (state: TurnState): Writer[] =>
  state.participantPositions.map((position) => ({
    position,
    userId: `u${String(position)}`,
    name: NAMES[position] ?? `Writer ${String(position)}`,
  }));

function eventOf(
  stored: TurnState,
  saved: TurnState,
  actor: number | null,
  happened: Happened,
  now = T0,
): StoryEvent {
  return {
    storyId: "abc12",
    origin: "https://app.andthen.page",
    now,
    stored,
    saved,
    writers: writersOf(saved),
    actorUserId: actor === null ? null : `u${String(actor)}`,
    happened,
  };
}

// Each writer told, as "user kind", with a star when every device of theirs is told.
const told = (event: StoryEvent) =>
  storyEventNotifications(event).map(
    ({ userId, allStoryEventsOnly, notice }) =>
      `${userId} ${notice.kind}${allStoryEventsOnly ? "" : "*"}`,
  );

const PASSAGE: Happened = { kind: "passage", text: "And then." };
const JOINED: Happened = { kind: "joined" };
const MOVED: Happened = { kind: "turnMoved" };

const written = (state: TurnState, by: number, now = T0) =>
  unwrap(
    afterContribution(state, now, { contributorPosition: by, turnVersion: state.turnVersion }),
  );

// Ben has added a passage after Ana's opening, so Cy holds.
const afterBenWrote = () => written(benHolds(), BEN);

// Ana wrote last and is alone, and somebody has started writing without joining.
function reserved(): TurnState {
  const result = onWriting(newStoryState(), T0, {
    isWriting: true,
    isReserver: false,
    positions: [],
    nextPosition: BEN,
  });
  if (!result.ok) {
    throw new Error(result.reason);
  }

  return result.state;
}

describe("storyEventNotifications", () => {
  it("tells the next holder of a passage on every device, and the others who asked", () => {
    const event = eventOf(benHolds(), afterBenWrote(), BEN, PASSAGE);

    expect(told(event)).toEqual(["u2 passageForHolder*", "u0 passage"]);
    expect(storyEventNotifications(event)).toMatchObject([
      { userId: "u2", turnsAway: 0, notice: { text: "And then.", authorId: "u1" } },
      {
        userId: "u0",
        turnsAway: 1,
        notice: { authorName: "Ben", holderName: "Cy", between: [], isPlaceCertain: false },
      },
    ]);
  });

  it("gives each writer behind the holder the writers before them, the author included", () => {
    const five = [BEN, CY, DAN, 4].reduce(
      (state, joiner) => onJoin(state, joiner, T0),
      newStoryState(),
    );

    const notifications = storyEventNotifications(eventOf(five, written(five, BEN), BEN, PASSAGE));

    expect(notifications.map(({ userId, turnsAway }) => [userId, turnsAway])).toEqual([
      ["u2", 0],
      ["u3", 1],
      ["u4", 2],
      ["u0", 3],
    ]);
    expect(notifications[3]?.notice).toMatchObject({ between: ["Dan", "Eve"] });
    // Only whoever writes just before a joiner's place can be overtaken.
    expect(notifications.slice(1).map(({ notice }) => notice)).toMatchObject([
      { isPlaceCertain: true },
      { isPlaceCertain: true },
      { isPlaceCertain: false },
    ]);
  });

  it("is certain of the first writer's place once the story is full", () => {
    const full = Array.from({ length: MAX_PARTICIPANTS - 1 }, (_, index) => index + 1).reduce(
      (state, joiner) => onJoin(state, joiner, T0),
      newStoryState(),
    );

    const notifications = storyEventNotifications(eventOf(full, written(full, BEN), BEN, PASSAGE));

    expect(notifications.find(({ userId }) => userId === "u0")?.notice).toMatchObject({
      isPlaceCertain: true,
    });
  });

  // Somebody who had reserved the turn finishes after the next writer's turn has started.
  it("tells the holder of a passage even when the turn stayed theirs", () => {
    const stored = onJoin(newStoryState(), BEN, T0);
    const saved = { ...stored, turnVersion: stored.turnVersion + 1, lastContributorPosition: CY };
    const joined = { ...saved, participantPositions: [ANA, BEN, CY] };

    expect(told(eventOf(stored, joined, CY, PASSAGE))).toEqual([
      "u1 passageForHolder*",
      "u0 passage",
    ]);
  });

  it("tells everyone but the holder and the joiner that somebody joined", () => {
    const stored = benHolds();
    const event = eventOf(stored, onJoin(stored, DAN, T0), DAN, JOINED);

    expect(told(event)).toEqual(["u2 joined", "u0 joined"]);
    expect(storyEventNotifications(event)[0]?.notice).toEqual({ kind: "joined", name: "Dan" });
  });

  it("tells a joiner who takes a waiting story nothing, and the others of them", () => {
    const stored = waitingWithAna();

    expect(told(eventOf(stored, onJoin(stored, CY, T0), CY, JOINED))).toEqual(["u0 joined"]);
  });

  // The join saves the turn that time started. Cy is told it is theirs, and only that.
  it("tells a writer whose turn a join finds has come of the turn, not of the joiner", () => {
    const stored = benHolds();
    const now = T0 + TURN_WINDOW_MS + 1000;

    expect(told(eventOf(stored, onJoin(stored, DAN, now), DAN, JOINED, now))).toEqual([
      "u2 turnPassed*",
      "u0 joined",
      "u1 joined",
    ]);
  });

  it("tells the new holder alone when a skip or a leave passes the turn", () => {
    const stored = benHolds();
    const skipped = unwrap(
      skip(stored, T0, { skipperPosition: ANA, turnVersion: stored.turnVersion }),
    );

    expect(told(eventOf(stored, skipped, ANA, MOVED))).toEqual(["u2 turnPassed*"]);
    expect(told(eventOf(stored, onLeave(stored, BEN, T0), BEN, MOVED))).toEqual(["u2 turnPassed*"]);
  });

  describe("when somebody has reserved the turn", () => {
    // Ben joins without a passage and waits behind the reserver for the clock to run out.
    const waiting = () => onJoin(reserved(), CY, T0);
    const due = T0 + RESERVED_TURN_MS;

    it("tells the next writer they can start once the time is up", () => {
      const stored = waiting();
      const saved = resolveTurn(stored, due).state;

      expect(told(eventOf(stored, saved, null, MOVED, due))).toEqual(["u2 canStart*"]);
    });

    // A write can save the passed time before the alarm does, and then the alarm finds nothing.
    // A third writer joins, so that a skip has somewhere to go and passes to them.
    const withDan = () => onJoin(waiting(), DAN, T0);
    const skipped = () =>
      unwrap(
        skip(withDan(), due, {
          skipperPosition: ANA,
          turnVersion: resolveTurn(withDan(), due).state.turnVersion,
        }),
      );

    it.each([
      ["joins", waiting, () => onJoin(waiting(), DAN, due), DAN, JOINED, "u2"],
      ["leaves", withDan, () => onLeave(withDan(), DAN, due), DAN, MOVED, "u2"],
      ["skips", withDan, skipped, ANA, MOVED, "u3"],
    ])("still does when somebody %s first", (_name, stored, saved, actor, happened, next) => {
      expect(told(eventOf(stored(), saved(), actor, happened, due))).toContain(`${next} canStart*`);
    });

    it("tells them it is their turn when the reservation is given up instead", () => {
      const stored = waiting();

      expect(told(eventOf(stored, onReservationRelease(stored, T0), null, MOVED))).toEqual([
        "u2 turnPassed*",
      ]);
    });
  });
});
