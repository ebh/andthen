import { Hono } from "hono";

import {
  emptyRequestSchema,
  joinRequestSchema,
  rejoinRequestSchema,
  type JoinResponse,
} from "../../shared/api";
import { onJoin, onRejoin } from "../../shared/turnOrder";
import {
  joinRefusalBeforeWrite,
  MAX_PARTICIPANTS,
  numberedDisplayName,
} from "../../shared/validation";
import { addParticipant, rejoinStory } from "../db/storyRepo";
import type { LoadedStory } from "../db/typeSchemas";
import { ApiError, parseJsonBody, type AppContext } from "../http/http";
import { newId } from "../ids";
import { requireAllowedText } from "../stories/allowedText";
import { leaveAsParticipant } from "../stories/leave";
import { rejoinRefusalBeforeWrite } from "../stories/rejoinRefusal";
import { notifyRoom } from "../http/live";
import {
  copyrightTermsLegalDocumentAcceptance,
  missingStoryLegalDocumentAcceptances,
  requireCurrentCopyrightTerms,
  requireTermsOfServiceHeldOrSent,
  requireTermsOfServiceLegalDocumentAcceptanceOf,
  requireUserToAccept,
} from "../stories/legalDocumentAcceptance";
import {
  findParticipant,
  parseStoryId,
  requireDisplayName,
  requireParticipant,
  requireStory,
  storiesWithNameTaken,
} from "../stories/storyRequest";
import { queueStoryEvent } from "../push/turnPush";
import { requireNotSuspended } from "../stories/suspension";
import { turnToJoin } from "../stories/turnToJoin";
import type { MeDeps } from "../http/me";
import type { StoryDeps } from "./stories";

