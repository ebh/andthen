/** Who is told of one thing that happened in a story, and what about. No words, and no I/O. */
import { resolveTurn, turnPassedTo, type TurnState } from "../../shared/turnOrder";
import { MAX_PARTICIPANTS } from "../../shared/validation";

/** A writer of the story, at their place in the turn order. */
export interface Writer {
  position: number;
  userId: string;
  name: string;
}

/**
 * What was written. A join that came with a passage is a `passage`. `turnMoved` is a skip, a
 * leave, a rejoin, a reserved turn given up or time passing.
 */
export type Happened =
  | { kind: "passage"; text: string }
  | { kind: "joined" }
  | { kind: "turnMoved" };

export interface StoryEvent {
  storyId: string;
  /** The app's origin, so the notification opens the story on the host that sent it. */
  origin: string;
  now: number;
  /** The turn as it was stored before the write, without expiry applied. */
  stored: TurnState;
  /** The turn the write saved. */
  saved: TurnState;
  /** The story's writers after the write. */
  writers: readonly Writer[];
  /** Who made the write, or null for time passing. They are never told. */
  actorUserId: string | null;
  happened: Happened;
  /** Authors whose words no notification quotes. */
  unquotedAuthorIds?: readonly string[] | undefined;
}

export type Notice =
  /** The turn passed to them with nothing new written. */
  | { kind: "turnPassed" }
  /** The turn is theirs, and a passage has just landed. */
  | { kind: "passageForHolder"; authorId: string; text: string }
  /** The time somebody had to finish a reserved turn is up. */
  | { kind: "canStart" }
  | {
      kind: "passage";
      authorId: string;
      authorName: string;
      text: string;
      holderName: string;
      /** The writers after the holder and before the reader. */
      between: readonly string[];
      /** False when somebody who joins before the holder writes would go ahead of the reader. */
      isPlaceCertain: boolean;
    }
  | { kind: "joined"; name: string };

export interface StoryEventNotification {
  userId: string;
  /** Turns from the holder's to theirs: 0 for the holder. */
  turnsAway: number;
  /** Whether only a device that asked for all story events is told. */
  allStoryEventsOnly: boolean;
  notice: Notice;
}

/** At most one notification for each writer who has something to be told. */
export function storyEventNotifications(event: StoryEvent): StoryEventNotification[] {
  const { happened, saved, writers, actorUserId } = event;
  const order = fromHolder(writers, saved.currentPosition);
  const actor = writers.find((writer) => writer.userId === actorUserId);

  if (happened.kind === "passage") {
    return aboutPassage(order, saved, actor, happened.text);
  }

  const passedTo = turnPassedToSomeoneOtherThanRequester(
    event.stored,
    saved,
    actor?.position ?? null,
    event.now,
  );
  const toHolder = order
    .filter((writer) => writer.position === passedTo)
    .map(({ userId }) => ({
      userId,
      turnsAway: 0,
      allStoryEventsOnly: false,
      notice: turnStartedByTime(event) ? ({ kind: "canStart" } as const) : turnPassed,
    }));
  if (happened.kind === "turnMoved" || actor === undefined) {
    return toHolder;
  }

  // The holder is left out: this would replace their "Your turn", which has the same tag.
  const toOthers = order.flatMap((writer, turnsAway) =>
    writer === actor || writer.position === saved.currentPosition
      ? []
      : [
          {
            userId: writer.userId,
            turnsAway,
            allStoryEventsOnly: true,
            notice: { kind: "joined", name: actor.name } as const,
          },
        ],
  );

  return [...toHolder, ...toOthers];
}

const turnPassed = { kind: "turnPassed" } as const;

// The holder is told of the passage even when the turn stayed theirs, as when somebody else
// finished a reserved turn first. So this goes by what was saved, not by whether the turn moved.
function aboutPassage(
  order: readonly Writer[],
  saved: TurnState,
  author: Writer | undefined,
  text: string,
): StoryEventNotification[] {
  const [holder] = order;
  if (author === undefined || holder === undefined || saved.currentPosition === null) {
    return [];
  }
  const firstPosition = Math.min(...order.map((writer) => writer.position));

  return order.flatMap((writer, turnsAway): StoryEventNotification[] => {
    if (writer === author) {
      return [];
    }
    const { userId } = writer;
    if (turnsAway === 0) {
      const notice = { kind: "passageForHolder", authorId: author.userId, text } as const;

      return [{ userId, turnsAway, allStoryEventsOnly: false, notice }];
    }
    const notice: Notice = {
      kind: "passage",
      authorId: author.userId,
      authorName: author.name,
      text,
      holderName: holder.name,
      between: order.slice(1, turnsAway).map((between) => between.name),
      // A joiner goes last, which is before the first writer's next turn.
      isPlaceCertain: writer.position !== firstPosition || order.length >= MAX_PARTICIPANTS,
    };

    return [{ userId, turnsAway, allStoryEventsOnly: true, notice }];
  });
}

// The writers in the order they next write, the holder first. Without a holder, in turn order.
function fromHolder(writers: readonly Writer[], holderPosition: number | null): Writer[] {
  const sorted = writers.toSorted((a, b) => a.position - b.position);
  const start = Math.max(
    0,
    sorted.findIndex((writer) => writer.position === holderPosition),
  );

  return [...sorted.slice(start), ...sorted.slice(0, start)];
}

// A story that waited behind a reserved turn gave its writer a turn while the turn was still
// reserved, which only time does.
function turnStartedByTime({ stored, saved }: StoryEvent): boolean {
  return stored.currentPosition === null && saved.reservation !== null;
}

/**
 * The position of the writer a write handed the turn to, or null when no one should be pushed: the
 * turn did not move, the story went to waiting, or the new holder is the requester.
 *
 * `stored` is the turn as it was saved, without expiry applied. A write can save what time has
 * changed before the story's alarm does, and the alarm then finds nothing to do, so the write tells
 * the writer whose turn time started. The turn version lets only one of the two save it, so nobody
 * is told twice. A turn that time took from its holder and the write gave back also passed to them.
 */
export function turnPassedToSomeoneOtherThanRequester(
  stored: TurnState,
  saved: TurnState,
  requesterPosition: number | null,
  now: number,
): number | null {
  const holderPosition =
    turnPassedTo(stored, saved) ?? turnPassedTo(resolveTurn(stored, now).state, saved);

  return holderPosition === requesterPosition ? null : holderPosition;
}
