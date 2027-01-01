/**
 * Whose turn it is, worked out from a story's stored state and the current time.
 * `reservedTurn.ts` holds what someone who has not joined yet can do.
 *
 * Rules every caller relies on:
 * - The turn order is participants in ascending `position` order, wrapping around.
 * - Nobody takes two turns in a row: the turn passes over the last contributor. A story whose
 *   only participant is the last contributor waits, with no timer, until someone joins. In a
 *   two-person story the other person keeps the turn, a fresh window at a time, until they write.
 * - Turns expire lazily. Each whole TURN_WINDOW_MS that passes moves the turn on one place.
 * - A newcomer can reserve the turn of a waiting story, with a place in the turn order. Once a
 *   writer waits behind them, their time is limited: at its end that writer's ordinary turn starts,
 *   and until the writer begins or that turn ends, the newcomer may still finish first. So nobody
 *   who could write ever waits without a clock.
 *
 * `turnVersion` identifies one holder for one window over one turn order. It goes up by exactly one
 * for each contribution, skip, expired window, join, rejoin and leave, and for each change to a
 * reservation, except what an empty or refilled box does once somebody holds the turn. A join or
 * leave must bump it even when the turn stays put: an action that loaded the old turn order would
 * otherwise pass the storage guard and hand the turn to the wrong person.
 *
 * Every action takes the state as loaded from storage and resolves expiry itself.
 * docs/turn-persistence.md says how to persist the result.
 */
import { EMPTY_RESERVATION_MS, RESERVED_TURN_MS, TURN_WINDOW_MS } from "./validation.ts";

/** A turn held for someone who has started writing but has not joined. */
export interface Reservation {
  /** Their place in the turn order, which no participant has. */
  position: number;
  /**
   * When the next writer's turn starts. Null while no writer could take it. Once the turn has
   * started, this is when it did.
   */
  until: number | null;
  /** When their text box became empty, or null while it holds words. */
  emptiedAt: number | null;
}

/** Mirrors the `stories` row plus its participants' positions. */
export type TurnState = {
  turnVersion: number;
  lastContributorPosition: number | null;
  participantPositions: readonly number[];
  reservation: Reservation | null;
} & (
  | { currentPosition: null; turnStartedAt: null } // waiting for a joiner, or for the reservation
  | { currentPosition: number; turnStartedAt: number }
);

export type TurnResult = { ok: true; state: TurnState } | { ok: false; reason: TurnRejection };

export type TurnRejection =
  | "stale_turn"
  | "not_your_turn"
  | "cannot_skip_self"
  | "no_one_to_skip_to";

export interface ResolvedTurn {
  state: TurnState;
  /** True when expiry moved the turn, so a writer must persist `state`. */
  changed: boolean;
}

export interface ContributeAction {
  contributorPosition: number;
  turnVersion: number;
}

export interface SkipAction {
  skipperPosition: number;
  turnVersion: number;
}

export interface RejoinAction {
  /** The position the rejoiner held before they left. */
  previousPosition: number;
  /** Their new place at the end of the turn order. */
  position: number;
}

const CREATOR_POSITION = 0;

/** A new story after its creator's opening passage: the creator alone, waiting for a joiner. */
export function newStoryState(): TurnState {
  return {
    turnVersion: 0,
    lastContributorPosition: CREATOR_POSITION,
    participantPositions: [CREATOR_POSITION],
    reservation: null,
    currentPosition: null,
    turnStartedAt: null,
  };
}

/**
 * Applies every change that time alone has made by `now`, in the order they fell due: a turn that
 * ended, a reservation whose time ran out, a reservation left empty. Each takes effect at exactly
 * its moment, whenever it is worked out.
 */
export function resolveTurn(state: TurnState, now: number): ResolvedTurn {
  let current = state;
  let changesAt = nextTurnChangeAt(current);
  while (changesAt !== null && changesAt <= now) {
    current = afterTime(current, changesAt);
    changesAt = nextTurnChangeAt(current);
  }

  return { state: current, changed: current !== state };
}

