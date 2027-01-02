import { Hono } from "hono";

import {
  createPassageRequestSchema,
  type CreatePassageRequest,
  type CreatePassageResponse,
  type JoinRequest,
} from "../../shared/api";
import { onNewcomerContribution } from "../../shared/reservedTurn";
import { afterContribution, type TurnState } from "../../shared/turnOrder";
import { MAX_PARTICIPANTS, validatePassage } from "../../shared/validation";
import { SEND_ATTEMPTS } from "../config";
import type { ParticipantRow, UserRow } from "../db/rows";
import {
  appendPassage,
  findNewestPassageId,
  findSentRequest,
  loadStory,
  participantOfUser,
} from "../db/storyRepo";
import type {
  AppendPassageInput,
  Arrival,
  LoadedStory,
  NewDisplayName,
  NewLegalDocumentAcceptance,
} from "../db/typeSchemas";
import { ApiError, parseJsonBody, type AppContext } from "../http/http";
import { notifyRoom } from "../http/live";
import { resolveMe } from "../http/me";
import { newId } from "../ids";
import { queueStoryEvent } from "../push/turnPush";
import { requireAllowedText } from "../stories/allowedText";
import {
  copyrightTermsLegalDocumentAcceptance,
  missingStoryLegalDocumentAcceptances,
  requireCurrentCopyrightTerms,
  requireTermsOfServiceHeldOrSent,
  requireUserToAccept,
} from "../stories/legalDocumentAcceptance";
import {
  parseStoryId,
  requireDisplayName,
  requireStory,
  requireUserInStory,
  storiesWithNameTaken,
  storiesWithNameTakenOnRepeat,
} from "../stories/storyRequest";
import { requireNotSuspended } from "../stories/suspension";
import type { Writer } from "../push/storyEventNotifications";
import type { StoryDeps } from "./stories";

/** Who sends a passage, and what the send writes besides it. */
interface Author {
  userId: string;
  participantId: string;
  acceptances: NewLegalDocumentAcceptance[];
  /** Their join or rejoin, for someone who is not a writer of the story yet. */
  arrival?: Arrival;
  /** The name they take with a first join. */
  newName?: NewDisplayName;
  /** Them as a writer of the story, when the send brings them in. */
  arrivingAs?: Writer;
}

export function passageRoutes(deps: StoryDeps): Hono<{ Bindings: Env }> {
  const routes = new Hono<{ Bindings: Env }>();

  // Safe to send again with the same request ID: every step before the write can be repeated.
  routes.post("/api/stories/:storyId/passages", async (c) => {
    const storyId = parseStoryId(c.req.param("storyId"));
    const body = await parseJsonBody(c, createPassageRequestSchema);

    return sendPassage(c, deps, storyId, body, SEND_ATTEMPTS);
  });

  return routes;
}

async function sendPassage(
  c: AppContext,
  deps: StoryDeps,
  storyId: string,
  body: CreatePassageRequest,
  attemptsLeft: number,
): Promise<Response> {
  const loaded = await requireStory(c, storyId);
  await requireNotSuspended(c, deps);
  const me = await resolveMe(c, deps);
  // Looked for after the story is read, so that a twin which landed before that read is found, and
  // before anything else is checked, so that what has changed since can't refuse what is done.
  const repeated = await answerRepeatedSend(c, storyId, me, body);
  if (repeated !== null) {
    return repeated;
  }
  if (attemptsLeft === 0) {
    throw new ApiError("stale_turn");
  }

  const now = deps.now();
  const participant = me === null ? undefined : participantOfUser(loaded.participants, me.id);
  const isWriter = participant?.leftAt === null;
  const { state, author, text } =
    isWriter || body.join === undefined
      ? await asWriter(c, deps, loaded, me, body, now)
      : await asNewcomer(c, deps, loaded, body, body.join, now);
  if (author.arrival !== undefined && !(await isNewestPassage(c, storyId, body.lastPassageId))) {
    // The newer passage may be this one: a twin can land after it was looked for above.
    const landed = await answerRepeatedSend(c, storyId, me, body);
    if (landed !== null) {
      return landed;
    }
    throw new ApiError("stale_turn");
  }

  const passageId = newId();
  const passage = {
    id: passageId,
    authorId: author.userId,
    text,
    startsParagraph: body.startsParagraph,
    createdAt: now,
    requestId: body.requestId ?? null,
  };
  const saved = await savePassage(c, loaded, state, passage, author);
  if (!saved) {
    // A client that sends neither is from before sends could be repeated, and refetches.
    if (body.requestId === undefined && body.join === undefined) {
      await requireNotSuspended(c, deps);
      throw new ApiError("stale_turn");
    }

    return sendPassage(c, deps, storyId, body, attemptsLeft - 1);
  }

  notifyRoom(c, storyId, state);
  queueStoryEvent(c, {
    storyId,
    loaded,
    saved: state,
    actorUserId: author.userId,
    arrival: author.arrivingAs,
    happened: { kind: "passage", text },
    now,
  });

  const names =
    author.newName === undefined
      ? null
      : await storiesWithNameTaken(c, author.userId, author.newName);

  return answerSent(c, storyId, {
    passageId,
    ...(body.join !== undefined && { participantId: author.participantId, ...names }),
  });
}