export function participantRoutes(deps: StoryDeps): Hono<{ Bindings: Env }> {
  const routes = new Hono<{ Bindings: Env }>();

  routes.post("/api/stories/:storyId/participants", async (c) => {
    const storyId = parseStoryId(c.req.param("storyId"));
    const body = await parseJsonBody(c, joinRequestSchema);
    const firstLoaded = await requireStory(c, storyId);
    await requireNotSuspended(c, deps);
    const me = await requireUserToAccept(c, deps);
    const now = deps.now();
    const terms = await requireTermsOfServiceHeldOrSent(
      c.env.DB,
      me.id,
      body.termsOfServiceVersion,
      now,
    );
    requireCurrentCopyrightTerms(body.copyrightTermsVersion);
    const wanted = requireDisplayName(me, body);
    if (body.displayName !== undefined) {
      const filter = deps.contentFilter(c.env);
      await requireAllowedText(filter, "display_name", wanted.displayName);
    }
    // A client from before names belonged to stories sends no name, and can't ask for another.
    const sendsNoName = body.displayName === undefined;
    const attemptJoin = async (loaded: LoadedStory) => {
      const isFree = (key: string): boolean => isNameFree(loaded, me.id, key);
      const displayName =
        sendsNoName && !isFree(wanted.displayNameKey)
          ? { ...wanted, ...numberedDisplayName(wanted.displayName, isFree) }
          : wanted;
      const { state, placesTaken, placeLimit } = turnToJoin(loaded, me.id, now);
      const refusal = joinRefusalBeforeWrite({
        alreadyJoined: loaded.participants.some((p) => p.userId === me.id),
        nameTaken: !isFree(displayName.displayNameKey),
        placesTaken,
      });
      if (refusal !== null) {
        throw new ApiError(refusal);
      }

      const joinedState = onJoin(state, loaded.nextPosition, now);
      const participant = { id: newId(), position: loaded.nextPosition, userId: me.id };
      const saved = await addParticipant(c.env.DB, {
        storyId,
        loadedVersion: loaded.state.turnVersion,
        next: joinedState,
        placeLimit,
        participant,
        displayName,
        joinedAt: now,
        legalDocumentAcceptance: copyrightTermsLegalDocumentAcceptance(me.id, storyId, now),
        termsAcceptances: terms,
      });

      return { saved, loaded, displayName, joinedState, participant };
    };

    let attempt = await attemptJoin(firstLoaded);
    // Another join can take the number first. One more try gives a client that sends no name the next.
    if (!attempt.saved && sendsNoName) {
      await requireNotSuspended(c, deps);
      attempt = await attemptJoin(await requireStory(c, storyId));
    }
    const { saved, loaded, displayName, joinedState, participant } = attempt;
    if (!saved) {
      throw await joinRefusal(
        c,
        deps,
        storyId,
        me.id,
        sendsNoName
          ? undefined
          : (current) => isNameFree(current, me.id, displayName.displayNameKey),
      );
    }

    notifyRoom(c, storyId, joinedState);
    queueStoryEvent(c, {
      storyId,
      loaded,
      saved: joinedState,
      actorUserId: me.id,
      arrival: { position: participant.position, userId: me.id, name: displayName.displayName },
      happened: { kind: "joined" },
      now,
    });

    const response: JoinResponse = {
      participantId: participant.id,
      ...(await storiesWithNameTaken(c, me.id, displayName)),
    };

    c.header("Location", `/api/stories/${storyId}/participants/${participant.id}`);

    return c.json(response, 201);
  });

  routes.post("/api/stories/:storyId/leave", async (c) => {
    const storyId = parseStoryId(c.req.param("storyId"));
    await parseJsonBody(c, emptyRequestSchema);
    const loaded = await requireStory(c, storyId);
    const me = await requireParticipant(c, deps, loaded);

    if (!(await leaveAsParticipant(c, deps, loaded, me))) {
      throw new ApiError("stale_turn");
    }

    return c.body(null, 204);
  });

  routes.post("/api/stories/:storyId/rejoin", async (c) => {
    const storyId = parseStoryId(c.req.param("storyId"));
    const body = await parseJsonBody(c, rejoinRequestSchema);
    const loaded = await requireStory(c, storyId);
    await requireNotSuspended(c, deps);
    const now = deps.now();
    const participant = await findParticipant(c, deps, loaded);
    const { state, placesTaken, placeLimit } = turnToJoin(loaded, participant?.userId, now);
    const check = rejoinRefusalBeforeWrite({ participant, placesTaken });
    if (check.refusal !== null) {
      throw new ApiError(check.refusal);
    }
    const me = check.participant;
    await requireTermsOfServiceLegalDocumentAcceptanceOf(c.env.DB, me.userId);
    const missing = await missingStoryLegalDocumentAcceptances(c.env.DB, me.userId, storyId);
    if (missing.length > 0) {
      requireCurrentCopyrightTerms(body.copyrightTermsVersion);
    }

    const next = onRejoin(
      state,
      { previousPosition: me.position, position: loaded.nextPosition },
      now,
    );
    const saved = await rejoinStory(c.env.DB, {
      storyId,
      loadedVersion: loaded.state.turnVersion,
      next,
      placeLimit,
      participantId: me.id,
      position: loaded.nextPosition,
      legalDocumentAcceptance:
        missing.length === 0
          ? null
          : copyrightTermsLegalDocumentAcceptance(me.userId, storyId, now),
    });
    if (!saved) {
      throw await joinRefusal(c, deps, storyId, me.userId);
    }

    notifyRoom(c, storyId, next);
    queueStoryEvent(c, {
      storyId,
      loaded,
      saved: next,
      actorUserId: me.userId,
      arrival: { position: loaded.nextPosition, userId: me.userId, name: me.displayName },
      // No "joined": or leaving and rejoining could be repeated to fill everyone's lock screen.
      happened: { kind: "turnMoved" },
      now,
    });

    return c.body(null, 204);
  });

  return routes;
}

/** Whether nobody else in the story, a leaver included, has the name. */
function isNameFree({ participants }: LoadedStory, userId: string, key: string): boolean {
  return !participants.some((p) => p.userId !== userId && p.displayNameKey === key);
}

// The write can't say why it was refused. The user may have been suspended since they were read,
// or a write that won the race may have taken the name or the last place.
async function joinRefusal(
  c: AppContext,
  deps: MeDeps,
  storyId: string,
  userId: string,
  nameIsFree: (current: LoadedStory) => boolean = () => true,
): Promise<ApiError> {
  await requireNotSuspended(c, deps);
  const current = await requireStory(c, storyId);
  if (!nameIsFree(current)) {
    return new ApiError("name_taken");
  }

  const { placesTaken } = turnToJoin(current, userId, deps.now());

  return new ApiError(placesTaken >= MAX_PARTICIPANTS ? "story_full" : "stale_turn");
}