/** When the turn next changes if nobody acts, or null when it never does. */
export function nextTurnChangeAt(state: TurnState): number | null {
  const { reservation } = state;
  const moments = [
    state.currentPosition === null ? (reservation?.until ?? null) : turnEndsAt(state),
    emptyReservationEndsAt(reservation),
  ].filter((moment) => moment !== null);

  return moments.length === 0 ? null : Math.min(...moments);
}

function emptyReservationEndsAt(reservation: Reservation | null): number | null {
  return reservation === null || reservation.emptiedAt === null
    ? null
    : reservation.emptiedAt + EMPTY_RESERVATION_MS;
}

// The one change that falls due at `at`, which `nextTurnChangeAt` gave. An empty reservation goes
// first, so that one that also runs out of time at that moment is over.
function afterTime(state: TurnState, at: number): TurnState {
  const { reservation } = state;
  const next = { ...state, turnVersion: state.turnVersion + 1 };
  if (reservation !== null && emptyReservationEndsAt(reservation) === at) {
    // With a turn holder, nothing of the turn moves, and a new version would refuse their passage.
    return state.currentPosition === null
      ? withoutReservation(next, at)
      : { ...state, reservation: null };
  }
  if (state.currentPosition !== null) {
    return passTurn({ ...next, reservation: null }, state.currentPosition, at);
  }

  return reservation === null ? next : passTurn(next, reservation.position, at);
}

/**
 * Ends a reservation, if there is one. A writer whose turn has started keeps it as it is; otherwise
 * the next writer's turn starts at `at`.
 */
export function withoutReservation(state: TurnState, at: number): TurnState {
  const ended = { ...state, reservation: null };

  return state.reservation === null || state.currentPosition !== null
    ? ended
    : passTurn(ended, state.reservation.position, at);
}

/** When the current turn expires, or null while the story waits. */
export function turnEndsAt(state: TurnState): number | null {
  return state.turnStartedAt === null ? null : state.turnStartedAt + TURN_WINDOW_MS;
}

/**
 * Passes the turn on after the holder writes. The writer becomes the last contributor; if they
 * are the only participant, the story waits.
 */
export function afterContribution(
  state: TurnState,
  now: number,
  contribution: ContributeAction,
): TurnResult {
  const current = resolveTurn(state, now).state;

  if (contribution.turnVersion !== current.turnVersion) {
    return { ok: false, reason: "stale_turn" };
  }
  if (contribution.contributorPosition !== current.currentPosition) {
    return { ok: false, reason: "not_your_turn" };
  }

  const written = {
    ...current,
    turnVersion: current.turnVersion + 1,
    lastContributorPosition: contribution.contributorPosition,
    reservation: null,
  };

  return { ok: true, state: passTurn(written, contribution.contributorPosition, now) };
}

/**
 * Passes the turn from its holder to the next person. Anyone but the holder may skip.
 *
 * Skipping a story that waits answers `stale_turn`: the page showed a turn that is gone.
 * When the only other person is the last contributor, the turn would come straight back to the
 * holder with a fresh window, so the skip is refused with `no_one_to_skip_to`. A reservation has no
 * holder to skip; once its time is up, a skip passes over the writer whose turn started.
 */
export function skip(state: TurnState, now: number, request: SkipAction): TurnResult {
  const current = resolveTurn(state, now).state;

  if (request.turnVersion !== current.turnVersion || current.currentPosition === null) {
    return { ok: false, reason: "stale_turn" };
  }
  if (request.skipperPosition === current.currentPosition) {
    return { ok: false, reason: "cannot_skip_self" };
  }

  if (!canSkip(current)) {
    return { ok: false, reason: "no_one_to_skip_to" };
  }

  const skipped = { ...current, turnVersion: current.turnVersion + 1 };

  return { ok: true, state: passTurn(skipped, current.currentPosition, now) };
}

/**
 * Whether the holder's turn has anywhere to go: someone other than the holder and the last
 * contributor is in the turn order. False while the story waits. A caller that only knows the
 * turn order can pass positions 0..n-1.
 */
export function canSkip(state: TurnState): boolean {
  if (state.currentPosition === null) {
    return false;
  }
  const next = nextWriter(state, state.currentPosition);

  return next !== null && next !== state.currentPosition;
}