interface Send {
  /** The turn after the passage. */
  state: TurnState;
  author: Author;
  /** The passage as it will be stored. */
  text: string;
}

// Someone in the story writes in their turn. `join`, sent by a page that didn't know they were in,
// is left unread but for the terms of service.
async function asWriter(
  c: AppContext,
  deps: StoryDeps,
  loaded: LoadedStory,
  me: UserRow | null,
  body: CreatePassageRequest,
  now: number,
): Promise<Send> {
  const participant = await requireUserInStory(c, deps, me, loaded);
  const acceptances = await requireTermsOfServiceHeldOrSent(
    c.env.DB,
    participant.userId,
    body.join?.termsOfServiceVersion,
    now,
  );
  const text = await requirePassage(c, deps, body.text);
  const result = afterContribution(loaded.state, now, {
    contributorPosition: participant.position,
    turnVersion: body.turnVersion,
  });
  if (!result.ok) {
    throw new ApiError(result.reason);
  }

  return {
    state: result.state,
    text,
    author: { userId: participant.userId, participantId: participant.id, acceptances },
  };
}

// Someone who is not a writer joins, or comes back under the name they had, and writes at once.
async function asNewcomer(
  c: AppContext,
  deps: StoryDeps,
  loaded: LoadedStory,
  body: CreatePassageRequest,
  join: JoinRequest,
  now: number,
): Promise<Send> {
  const me = await requireUserToAccept(c, deps);
  const terms = await requireTermsOfServiceHeldOrSent(
    c.env.DB,
    me.id,
    join.termsOfServiceVersion,
    now,
  );
  const leaver = participantOfUser(loaded.participants, me.id);
  const copyright = await requireCopyrightTerms(c, loaded.story.id, me.id, leaver, join, now);
  const named =
    leaver === undefined
      ? { newName: await requireFreeName(c, deps, loaded, me, join) }
      : { leaver };
  const text = await requirePassage(c, deps, body.text);

  const turn = onNewcomerContribution(loaded.state, now, {
    isReserver: loaded.story.reservedUserId === me.id,
    positions: loaded.participants.filter((p) => p.userId === me.id).map((p) => p.position),
    nextPosition: loaded.nextPosition,
  });
  if (!turn.ok) {
    throw new ApiError(turn.reason);
  }

  // The place reserved for them is one of the story's, so it doesn't count against them.
  const place = { position: turn.position, placeLimit: MAX_PARTICIPANTS };
  const participantId = leaver?.id ?? newId();
  const author = { userId: me.id, participantId, acceptances: [...terms, ...copyright] };
  const writingAs = (name: string): Writer => ({ position: place.position, userId: me.id, name });
  if ("leaver" in named) {
    return {
      state: turn.state,
      text,
      author: {
        ...author,
        arrival: { kind: "rejoin", participantId, ...place },
        arrivingAs: writingAs(named.leaver.displayName),
      },
    };
  }

  const { newName } = named;
  const arrival: Arrival = {
    kind: "join",
    participant: { id: participantId, position: place.position, userId: me.id },
    displayName: newName,
    joinedAt: now,
    placeLimit: place.placeLimit,
  };
  const arrivingAs = writingAs(newName.displayName);

  return { state: turn.state, text, author: { ...author, arrival, newName, arrivingAs } };
}

