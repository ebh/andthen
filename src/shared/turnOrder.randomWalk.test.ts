/**
 * Plays stories at random, with people who start, stop, join, add, skip, leave and come back at
 * awkward moments, and checks after every step what must hold whatever they do. The rows of each
 * rule are in `turnOrder.test.ts` and `reservedTurn.test.ts`; this looks for the combination
 * nobody thought of, which would block a story for everyone in it.
 */
import { describe, expect, it } from "vitest";

import { onReservationRelease, onReserverContribution, onWriting } from "./reservedTurn";
import {
  afterContribution,
  newStoryState,
  nextTurnChangeAt,
  nextWriter,
  onJoin,
  onLeave,
  onRejoin,
  resolveTurn,
  skip,
  type TurnState,
} from "./turnOrder";
import { EMPTY_RESERVATION_MS, RESERVED_TURN_MS, TURN_WINDOW_MS } from "./validation";

// Few people, so that the story often has nobody left who could write, and a turn to reserve.
const PEOPLE = 4;
const SEEDS = Array.from({ length: 20 }, (_, seed) => seed + 1);
const STEPS = 200;
const T0 = 1_700_000_000_000;
const JUMPS = [0, 1000, 15_000, 60_000, RESERVED_TURN_MS, TURN_WINDOW_MS / 2];

interface Person {
  /** Null until they join. Kept after they leave. */
  position: number | null;
  active: boolean;
}

interface Passage {
  author: number;
  /** The version it was saved over. */
  version: number;
  /** Added by the reserver after the next writer's turn had started. */
  late: boolean;
}

interface Story {
  state: TurnState;
  people: readonly Person[];
  /** Who reserved the turn last, which storage keeps beside the turn state. */
  reserver: number | null;
  nextPosition: number;
  passages: readonly Passage[];
  /** Whether two of the people turned out to be one, who may then have written twice in a row. */
  merged: boolean;
}

/** What one person tries to do. Null when the rules refuse it. */
type Action = (story: Story, now: number, who: number) => Story | null;

function person(story: Story, who: number): Person {
  return story.people[who] ?? { position: null, active: false };
}

function seat(story: Story, who: number, position: number): Story {
  return {
    ...story,
    people: story.people.with(who, { position, active: true }),
    nextPosition: Math.max(story.nextPosition, position + 1),
  };
}

function writing(story: Story, now: number, who: number, isWriting: boolean): Story | null {
  const { position } = person(story, who);
  const result = onWriting(story.state, now, {
    isWriting,
    isReserver: story.reserver === who,
    positions: position === null ? [] : [position],
    nextPosition: story.nextPosition,
  });
  if (!result.ok) {
    return null;
  }
  const { reservation } = result.state;
  const reserves = reservation?.position === story.nextPosition;

  return {
    ...story,
    state: result.changed ? result.state : story.state,
    reserver: reserves ? who : story.reserver,
    nextPosition: reserves ? story.nextPosition + 1 : story.nextPosition,
  };
}

function join(story: Story, now: number, who: number): Story | null {
  const { position, active } = person(story, who);
  if (active) {
    return null;
  }

  const isReserver = story.reserver === who;
  const before = isReserver ? onReservationRelease(story.state, now) : story.state;
  const at = story.nextPosition;
  const state =
    position === null
      ? onJoin(before, at, now)
      : onRejoin(before, { previousPosition: position, position: at }, now);

  return { ...seat(story, who, at), state, reserver: isReserver ? null : story.reserver };
}

function leave(story: Story, now: number, who: number): Story | null {
  const { position, active } = person(story, who);

  return position === null || !active
    ? null
    : {
        ...story,
        state: onLeave(story.state, position, now),
        people: story.people.with(who, { position, active: false }),
      };
}

function add(story: Story, now: number, who: number): Story | null {
  const { position, active } = person(story, who);
  const { state } = resolveTurn(story.state, now);
  const { turnVersion, reservation, currentPosition } = state;
  const isReserver = story.reserver === who && reservation !== null;
  const late = isReserver && currentPosition !== null;
  const passages = [...story.passages, { author: who, version: story.state.turnVersion, late }];

  if (isReserver) {
    const result = onReserverContribution(story.state, now);
    const shownNext = currentPosition ?? nextWriter(state, reservation.position);
    expect(
      !result.ok || shownNext === null || result.state.currentPosition === shownNext,
      "the one told they are next gets the turn",
    ).toBe(true);

    return result.ok
      ? { ...seat(story, who, reservation.position), state: result.state, passages }
      : null;
  }
  if (position === null || !active) {
    return null;
  }
  const result = afterContribution(story.state, now, {
    contributorPosition: position,
    turnVersion,
  });

  return result.ok ? { ...story, state: result.state, passages } : null;
}

function skipTurn(story: Story, now: number, who: number): Story | null {
  const { position, active } = person(story, who);
  if (position === null || !active) {
    return null;
  }
  const { turnVersion } = resolveTurn(story.state, now).state;
  const result = skip(story.state, now, { skipperPosition: position, turnVersion });

  return result.ok ? { ...story, state: result.state } : null;
}

