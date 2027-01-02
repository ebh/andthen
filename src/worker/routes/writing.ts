import { Hono } from "hono";

import { writingRequestSchema } from "../../shared/api";
import { onWriting } from "../../shared/reservedTurn";
import type { TurnState } from "../../shared/turnOrder";
import { WRITING_ATTEMPTS } from "../config";
import { saveHolderIsWriting, saveReservationBox, saveTurn } from "../db/storyRepo";
import type { LoadedStory } from "../db/typeSchemas";
import { ApiError, parseJsonBody, type AppContext } from "../http/http";
import { notifyRoom, refreshRoom } from "../http/live";
import { requireMe, type MeDeps } from "../http/me";
import type { LeaveDeps } from "../stories/leave";
import { parseStoryId, requireStory } from "../stories/storyRequest";

export type WritingDeps = MeDeps & Pick<LeaveDeps, "now">;

export function writingRoutes(deps: WritingDeps): Hono<{ Bindings: Env }> {
  const routes = new Hono<{ Bindings: Env }>();

  // Creates no user. A browser whose first answer is lost would come back as somebody else, and
  // find the turn reserved by the person it was before.
  routes.put("/api/stories/:storyId/writing", async (c) => {
    const storyId = parseStoryId(c.req.param("storyId"));
    const { isWriting } = await parseJsonBody(c, writingRequestSchema);

    await takeNoteOfWriting(c, deps, storyId, isWriting, WRITING_ATTEMPTS);

    return c.body(null, 204);
  });

  return routes;
}

// The caller names no turn version, so a write that got in first is no reason to refuse: the story
// is read again, and the new state decides.
async function takeNoteOfWriting(
  c: AppContext,
  deps: WritingDeps,
  storyId: string,
  isWriting: boolean,
  attemptsLeft: number,
): Promise<void> {
  if (attemptsLeft === 0) {
    throw new ApiError("stale_turn");
  }

  const loaded = await requireStory(c, storyId);
  const me = await requireMe(c, deps);
  if (me.suspendedAt !== null) {
    throw new ApiError("user_suspended");
  }

  const isReserver = loaded.story.reservedUserId === me.id;
  const now = deps.now();
  const result = onWriting(loaded.state, now, {
    isWriting,
    isReserver,
    positions: loaded.participants.filter((p) => p.userId === me.id).map((p) => p.position),
    nextPosition: loaded.nextPosition,
  });
  if (!result.ok) {
    throw new ApiError(result.reason);
  }

  const { state: next } = result;
  // Only a reserver's box leaves a turn with both a holder and a reservation.
  const isBoxOnly = next.currentPosition !== null && next.reservation !== null;
  let saved: boolean;
  if (!result.changed) {
    saved = await saveWritingHolder(c, loaded, next, isWriting);
  } else if (isBoxOnly) {
    saved = await saveBox(c, loaded, next, me.id);
  } else {
    saved = await saveWritingTurn(c, loaded, next, me.id);
  }
  if (!saved) {
    await takeNoteOfWriting(c, deps, storyId, isWriting, attemptsLeft - 1);
  }
}

// The caller reserves the turn, keeps or empties their reservation, or starts a turn that somebody
// else could still have finished first.
async function saveWritingTurn(
  c: AppContext,
  { story, state }: LoadedStory,
  next: TurnState,
  userId: string,
): Promise<boolean> {
  const saved = await saveTurn(c.env.DB, {
    storyId: story.id,
    loadedVersion: state.turnVersion,
    next,
    ...(next.reservation === null ? { holderIsWriting: true } : { reserverUserId: userId }),
  });
  if (saved) {
    notifyRoom(c, story.id, next);
  }

  return saved;
}

// Once somebody holds the turn, the reserver's box moves nothing on. The room is told of the turn
// as stored, so that a turn which time has started is still saved, and pushed, by its alarm.
async function saveBox(
  c: AppContext,
  { story, state }: LoadedStory,
  { reservation }: TurnState,
  userId: string,
): Promise<boolean> {
  const saved = await saveReservationBox(c.env.DB, {
    storyId: story.id,
    loadedVersion: state.turnVersion,
    userId,
    loadedEmptiedAt: story.reservedEmptiedAt,
    emptiedAt: reservation?.emptiedAt ?? null,
  });
  if (saved) {
    notifyRoom(c, story.id, { ...state, reservation });
  }

  return saved;
}

// Nothing about the turn changes, so a reserver who says again what is known saves nothing.
async function saveWritingHolder(
  c: AppContext,
  { story, state }: LoadedStory,
  { turnStartedAt, reservation, turnVersion }: TurnState,
  isWriting: boolean,
): Promise<boolean> {
  const wasWriting = story.writingTurnStartedAt === turnStartedAt;
  if (reservation !== null || turnStartedAt === null || wasWriting === isWriting) {
    return true;
  }

  const saved = await saveHolderIsWriting(
    c.env.DB,
    story.id,
    state.turnVersion,
    isWriting ? turnStartedAt : null,
  );
  if (saved) {
    refreshRoom(c, story.id, turnVersion);
  }

  return saved;
}
