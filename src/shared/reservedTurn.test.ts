import { describe, expect, it } from "vitest";

import {
  onNewcomerContribution,
  onReservationRelease,
  onReserverContribution,
  onWriting,
  type WritingAction,
} from "./reservedTurn";
import {
  afterContribution,
  nextTurnChangeAt,
  onJoin,
  onLeave,
  onRejoin,
  resolveTurn,
  skip,
  turnEndsAt,
  type Reservation,
  type TurnState,
} from "./turnOrder";
import {
  EMPTY_RESERVATION_MS as EMPTY,
  RESERVED_TURN_MS as RESERVED,
  TURN_WINDOW_MS as WINDOW,
} from "./validation";

const T0 = 1_700_000_000_000;
// Ada started the story and wrote last. Ben reserves the turn. Cal and Dee join after him.
const [ADA, BEN, CAL, DEE] = [0, 1, 2, 3];
const UNTIL = T0 + RESERVED;

function waiting(): TurnState {
  return {
    turnVersion: 5,
    lastContributorPosition: ADA,
    participantPositions: [ADA],
    reservation: null,
    currentPosition: null,
    turnStartedAt: null,
  };
}

/** Ben's reservation with nobody waiting behind him, or as `changes` say. */
function reserved(changes: Partial<Reservation> = {}): TurnState {
  return { ...waiting(), reservation: { position: BEN, until: null, emptiedAt: null, ...changes } };
}

/** Cal waits behind Ben, whose time runs out at UNTIL. */
function withClock(changes: Partial<Reservation> = {}): TurnState {
  return { ...reserved({ until: UNTIL, ...changes }), participantPositions: [ADA, CAL] };
}

/** As `withClock`, once the time is up: Cal's turn started at UNTIL and Ben may still finish first. */
function open(changes: Partial<Reservation> = {}, participantPositions = [ADA, CAL]): TurnState {
  return {
    ...reserved({ until: UNTIL, ...changes }),
    participantPositions,
    currentPosition: CAL,
    turnStartedAt: UNTIL,
  };
}

/** An ordinary turn of `position`, at the version after `state`. */
function ordinary(
  state: TurnState,
  currentPosition: number,
  turnStartedAt: number,
  participantPositions = state.participantPositions,
): TurnState {
  return {
    ...state,
    turnVersion: state.turnVersion + 1,
    participantPositions,
    reservation: null,
    currentPosition,
    turnStartedAt,
  };
}

const by = (action: Partial<WritingAction>): WritingAction => ({
  isWriting: true,
  isReserver: false,
  positions: [],
  nextPosition: 9,
  ...action,
});
const BEN_TYPES = by({ isReserver: true });
const BEN_EMPTIES = by({ isReserver: true, isWriting: false });

describe("onWriting, by a newcomer", () => {
  it("reserves the turn of a waiting story, with the next place in the turn order", () => {
    expect(onWriting(waiting(), T0, by({ nextPosition: BEN }))).toEqual({
      ok: true,
      state: { ...reserved(), turnVersion: 6 },
      changed: true,
    });
  });

  it("lets someone who left reserve it, unless they wrote last", () => {
    const left = { ...waiting(), participantPositions: [], lastContributorPosition: ADA };

    expect(onWriting(left, T0, by({ positions: [4] }))).toMatchObject({ ok: true, changed: true });
    expect(onWriting(left, T0, by({ positions: [4, ADA] }))).toEqual({
      ok: false,
      reason: "not_your_turn",
    });
  });

  it.each([
    ["someone has reserved it", reserved()],
    ["a writer waits behind the reservation", withClock()],
    ["the reservation's time is up", open()],
    ["a writer holds it", ordinary(withClock(), CAL, T0)],
  ])("refuses the turn when %s", (_case, state) => {
    expect(onWriting(state, T0, by({}))).toEqual({ ok: false, reason: "not_your_turn" });
  });

  it("refuses a writer of the story, who has to wait for their turn", () => {
    const merged = { ...waiting(), lastContributorPosition: null };

    expect(onWriting(merged, T0, by({ positions: [ADA] }))).toMatchObject({ ok: false });
  });

  it("refuses an emptied box that held no turn", () => {
    expect(onWriting(waiting(), T0, by({ isWriting: false }))).toMatchObject({ ok: false });
  });

  it("reserves a turn that somebody else left empty for long enough", () => {
    const result = onWriting(
      reserved({ emptiedAt: T0 }),
      T0 + EMPTY,
      by({ isReserver: true, nextPosition: CAL }),
    );

    // One version for the reservation that ended, and one for the new one.
    expect(result).toEqual({
      ok: true,
      state: { ...reserved({ position: CAL }), turnVersion: 7 },
      changed: true,
    });
  });
});

