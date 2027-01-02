import { Hono } from "hono";

import {
  createStoryRequestSchema,
  myStoriesQuerySchema,
  type CreateStoryRequest,
  type CreateStoryResponse,
  type MyStoriesResponse,
} from "../../shared/api";
import { newStoryState } from "../../shared/turnOrder";
import { validatePassage } from "../../shared/validation";
import { STORY_ID_ATTEMPTS } from "../config";
import type { ContentFilter } from "../contentFilter/contentFilter";
import {
  createStory,
  findSentRequest,
  loadMyStories,
  loadStoryOutline,
  loadStoryWithPassages,
  type Db,
} from "../db/storyRepo";
import type { UserRow } from "../db/rows";
import type { CreateStoryInput } from "../db/typeSchemas";
import { ApiError, parseJsonBody, parseQuery, type AppContext } from "../http/http";
import { newId } from "../ids";
import { requireAllowedText } from "../stories/allowedText";
import { decodeStoryCursor } from "../stories/storyCursor";
import { resolveMe, type MeDeps } from "../http/me";
import type { PushSender } from "../push/push";
import {
  copyrightTermsLegalDocumentAcceptance,
  requireCurrentCopyrightTerms,
  requireTermsOfServiceHeldOrSent,
} from "../stories/legalDocumentAcceptance";
import { buildStoryView } from "../stories/storyView";
import { requireNotSuspended } from "../stories/suspension";
import { summariseMyStories } from "../stories/storySummaries";
import {
  parseStoryId,
  requireDisplayName,
  requireUserInStory,
  storiesWithNameTaken,
  storiesWithNameTakenOnRepeat,
} from "../stories/storyRequest";
import type { SuggestionProvider } from "../suggestions/provider";

export interface StoryDeps extends MeDeps {
  /** A fresh story ID; called again after a collision. */
  newStoryId: () => string;
  /** The provider for this request's bindings; throws when the AI config is invalid. */
  suggestionProvider: (env: Env) => SuggestionProvider;
  /** The content filter for this request's bindings. */
  contentFilter: (env: Env) => ContentFilter;
  /** The sender for this request's bindings. */
  pushSender: (env: Env) => PushSender;
}