// Someone who wrote last and left signs in as a writer of the same story, as `mergeUserInto` has it.
function mergeLastContributorInto(story: Story, who: number): Story | null {
  const { position, active } = person(story, who);
  const last = story.people.findIndex((p) => p.position === story.state.lastContributorPosition);
  if (!active || person(story, last).active || [who, last].includes(story.reserver ?? -1)) {
    return null;
  }

  return {
    ...story,
    state: {
      ...story.state,
      turnVersion: story.state.turnVersion + 1,
      lastContributorPosition: position,
    },
    people: story.people.with(last, { position: null, active: false }),
    merged: true,
  };
}

const typeLetter: Action = (story, now, who) => writing(story, now, who, true);
const emptyBox: Action = (story, now, who) => writing(story, now, who, false);
const release: Action = (story, now, who) =>
  story.reserver === who
    ? { ...story, state: onReservationRelease(story.state, now), reserver: null }
    : null;
// Left until nothing is overdue: the alarm has saved the turn by then.
const merge: Action = (story, now, who) =>
  resolveTurn(story.state, now).changed ? null : mergeLastContributorInto(story, who);

const ACTIONS = [typeLetter, typeLetter, emptyBox, join, leave, leave, add, skipTurn, release];

/**
 * What storage holds after `written`, which was worked out from `loaded`, when `stored` got in first
 * at the same turn version. Only the reserver's box keeps the version, and a kept reservation takes
 * it from storage. Null when `written` is that box too, and so loses.
 */
function savedOver(loaded: Story, stored: Story, written: Story): Story | null {
  const before = loaded.state.reservation?.emptiedAt;
  const first = stored.state.reservation;
  const { reservation, turnVersion } = written.state;
  if (first === null || reservation === null || first.emptiedAt === before) {
    return written;
  }
  if (turnVersion === loaded.state.turnVersion && reservation.emptiedAt !== before) {
    return null;
  }

  return {
    ...written,
    state: { ...written.state, reservation: { ...reservation, emptiedAt: first.emptiedAt } },
  };
}

/** The turn as an alarm keeps it: saved again at each moment it changes, and only then. */
function resolvedAtEachChange(state: TurnState, now: number): TurnState {
  let current = state;
  let at = nextTurnChangeAt(current);
  while (at !== null && at <= now) {
    const { state: after } = resolveTurn(current, at);
    // An empty box that costs the reservation once somebody holds the turn moves nothing on.
    const { currentPosition, reservation } = current;
    const onlyLapses =
      currentPosition !== null &&
      reservation?.emptiedAt === at - EMPTY_RESERVATION_MS &&
      after.currentPosition === currentPosition;
    expect(after.turnVersion, "one version for each move").toBe(
      current.turnVersion + (onlyLapses ? 0 : 1),
    );
    current = after;
    at = nextTurnChangeAt(current);
  }

  return current;
}

/** Whoever could add a passage now, or reserve the turn to do so. */
function whoCanWrite(story: Story, now: number): number[] {
  const everyone = [...story.people.keys(), story.people.length];
  const couldAdd = everyone.filter((who) => add(story, now, who) !== null);

  return couldAdd.length > 0
    ? couldAdd
    : everyone.filter((who) => writing(story, now, who, true) !== null);
}

function expectSound(story: Story, now: number): void {
  const { state } = resolveTurn(story.state, now);
  const { currentPosition, turnStartedAt, reservation, participantPositions } = state;
  const changesAt = nextTurnChangeAt(state);

  expect(whoCanWrite(story, now), "someone can write").not.toEqual([]);
  expect(changesAt ?? Infinity, "nothing is overdue").toBeGreaterThan(now);
  if (nextWriter(state, -1) !== null) {
    const limit = currentPosition === null ? RESERVED_TURN_MS : TURN_WINDOW_MS;
    expect(changesAt ?? Infinity, "a writer waits with a clock").toBeLessThanOrEqual(now + limit);
  } else {
    expect(reservation?.until ?? null, "no clock for nobody").toBeNull();
  }
  if (currentPosition !== null) {
    expect(participantPositions).toContain(currentPosition);
    expect(
      story.merged || currentPosition !== state.lastContributorPosition,
      "nobody writes twice in a row",
    ).toBe(true);
  }
  if (reservation !== null) {
    expect(participantPositions).not.toContain(reservation.position);
    expect(turnStartedAt ?? reservation.until).toBe(reservation.until);
    expect(reservation.emptiedAt ?? now, "an empty box costs the turn").toBeGreaterThan(
      now - EMPTY_RESERVATION_MS,
    );
  }
}

/**
 * Once somebody holds the turn, whoever reserved it can do what they like with their box, and the
 * version the holder loaded still adds their passage.
 */