// A first join accepts the copyright terms. Someone coming back needs to only when they hold no
// acceptance of the current ones for the story.
async function requireCopyrightTerms(
  c: AppContext,
  storyId: string,
  userId: string,
  leaver: ParticipantRow | undefined,
  join: JoinRequest,
  now: number,
): Promise<NewLegalDocumentAcceptance[]> {
  const held =
    leaver !== undefined &&
    (await missingStoryLegalDocumentAcceptances(c.env.DB, userId, storyId)).length === 0;
  if (held) {
    return [];
  }
  requireCurrentCopyrightTerms(join.copyrightTermsVersion);

  return [copyrightTermsLegalDocumentAcceptance(userId, storyId, now)];
}

async function requireFreeName(
  c: AppContext,
  deps: StoryDeps,
  { participants }: LoadedStory,
  me: UserRow,
  join: JoinRequest,
): Promise<NewDisplayName> {
  const wanted = requireDisplayName(me, join);
  if (join.displayName !== undefined) {
    await requireAllowedText(deps.contentFilter(c.env), "display_name", wanted.displayName);
  }
  if (participants.some((p) => p.displayNameKey === wanted.displayNameKey)) {
    throw new ApiError("name_taken");
  }

  return wanted;
}

// The passage as it will be stored, or the refusal of it.
async function requirePassage(c: AppContext, deps: StoryDeps, text: string): Promise<string> {
  const passage = validatePassage(text);
  if (!passage.ok) {
    throw new ApiError("invalid_passage");
  }
  await requireAllowedText(deps.contentFilter(c.env), "passage", passage.value);

  return passage.value;
}

// Keeps an old page from writing after a passage its writer has never seen: one added since they
// lost the turn, which they have reserved again somewhere else.
async function isNewestPassage(
  c: AppContext,
  storyId: string,
  lastPassageId: string | undefined,
): Promise<boolean> {
  if (lastPassageId === undefined) {
    throw new ApiError("bad_request");
  }

  return (await findNewestPassageId(c.env.DB, storyId)) === lastPassageId;
}

// False when nothing was written, because the story moved on.
async function savePassage(
  c: AppContext,
  { story, state }: LoadedStory,
  next: TurnState,
  passage: AppendPassageInput["passage"],
  { participantId, acceptances, arrival }: Author,
): Promise<boolean> {
  try {
    return await appendPassage(c.env.DB, {
      storyId: story.id,
      loadedVersion: state.turnVersion,
      next,
      passage,
      participantId,
      ...(arrival !== undefined && { arrival }),
      legalDocumentAcceptances: acceptances,
    });
  } catch (error) {
    // A unique index refuses a second passage under one request ID. Asking for it avoids depending
    // on the wording of the driver's error.
    const { id, authorId, requestId } = passage;
    const sent =
      typeof requestId === "string" ? await findSentRequest(c.env.DB, authorId, requestId) : null;
    if (sent === null) {
      throw error;
    }

    // Under this passage's own ID, the write landed and only its answer was lost.
    return sent.passageId === id;
  }
}

function answerSent(c: AppContext, storyId: string, response: CreatePassageResponse): Response {
  c.header("Location", `/api/stories/${storyId}/passages/${response.passageId}`);

  return c.json(response, 201);
}

// The answer to a send that has landed already, or null when it hasn't.
async function answerRepeatedSend(
  c: AppContext,
  storyId: string,
  me: UserRow | null,
  body: CreatePassageRequest,
): Promise<Response | null> {
  if (body.requestId === undefined || me === null) {
    return null;
  }
  const sent = await findSentRequest(c.env.DB, me.id, body.requestId);
  if (sent === null) {
    return null;
  }
  // The ID was given to the start of a story, or to a passage of another one.
  if (sent.seq === 1 || sent.storyId !== storyId) {
    throw new ApiError("bad_request");
  }
  // The send that landed may have failed before it told the room. Telling it twice does no harm,
  // unlike a second push.
  const story = await loadStory(c.env.DB, storyId);
  if (story !== null) {
    notifyRoom(c, storyId, story.state);
  }

  return answerSent(c, storyId, {
    passageId: sent.passageId,
    ...(body.join !== undefined && {
      participantId: sent.participantId,
      ...(await storiesWithNameTakenOnRepeat(c, me.id, body.join, sent)),
    }),
  });
}