export function storyRoutes(deps: StoryDeps): Hono<{ Bindings: Env }> {
  const routes = new Hono<{ Bindings: Env }>();

  routes.post("/api/stories", async (c) => {
    const body = await parseJsonBody(c, createStoryRequestSchema);
    await requireNotSuspended(c, deps);
    // Never creates a user: one made by a request whose answer is lost would be lost with it.
    const user = await resolveMe(c, deps);
    if (user === null) {
      throw new ApiError("legal_document_acceptance_missing");
    }
    const repeated = await answerRepeatedStart(c, user, body);
    if (repeated !== null) {
      return repeated;
    }
    const now = deps.now();
    const terms = await requireTermsOfServiceHeldOrSent(
      c.env.DB,
      user.id,
      body.termsOfServiceVersion,
      now,
    );
    requireCurrentCopyrightTerms(body.copyrightTermsVersion);
    const displayName = requireDisplayName(user, body);
    const opening = validatePassage(body.opening);
    if (!opening.ok) {
      throw new ApiError("invalid_passage");
    }
    const filter = deps.contentFilter(c.env);
    await requireAllowedText(filter, "opening", opening.value);
    if (body.displayName !== undefined) {
      await requireAllowedText(filter, "display_name", displayName.displayName);
    }

    const creator = { id: newId(), position: 0, userId: user.id };

    const newStory = (id: string): CreateStoryInput => ({
      storyId: id,
      now,
      state: newStoryState(),
      creator,
      displayName,
      opening: { id: newId(), text: opening.value },
      requestId: body.requestId ?? null,
      legalDocumentAcceptance: copyrightTermsLegalDocumentAcceptance(user.id, id, now),
      termsAcceptances: terms,
    });
    let storyId: string | null;
    try {
      storyId = await createUnderFreeId(c.env.DB, deps.newStoryId, STORY_ID_ATTEMPTS, newStory);
    } catch (error) {
      // The same send can have landed since it was looked for, and then its ID is taken.
      const twin = await answerRepeatedStart(c, user, body);
      if (twin === null) {
        throw error;
      }

      return twin;
    }
    if (storyId === null) {
      // The creator was suspended, or deleted their data, since they were read. A deleted user has
      // no legal document acceptance left.
      await requireNotSuspended(c, deps);
      throw new ApiError("legal_document_acceptance_missing");
    }
    return answerStarted(c, storyId, await storiesWithNameTaken(c, user.id, displayName));
  });

  // Only reads: no cookie is issued or user created, and a browser without a user has no stories.
  routes.get("/api/stories", async (c) => {
    const query = parseQuery(c, myStoriesQuerySchema);
    const after = query.cursor === undefined ? null : decodeStoryCursor(query.cursor);
    if (query.cursor !== undefined && after === null) {
      throw new ApiError("bad_request");
    }

    const me = await resolveMe(c, deps);
    const response: MyStoriesResponse =
      me === null
        ? { stories: [], nextCursor: null }
        : summariseMyStories(me.id, await loadMyStories(c.env.DB, me.id), deps.now(), {
            limit: query.limit,
            after,
          });

    return c.json(response);
  });

  routes.get("/api/stories/:storyId", async (c) => {
    const storyId = parseStoryId(c.req.param("storyId"));
    // Refused from the outline, so that only someone in the story has its passages loaded.
    const outline = await loadStoryOutline(c.env.DB, storyId);
    if (outline === null) {
      throw new ApiError("not_found");
    }
    const user = await resolveMe(c, deps);
    await requireUserInStory(c, deps, user, outline.loaded, outline);
    const found = await loadStoryWithPassages(c.env.DB, storyId);
    if (found === null) {
      throw new ApiError("not_found");
    }
    // Asked again of this snapshot, so that someone who has just left gets no passages.
    const me = await requireUserInStory(c, deps, user, found.loaded);

    return c.json(buildStoryView(found.loaded, found.passages, me, deps.now()));
  });

  return routes;
}

function answerStarted(
  c: AppContext,
  storyId: string,
  names: Pick<CreateStoryResponse, "storiesWithNameTaken"> | null,
): Response {
  const response: CreateStoryResponse = { storyId, ...names };

  c.header("Location", `/api/stories/${storyId}`);

  return c.json(response, 201);
}

// The answer to a start that has landed already, or null when it hasn't. Asked before anything
// else is checked, so that what has changed since can't refuse what is done.
async function answerRepeatedStart(
  c: AppContext,
  user: UserRow,
  body: CreateStoryRequest,
): Promise<Response | null> {
  if (body.requestId === undefined) {
    return null;
  }
  const sent = await findSentRequest(c.env.DB, user.id, body.requestId);
  if (sent === null) {
    return null;
  }
  // The ID was given to a passage added to a story.
  if (sent.seq !== 1) {
    throw new ApiError("bad_request");
  }

  return answerStarted(c, sent.storyId, await storiesWithNameTakenOnRepeat(c, user.id, body, sent));
}

// Retries with a new ID on a collision, one attempt at a time.
async function createUnderFreeId(
  db: Db,
  newStoryId: () => string,
  attemptsLeft: number,
  input: (storyId: string) => CreateStoryInput,
): Promise<string | null> {
  if (attemptsLeft === 0) {
    throw new Error("No free story ID");
  }

  const storyId = newStoryId();
  const result = await createStory(db, input(storyId));
  if (result === "created") {
    return storyId;
  }
  if (result === "refused") {
    return null;
  }

  return createUnderFreeId(db, newStoryId, attemptsLeft - 1, input);
}