describe("onWriting, by the reserver", () => {
  it.each([
    ["nobody waits", reserved(), 6],
    ["Cal waits", withClock(), 6],
    // A new version would refuse the passage that the holder is typing.
    ["the time is up", open(), 5],
  ])("notes when the box is emptied while %s", (_case, state, turnVersion) => {
    const now = T0 + 5;

    expect(onWriting(state, now, BEN_EMPTIES)).toMatchObject({
      ok: true,
      changed: true,
      state: {
        turnVersion,
        currentPosition: state.currentPosition,
        reservation: { position: BEN, until: state.reservation?.until, emptiedAt: now },
      },
    });
  });

  it("keeps the turn when they type again in time", () => {
    const emptied = withClock({ emptiedAt: T0 });

    expect(onWriting(emptied, T0 + EMPTY - 1, BEN_TYPES)).toEqual({
      ok: true,
      state: { ...withClock(), turnVersion: 6 },
      changed: true,
    });
  });

  // Otherwise a page that says so again and again would hold the turn with an empty box.
  it("changes nothing when it says the same again", () => {
    const emptied = withClock({ emptiedAt: T0 });

    expect(onWriting(withClock(), T0 + 9, BEN_TYPES)).toEqual({
      ok: true,
      state: withClock(),
      changed: false,
    });
    expect(onWriting(emptied, T0 + 9, BEN_EMPTIES)).toEqual({
      ok: true,
      state: emptied,
      changed: false,
    });
  });

  it("keeps the version when they type again once somebody holds the turn", () => {
    expect(onWriting(open({ emptiedAt: UNTIL }), UNTIL + 1, BEN_TYPES)).toEqual({
      ok: true,
      state: open(),
      changed: true,
    });
  });

  it("is refused once the empty box has cost them the turn", () => {
    expect(onWriting(withClock({ emptiedAt: T0 }), T0 + EMPTY, BEN_TYPES)).toEqual({
      ok: false,
      reason: "not_your_turn",
    });
  });
});

describe("onWriting, by the turn holder", () => {
  it("ends the reservation with their first letter, and starts their turn again", () => {
    const now = UNTIL + 60_000;

    expect(onWriting(open(), now, by({ positions: [CAL] }))).toEqual({
      ok: true,
      state: ordinary(open(), CAL, now),
      changed: true,
    });
  });

  it("works from the stored state when the reserved time has just run out", () => {
    expect(onWriting(withClock(), UNTIL, by({ positions: [CAL] }))).toEqual({
      ok: true,
      state: { ...ordinary(withClock(), CAL, UNTIL), turnVersion: 7 },
      changed: true,
    });
    expect(onWriting(withClock(), UNTIL - 1, by({ positions: [CAL] }))).toMatchObject({
      ok: false,
    });
  });

  it("leaves the reservation alone when their box is empty", () => {
    expect(onWriting(open(), UNTIL, by({ positions: [CAL], isWriting: false }))).toEqual({
      ok: true,
      state: open(),
      changed: false,
    });
  });

  it.each([true, false])("leaves an ordinary turn as it is: writing %s", (isWriting) => {
    const state = ordinary(withClock(), CAL, T0);

    expect(onWriting(state, T0 + 1, by({ positions: [CAL], isWriting }))).toEqual({
      ok: true,
      state,
      changed: false,
    });
  });
});

