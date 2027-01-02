import type { Context, MiddlewareHandler } from "hono";

import { turnEndsAt, type TurnState } from "../../shared/turnOrder";
import { loadBlocksAmong } from "../db/blockRepo";
import type { OpeningRow } from "../db/rows";
import { loadOpenings, type Db } from "../db/storyRepo";
import type { LoadedStory } from "../db/typeSchemas";
import type { AppContext } from "../http/http";
import type { PushSender } from "./push";
import { sendPushes, type Push } from "./sendPushes";
import {
  storyEventNotifications,
  type StoryEvent,
  type StoryEventNotification,
  type Writer,
} from "./storyEventNotifications";
import { storyNotification } from "./turnNotification";

/** What a request's write did to a story. */
export interface StoryChange extends Pick<
  StoryEvent,
  "storyId" | "saved" | "actorUserId" | "happened" | "now" | "unquotedAuthorIds"
> {
  /** The story as the request loaded it, before its write. */
  loaded: LoadedStory;
  /** Whoever the write joined to the story, at their new place. */
  arrival?: Writer | undefined;
}

// What a request's writes have to tell, sent together once it has answered, so that all of them
// share one request's limit of external calls.
const queued = new WeakMap<Context, StoryEvent[]>();

/**
 * Sends what the request's writes queued, whether it succeeded or not: what was written stays
 * written. The work runs under `waitUntil`: a slow push service can't delay a write that is already
 * committed, and no failure here reaches the response.
 */
export function sendQueuedPushes(
  pushSender: (env: Env) => PushSender,
): MiddlewareHandler<{ Bindings: Env }> {
  return async (c, next) => {
    await next();

    const events = queued.get(c);
    if (events !== undefined) {
      c.executionCtx.waitUntil(sendStoryEvents(c.env.DB, () => pushSender(c.env), events));
    }
  };
}

/** Queues the notifications for a write, once it has succeeded. */
export function queueStoryEvent(c: AppContext, change: StoryChange): void {
  const { loaded, arrival, ...event } = change;
  const events = queued.get(c) ?? [];
  queued.set(c, events);
  events.push({
    ...event,
    origin: new URL(c.req.url).origin,
    stored: loaded.state,
    writers: writersAfter(loaded, event.saved, arrival),
  });
}

/** The story's writers once `saved` is stored. */
export function writersAfter(
  { activeParticipants }: LoadedStory,
  saved: TurnState,
  arrival?: Writer,
): Writer[] {
  const known = new Map(
    activeParticipants.map(({ position, userId, displayName }) => [
      position,
      { position, userId, name: displayName },
    ]),
  );
  if (arrival !== undefined) {
    known.set(arrival.position, arrival);
  }

  return saved.participantPositions.flatMap((position) => known.get(position) ?? []);
}

interface Planned extends StoryEventNotification {
  event: StoryEvent;
}

/** Sends what each event has to tell. A failure is logged and swallowed, never thrown. */
export async function sendStoryEvents(
  db: Db,
  buildSender: () => PushSender,
  events: readonly StoryEvent[],
): Promise<void> {
  try {
    const planned = events.flatMap((event) =>
      storyEventNotifications(event).map((notification) => Object.assign(notification, { event })),
    );
    if (planned.length > 0) {
      await sendPushes(db, buildSender, await written(db, planned));
    }
  } catch (error) {
    console.error("Turn push failed", error);
  }
}

// A notification shows on the lock screen, where its reader can't choose to reveal anything, so it
// must not quote an author they have blocked, or one the write says not to. A removed opening has
// nothing to quote.
async function written(db: Db, planned: readonly Planned[]): Promise<Push[]> {
  const openings = await loadOpenings(db, [...new Set(planned.map((p) => p.event.storyId))]);
  const quotes = planned.map((to) => ({ to, source: quoteSource(to, openings) }));
  const blocks = await loadBlocksAmong(
    db,
    [...new Set(planned.map((p) => p.userId))],
    [...new Set(quotes.map((p) => p.source.authorId))],
  );
  const blocked = new Set(blocks.map((b) => `${b.userId} ${b.blockedUserId}`));

  return quotes.map(({ to, source }) => {
    const { event, userId, turnsAway, allStoryEventsOnly, notice } = to;
    const unquotable =
      source.removed ||
      (event.unquotedAuthorIds ?? []).includes(source.authorId) ||
      blocked.has(`${userId} ${source.authorId}`);

    return {
      userId,
      turnsAway,
      allStoryEventsOnly,
      message: storyNotification({
        storyId: event.storyId,
        notice,
        quote: unquotable ? null : source.text,
        origin: event.origin,
        now: event.now,
        turnEndsAt: turnEndsAt(event.saved),
      }),
    };
  });
}

// The passage the notice is about, or else the story's opening, which names the story.
function quoteSource(
  { notice, event }: Planned,
  openings: ReadonlyMap<string, OpeningRow>,
): OpeningRow {
  if (notice.kind === "passage" || notice.kind === "passageForHolder") {
    return { authorId: notice.authorId, text: notice.text, removed: false };
  }
  const opening = openings.get(event.storyId);
  if (opening === undefined) {
    throw new Error(`Story ${event.storyId} has no opening passage`);
  }

  return opening;
}