/**
 * Adds a joiner at `joinerPosition`, which the caller picks at the end of the turn order. A joiner
 * to a waiting story takes the turn, unless they wrote last: then the story keeps waiting, as
 * nobody takes two turns in a row. When the turn is reserved, they wait for it, and the first who
 * could take it starts the clock. Either way the version goes up by exactly one.
 */
export function onJoin(state: TurnState, joinerPosition: number, now: number): TurnState {
  const current = resolveTurn(state, now).state;
  const joined = {
    ...current,
    turnVersion: current.turnVersion + 1,
    participantPositions: [...current.participantPositions, joinerPosition],
  };

  if (joined.currentPosition !== null || joinerPosition === joined.lastContributorPosition) {
    return joined;
  }
  if (joined.reservation !== null) {
    const until = joined.reservation.until ?? now + RESERVED_TURN_MS;

    return { ...joined, reservation: { ...joined.reservation, until } };
  }
  return { ...joined, currentPosition: joinerPosition, turnStartedAt: now };
}

/**
 * A joiner coming back to the story they left, at a new place in the turn order. Someone who wrote
 * last stays the last contributor under their new position; otherwise a rejoin would let them
 * take the next turn too.
 */
export function onRejoin(state: TurnState, rejoin: RejoinAction, now: number): TurnState {
  const current = resolveTurn(state, now).state;
  const lastContributorPosition =
    current.lastContributorPosition === rejoin.previousPosition
      ? rejoin.position
      : current.lastContributorPosition;

  return onJoin({ ...current, lastContributorPosition }, rejoin.position, now);
}

/**
 * Takes `leaverPosition` out of the turn order. When the leaver held the turn it passes on with a
 * fresh window; if nobody else is eligible (they were alone, or the one left wrote last) the story
 * waits. A reservation stays, and its clock stops when no writer is left to take the turn. The
 * version goes up by exactly one.
 */
export function onLeave(state: TurnState, leaverPosition: number, now: number): TurnState {
  const current = resolveTurn(state, now).state;
  const remaining = current.participantPositions.filter((position) => position !== leaverPosition);
  const left = {
    ...current,
    turnVersion: current.turnVersion + 1,
    participantPositions: remaining,
  };

  if (left.currentPosition === leaverPosition) {
    return passTurn(left, leaverPosition, now);
  }
  const { reservation } = left;
  const waits = left.currentPosition === null && reservation !== null;
  if (waits && nextWriter(left, reservation.position) === null) {
    return { ...left, reservation: { ...reservation, until: null } };
  }
  return left;
}

/**
 * The position that holds the turn after a change that did not hold it before, or null when the
 * turn did not change hands: the same person keeps it, or the story waits. `before` should be the
 * turn as it stood at the request's time, with any expiry applied (`resolveTurn`), so a lapsed
 * turn that nobody acted on is not counted as passed by an unrelated change.
 */
export function turnPassedTo(before: TurnState, after: TurnState): number | null {
  if (after.currentPosition === null || after.currentPosition === before.currentPosition) {
    return null;
  }

  return after.currentPosition;
}

/**
 * Starts the turn of the next writer after `from` at `at`. When there is none, the story waits. A
 * reservation that is still there then goes with the new turn, or has no limit again.
 */
export function passTurn(state: TurnState, from: number, at: number): TurnState {
  const next = nextWriter(state, from);
  const until = next === null ? null : at;
  const passed = {
    ...state,
    reservation: state.reservation === null ? null : { ...state.reservation, until },
  };

  return next === null
    ? { ...passed, currentPosition: null, turnStartedAt: null }
    : { ...passed, currentPosition: next, turnStartedAt: at };
}

/**
 * The position of the first participant after `from` in the turn order who did not write last, or
 * null when there is none. `from` comes last, so it is the answer when only they are left. It may
 * be a place nobody has, such as a leaver's or a reserved one.
 */
export function nextWriter(state: TurnState, from: number): number | null {
  const able = state.participantPositions.filter(
    (position) => position !== state.lastContributorPosition,
  );
  const later = able.filter((position) => position > from);
  const candidates = later.length > 0 ? later : able;

  return candidates.length === 0 ? null : Math.min(...candidates);
}