describe("joining behind a reservation", () => {
  it("starts the ten minutes with the first writer who could take the turn", () => {
    expect(onJoin(reserved(), CAL, T0)).toEqual({ ...withClock(), turnVersion: 6 });
  });

  it("leaves the clock as it is for the next one", () => {
    expect(onJoin(withClock(), DEE, T0 + 60_000)).toEqual({
      ...withClock(),
      turnVersion: 6,
      participantPositions: [ADA, CAL, DEE],
    });
  });

  it("starts no clock for the last contributor, who can't be next", () => {
    const alone = { ...reserved(), participantPositions: [] };

    expect(onRejoin(alone, { previousPosition: ADA, position: CAL }, T0)).toEqual({
      ...alone,
      turnVersion: 6,
      lastContributorPosition: CAL,
      participantPositions: [CAL],
    });
  });
});

describe("leaving behind a reservation", () => {
  it.each([
    ["before the time is up", withClock()],
    ["after it", open()],
  ])("takes the limit away when the only one waiting leaves %s", (_case, state) => {
    expect(onLeave(state, CAL, UNTIL - 1)).toEqual({ ...reserved(), turnVersion: 6 });
  });

  it("keeps the clock when somebody else still waits", () => {
    const state = { ...withClock(), participantPositions: [ADA, CAL, DEE] };

    expect(onLeave(state, CAL, T0 + 1)).toEqual({
      ...state,
      turnVersion: 6,
      participantPositions: [ADA, DEE],
    });
  });

  it("hands the open turn to the one after, from now", () => {
    const now = UNTIL + 1000;

    expect(onLeave(open({}, [ADA, CAL, DEE]), CAL, now)).toEqual({
      ...open({ until: now }, [ADA, DEE]),
      turnVersion: 6,
      currentPosition: DEE,
      turnStartedAt: now,
    });
  });

  it.each([
    ["a reservation nobody waits for", reserved()],
    ["a running clock", withClock()],
    ["an open turn", open()],
  ])("changes nothing for %s when the starter leaves", (_case, state) => {
    expect(onLeave(state, ADA, T0 + 1)).toEqual({
      ...state,
      turnVersion: 6,
      participantPositions: state.participantPositions.filter((position) => position !== ADA),
    });
  });
});

describe("resolveTurn with a reservation", () => {
  it("never ends one that nobody waits for", () => {
    expect(resolveTurn(reserved(), T0 + 100 * WINDOW).changed).toBe(false);
  });

  it("starts the next writer's turn at exactly the end of the ten minutes", () => {
    expect(resolveTurn(withClock(), UNTIL - 1).changed).toBe(false);
    expect(resolveTurn(withClock(), UNTIL + 999)).toEqual({
      state: { ...open(), turnVersion: 6 },
      changed: true,
    });
  });

  it("ends the reservation with the next writer's turn", () => {
    const state = open({}, [ADA, CAL, DEE]);

    expect(resolveTurn(state, UNTIL + WINDOW).state).toEqual(ordinary(state, DEE, UNTIL + WINDOW));
  });

  // A merge can make the only writer waiting the last contributor, whose turn can't be next.
  it("takes the limit away when nobody can take the turn at its end", () => {
    const merged = { ...withClock(), participantPositions: [ADA] };

    expect(resolveTurn(merged, UNTIL).state).toEqual({ ...reserved(), turnVersion: 6 });
  });

  it("ends an empty reservation after twenty seconds, and the story waits", () => {
    const emptied = reserved({ emptiedAt: T0 });

    expect(resolveTurn(emptied, T0 + EMPTY - 1).changed).toBe(false);
    expect(resolveTurn(emptied, T0 + EMPTY).state).toEqual({ ...waiting(), turnVersion: 6 });
  });

  it("starts the next writer's turn when an empty reservation ends", () => {
    const emptied = withClock({ emptiedAt: T0 });

    expect(resolveTurn(emptied, T0 + EMPTY + 7).state).toEqual(ordinary(emptied, CAL, T0 + EMPTY));
  });

  it("leaves a turn that had already started where it is", () => {
    const emptied = open({ emptiedAt: UNTIL + 5 });

    // The holder's version stays, so that their passage is not refused.
    expect(resolveTurn(emptied, UNTIL + 5 + EMPTY).state).toEqual({
      ...emptied,
      reservation: null,
    });
  });

  it("applies both in the order they fell due", () => {
    const emptied = withClock({ emptiedAt: UNTIL - 5 });

    // One version, for the turn that started. The box then lapses without another.
    expect(resolveTurn(emptied, UNTIL + WINDOW - 1).state).toEqual(ordinary(emptied, CAL, UNTIL));
  });
});

