/**
 * The reserved turn: what someone can do who has started writing in a waiting story and has not
 * joined it. `turnOrder.ts` holds the rules for everyone else, and for what time does to a
 * reservation.
 *
 * A caller works out from storage whether the reservation is this person's, because a turn state
 * knows positions and not people. Each function takes the state as loaded and resolves expiry
 * itself, as the ones in `turnOrder.ts` do.
 */
import {
  nextWriter,
  passTurn,
  resolveTurn,
  withoutReservation,
  type Reservation,
  type TurnState,
} from "./turnOrder.ts";

/** Somebody whose text box has just gained its first letter, or lost its last. */
export interface WritingAction {
  isWriting: boolean;
  /** Whether the reservation, if there is one, is theirs. */
  isReserver: boolean;
  /** Every position they have had in the story, those they left included. */
  positions: readonly number[];
  /** The place a new reservation takes, at the end of the turn order. */
  nextPosition: number;
}

export type ReservedTurnResult =
  /** `changed` is false when there is nothing to save. */
  { ok: true; state: TurnState; changed: boolean } | { ok: false; reason: "not_your_turn" };

const NOT_YOUR_TURN = { ok: false, reason: "not_your_turn" } as const;

/**
 * Takes note that someone has started or stopped writing. The first letter in a waiting story
 * reserves its turn. Once a reservation's time is up, the holder's first letter ends it, and their
 * own turn starts again from then. An emptied box leaves the reservation for EMPTY_RESERVATION_MS.
 */
export function onWriting(
  state: TurnState,
  now: number,
  action: WritingAction,
): ReservedTurnResult {
  const { state: current } = resolveTurn(state, now);
  const { isWriting, isReserver, positions } = action;
  const next = { ...current, turnVersion: current.turnVersion + 1 };

  if (current.reservation !== null && isReserver) {
    return keepReservation(current, current.reservation, isWriting ? null : now);
  }
  if (current.currentPosition !== null && positions.includes(current.currentPosition)) {
    return current.reservation !== null && isWriting
      ? {
          ok: true,
          state: {
            ...next,
            currentPosition: current.currentPosition,
            turnStartedAt: now,
            reservation: null,
          },
          changed: true,
        }
      : { ok: true, state: current, changed: false };
  }
  if (!isWriting || !canReserve(current, positions)) {
    return NOT_YOUR_TURN;
  }

  const reservation = { position: action.nextPosition, until: null, emptiedAt: null };

  return { ok: true, state: { ...next, reservation }, changed: true };
}

// An empty box that is emptied again keeps its first moment, so repeats can't hold the turn.
// Once somebody holds the turn, the box keeps the version: a new one would refuse what the holder
// or a joiner is sending.
function keepReservation(
  current: TurnState,
  reservation: Reservation,
  emptiedAt: number | null,
): ReservedTurnResult {
  if ((reservation.emptiedAt === null) === (emptiedAt === null)) {
    return { ok: true, state: current, changed: false };
  }

  return {
    ok: true,
    state: {
      ...current,
      turnVersion: current.currentPosition === null ? current.turnVersion + 1 : current.turnVersion,
      reservation: { ...reservation, emptiedAt },
    },
    changed: true,
  };
}

// Only a story that waits has a turn to reserve. Whoever wrote last can't, even after leaving.
function canReserve(state: TurnState, positions: readonly number[]): boolean {
  return (
    state.currentPosition === null &&
    state.reservation === null &&
    !positions.some(
      (position) =>
        position === state.lastContributorPosition || state.participantPositions.includes(position),
    )
  );
}

/**
 * The reserver joins and adds a passage in one step, in the place they reserved. The turn goes to
 * whoever was told that they are next: the writer whose turn had already started, or the one the
 * clock ran for. Writing makes the reserver the last contributor, which can put somebody else
 * nearer, so that is settled first. With nobody told, it passes on as after any passage.
 */
export function onReserverContribution(state: TurnState, now: number): ReservedTurnResult {
  const { state: current } = resolveTurn(state, now);
  if (current.reservation === null) {
    return NOT_YOUR_TURN;
  }

  const { position } = current.reservation;
  const next = current.currentPosition ?? nextWriter(current, position);
  const written = {
    ...current,
    turnVersion: current.turnVersion + 1,
    lastContributorPosition: position,
    participantPositions: [...current.participantPositions, position],
    reservation: null,
  };

  return {
    ok: true,
    state:
      next === null
        ? passTurn(written, position, now)
        : { ...written, currentPosition: next, turnStartedAt: now },
    changed: true,
  };
}

/** Somebody sending a passage who is not a writer of the story. */
export type NewcomerAction = Pick<WritingAction, "isReserver" | "positions" | "nextPosition">;

export type NewcomerResult =
  /** `position` is the place in the turn order they write from. */
  { ok: true; state: TurnState; changed: boolean; position: number } | typeof NOT_YOUR_TURN;

/**
 * Someone who is not a writer joins and adds a passage in one step: the reserver, or anyone whose
 * first letter would have reserved the turn, as when it was typed without signal. The second is the
 * first letter and the passage at once, so the version goes up by one either way.
 */
export function onNewcomerContribution(
  state: TurnState,
  now: number,
  action: NewcomerAction,
): NewcomerResult {
  const { state: current } = resolveTurn(state, now);
  const held = action.isReserver ? current.reservation : null;
  if (held === null && !canReserve(current, action.positions)) {
    return NOT_YOUR_TURN;
  }

  const reservation = held ?? { position: action.nextPosition, until: null, emptiedAt: null };
  const result = onReserverContribution({ ...current, reservation }, now);

  return result.ok ? { ...result, position: reservation.position } : result;
}

/**
 * Takes the reservation away at once: the reserver is suspended, deleted or merged with a writer of
 * the story, or joins without a passage, which they do as anyone else. Always a new version, so
 * that the caller clears what is stored even when time had already ended the reservation.
 */
export function onReservationRelease(state: TurnState, now: number): TurnState {
  const { state: current } = resolveTurn(state, now);

  return withoutReservation({ ...current, turnVersion: current.turnVersion + 1 }, now);
}