function expectHolderUnhindered(story: Story, now: number): void {
  const { state } = resolveTurn(story.state, now);
  const { reserver } = story;
  const later = now + EMPTY_RESERVATION_MS;
  if (state.currentPosition === null || state.reservation === null || reserver === null) {
    return;
  }
  if (later >= state.turnStartedAt + TURN_WINDOW_MS) {
    return;
  }

  const { currentPosition: holder, turnVersion } = state;
  const emptied = writing(story, now, reserver, false) ?? story;
  const refilled = writing(emptied, now, reserver, true) ?? emptied;
  for (const [after, at] of [
    [emptied, now],
    [refilled, now],
    [emptied, later],
  ] as const) {
    const added = afterContribution(after.state, at, {
      contributorPosition: holder,
      turnVersion,
    });
    expect(added.ok, "the reserver's box never refuses the holder").toBe(true);
  }
}

/** With nobody acting at all, the turn still reaches everyone who could write. */
function expectTurnReachesEveryone(story: Story, now: number): void {
  let { state } = resolveTurn(story.state, now);
  const able = state.participantPositions.filter((p) => p !== state.lastContributorPosition);
  const reached = new Set<number | null>([state.currentPosition]);
  for (let change = 0; change < able.length + 3; change += 1) {
    const at = nextTurnChangeAt(state);
    state = at === null ? state : resolveTurn(state, at).state;
    reached.add(state.currentPosition);
  }

  expect([...reached]).toEqual(expect.arrayContaining(able));
}

// mulberry32: small, and the same numbers on every machine.
function randomFrom(seed: number): () => number {
  let a = seed;

  return () => {
    a = Math.trunc(a + 0x6d_2b_79_f5);
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;

    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Plays one story, checking it after every step, and returns it. */
function walk(seed: number, actions: readonly Action[]): Story {
  const random = randomFrom(seed);
  const below = (limit: number): number => Math.floor(random() * limit);
  const choose = (story: Story, now: number): ((from: Story) => Story | null) => {
    // Left to chance, a passage is rare, and the story would hardly move.
    const writers = whoCanWrite(story, now);
    const writer = writers[below(writers.length * 10)];
    const action = writer === undefined ? actions[below(actions.length)] : add;
    const who = writer ?? below(PEOPLE);

    return (from) => action?.(from, now, who) ?? null;
  };

  let now = T0;
  let story: Story = {
    state: newStoryState(),
    people: Array.from({ length: PEOPLE }, (_, who) => ({
      position: who === 0 ? 0 : null,
      active: who === 0,
    })),
    reserver: null,
    nextPosition: 1,
    passages: [],
    merged: false,
  };
  let eagerState = story.state;

  for (let step = 0; step < STEPS; step += 1) {
    const changesAt = nextTurnChangeAt(story.state) ?? now;
    now =
      random() < 0.4
        ? Math.max(now, changesAt + below(3) - 1)
        : now + (JUMPS[below(JUMPS.length)] ?? 0);

    eagerState = resolvedAtEachChange(eagerState, now);
    expect(resolveTurn(story.state, now).state).toEqual(eagerState);

    // Two people act on the same loaded story, and the version guard lets one write through.
    const loaded = story;
    const eager = { ...story, state: eagerState };
    for (const attempt of [choose(loaded, now), choose(loaded, now)]) {
      const written = attempt(loaded);
      if (written !== null && loaded.state.turnVersion === story.state.turnVersion) {
        const saved = savedOver(loaded, story, written);
        const eagerly = attempt(eager);
        if (saved !== null) {
          eagerState = eagerly
            ? (savedOver(eager, { ...story, state: eagerState }, eagerly)?.state ?? eagerState)
            : eagerState;
          story = saved;
        }
      }
    }

    expect(resolveTurn(story.state, now).state).toEqual(eagerState);
    expectSound(story, now);
    expectHolderUnhindered(story, now);
    expectTurnReachesEveryone(story, now);
  }

  const versions = story.passages.map(({ version }) => version);
  expect(new Set(versions).size, "one passage at most for a version").toBe(versions.length);

  return story;
}

describe("a long random walk", () => {
  it("keeps the turn rules whatever people do", () => {
    const stories = SEEDS.map((seed) => walk(seed, ACTIONS));

    for (const { passages } of stories) {
      const repeats = passages.filter(({ author }, i) => author === passages[i - 1]?.author);
      expect(repeats, "nobody writes twice in a row").toEqual([]);
    }
    // The walk is worth nothing if it never gets to the rare moments.
    const written = stories.flatMap(({ passages }) => passages);
    expect(written.length).toBeGreaterThan(SEEDS.length * 10);
    expect(written.filter(({ late }) => late).length).toBeGreaterThan(5);
  });

  it("blocks nobody when two of them turn out to be one person", () => {
    const stories = SEEDS.map((seed) => walk(seed, [...ACTIONS, merge]));

    expect(stories.filter(({ merged }) => merged).length).toBeGreaterThan(3);
  });
});