describe("nextTurnChangeAt with a reservation", () => {
  it.each([
    ["nobody waits", reserved(), null],
    ["the box is empty", reserved({ emptiedAt: T0 }), T0 + EMPTY],
    ["Cal waits", withClock(), UNTIL],
    ["Cal waits and the box is empty", withClock({ emptiedAt: T0 }), T0 + EMPTY],
    ["the box was emptied at the last moment", withClock({ emptiedAt: UNTIL - 1 }), UNTIL],
    ["the time is up", open(), UNTIL + WINDOW],
    ["it is up and the box is empty", open({ emptiedAt: UNTIL }), UNTIL + EMPTY],
  ])("when %s", (_case, state, expected) => {
    expect(nextTurnChangeAt(state)).toBe(expected);
  });

  it("isn't when the turn ends, which only a turn holder has", () => {
    expect(turnEndsAt(withClock())).toBeNull();
    expect(turnEndsAt(open())).toBe(UNTIL + WINDOW);
  });
});

describe("the next writer, whose client doesn't know about reservations", () => {
  it("can't write before the time is up", () => {
    expect(
      afterContribution(withClock(), UNTIL - 1, { contributorPosition: CAL, turnVersion: 5 }),
    ).toEqual({ ok: false, reason: "not_your_turn" });
  });

  it("adds a passage after it without a first letter", () => {
    const now = UNTIL + 1000;
    const written = { ...open(), lastContributorPosition: CAL };

    expect(afterContribution(open(), now, { contributorPosition: CAL, turnVersion: 5 })).toEqual({
      ok: true,
      state: ordinary(written, ADA, now),
    });
  });

  it("can't be skipped before the time is up, and the reserver never can", () => {
    expect(skip(withClock(), UNTIL - 1, { skipperPosition: ADA, turnVersion: 5 })).toEqual({
      ok: false,
      reason: "stale_turn",
    });
  });

  it("can be skipped after it, and the reservation stays", () => {
    const state = open({}, [ADA, CAL, DEE]);
    const now = UNTIL + 1000;

    expect(skip(state, now, { skipperPosition: ADA, turnVersion: 5 })).toEqual({
      ok: true,
      state: {
        ...open({ until: now }, [ADA, CAL, DEE]),
        turnVersion: 6,
        currentPosition: DEE,
        turnStartedAt: now,
      },
    });
  });
});

describe("onReserverContribution", () => {
  it.each([
    ["the starter, when nobody waits", reserved(), ADA],
    ["the one waiting", withClock(), CAL],
  ])("passes the turn to %s", (_case, state, next) => {
    expect(onReserverContribution(state, T0 + 5)).toEqual({
      ok: true,
      changed: true,
      state: {
        ...ordinary(state, next, T0 + 5, [...state.participantPositions, BEN]),
        lastContributorPosition: BEN,
      },
    });
  });

  it("makes the story wait when everybody else has left", () => {
    const alone = { ...reserved(), participantPositions: [] };

    expect(onReserverContribution(alone, T0)).toMatchObject({
      state: { currentPosition: null, participantPositions: [BEN], reservation: null },
    });
  });

  // Dee holds the turn because Cal was skipped, so it must not go back to Cal.
  it("gives the one whose turn had started a fresh window, and not the one after Ben", () => {
    const state: TurnState = {
      ...open({}, [ADA, CAL, DEE]),
      currentPosition: DEE,
      turnStartedAt: UNTIL,
    };

    expect(onReserverContribution(state, UNTIL + 5)).toMatchObject({
      state: {
        turnVersion: 6,
        currentPosition: DEE,
        turnStartedAt: UNTIL + 5,
        lastContributorPosition: BEN,
        reservation: null,
      },
    });
  });

  // Ada comes back to a place between Ben and Cal. She wrote last, so Cal is told he is next, and
  // Ben's passage must not put her in front of him.
  it.each([
    ["before the time is up", { currentPosition: null, turnStartedAt: null }],
    ["after it", { currentPosition: 4, turnStartedAt: UNTIL }],
  ])("keeps the turn for the one shown as next when the starter came back %s", (_case, turn) => {
    const state: TurnState = {
      ...reserved({ until: UNTIL }),
      lastContributorPosition: 2,
      participantPositions: [2, 4],
      ...turn,
    };

    expect(onReserverContribution(state, UNTIL - 5)).toMatchObject({
      state: { currentPosition: 4, turnStartedAt: UNTIL - 5, lastContributorPosition: BEN },
    });
  });

  it("is refused once the reservation has ended", () => {
    expect(onReserverContribution(open(), UNTIL + WINDOW)).toEqual({
      ok: false,
      reason: "not_your_turn",
    });
  });
});

// Someone who has not joined adds a passage: the send that also joins them.
describe("onNewcomerContribution", () => {
  const newcomer = { isReserver: false, positions: [], nextPosition: BEN };

  it("takes the reserver's place, not a new one", () => {
    const state = withClock();

    expect(
      onNewcomerContribution(state, T0, { isReserver: true, positions: [], nextPosition: DEE }),
    ).toEqual({ ...onReserverContribution(state, T0), position: BEN });
  });

  // The first letter was typed without signal, so the server never held the turn for them.
  it("joins and writes in a waiting story nobody has reserved, at one new version", () => {
    expect(onNewcomerContribution(waiting(), T0, newcomer)).toEqual({
      ok: true,
      changed: true,
      position: BEN,
      state: {
        turnVersion: 6,
        lastContributorPosition: BEN,
        participantPositions: [ADA, BEN],
        reservation: null,
        currentPosition: ADA,
        turnStartedAt: T0,
      },
    });
  });

  it("treats a reserver whose empty box ran out as anyone else", () => {
    const state = reserved({ emptiedAt: T0 });

    expect(
      onNewcomerContribution(state, T0 + EMPTY, {
        isReserver: true,
        positions: [],
        nextPosition: CAL,
      }),
    ).toMatchObject({ ok: true, position: CAL });
  });

  it.each([
    ["wrote last, even after leaving", waiting(), { ...newcomer, positions: [ADA] }],
    ["finds the turn reserved by somebody else", reserved(), newcomer],
    ["finds that somebody holds the turn", ordinary(waiting(), CAL, T0, [ADA, CAL]), newcomer],
  ])("refuses someone who %s", (_why, state, action) => {
    expect(onNewcomerContribution(state, T0, action)).toEqual({
      ok: false,
      reason: "not_your_turn",
    });
  });
});

describe("onReservationRelease", () => {
  it("makes the story wait when nobody waits behind it", () => {
    expect(onReservationRelease(reserved(), T0)).toEqual({ ...waiting(), turnVersion: 6 });
  });

  it("starts the next writer's turn", () => {
    expect(onReservationRelease(withClock(), T0 + 5)).toEqual(ordinary(withClock(), CAL, T0 + 5));
  });

  it("lets the reserver join at the end of the turn order, as anyone does", () => {
    const now = T0 + 5;
    const joined = onJoin(onReservationRelease(withClock(), now), DEE, now);

    expect(joined).toEqual({
      ...ordinary(withClock(), CAL, now, [ADA, CAL, DEE]),
      turnVersion: 7,
    });
    expect(onJoin(onReservationRelease(reserved(), now), DEE, now)).toMatchObject({
      currentPosition: DEE,
      turnStartedAt: now,
    });
  });

  it("leaves a turn that had started where it is", () => {
    expect(onReservationRelease(open(), UNTIL + 5)).toEqual(ordinary(open(), CAL, UNTIL));
  });

  it("gives a new version even when there is nothing to release", () => {
    expect(onReservationRelease(waiting(), T0)).toEqual({ ...waiting(), turnVersion: 6 });
  });
});
