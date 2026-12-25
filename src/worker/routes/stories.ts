import { Hono } from "hono";

import {
  createStoryRequestSchema,
  myStoriesQuerySchema,
  type CreateStoryResponse,
  type MyStoriesResponse,
} from "../../shared/api";
import { newStoryState } from "../../shared/turnOrder";
import { validatePassage } from "../../shared/validation";
import { STORY_ID_ATTEMPTS } from "../config";
import type { ContentFilter } from "../contentFilter/contentFilter";
import {
  createStory,
  isHeldByAnotherUser,
  loadMyStories,
  loadStoryWithPassages,
  type Db,
} from "../db/storyRepo";
import type { CreateStoryInput, NewDisplayName } from "../db/typeSchemas";
import { ApiError, NotParticipantError, parseJsonBody, parseQuery } from "../http/http";
import { newId } from "../ids";
import { requireAllowedText } from "../stories/allowedText";
import { decodeStoryCursor } from "../stories/storyCursor";
import { resolveMe, type MeDeps } from "../http/me";
import type { PushSender } from "../push/push";
import {
  copyrightTermsLegalDocumentAcceptance,
  requireCurrentCopyrightTerms,
  requireTermsOfServiceLegalDocumentAcceptance,
} from "../stories/legalDocumentAcceptance";
import { buildStoryView, openingAndWriters } from "../stories/storyView";
import { requireNotSuspended } from "../stories/suspension";
import { summariseMyStories } from "../stories/storySummaries";
import { chooseDisplayNameFor, parseStoryId, requireParticipant } from "../stories/storyRequest";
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
    const user = await requireTermsOfServiceLegalDocumentAcceptance(c, deps);
    requireCurrentCopyrightTerms(body.copyrightTermsVersion);
    const displayName = chooseDisplayNameFor(user, body.displayName);
    const opening = validatePassage(body.opening);
    if (!opening.ok) {
      throw new ApiError("invalid_passage");
    }
    const filter = deps.contentFilter(c.env);
    await requireAllowedText(filter, "opening", opening.value);
    if (displayName !== null) {
      await requireAllowedText(filter, "display_name", displayName.displayName);
    }
    await requireFreeDisplayName(c.env.DB, displayName, user.id);

    const now = deps.now();
    const creator = { id: newId(), position: 0, userId: user.id };

    const newStory = (id: string): CreateStoryInput => ({
      storyId: id,
      now,
      state: newStoryState(),
      creator,
      displayName,
      opening: { id: newId(), text: opening.value },
      legalDocumentAcceptance: copyrightTermsLegalDocumentAcceptance(user.id, id, now),
    });
    const storyId = await createUnderFreeId(c.env.DB, deps.newStoryId, STORY_ID_ATTEMPTS, newStory);
    if (storyId === null) {
      // The creator was suspended, or deleted their data, since they were read. A deleted user has
      // no legal document acceptance left.
      await requireNotSuspended(c, deps);
      throw new ApiError("legal_document_acceptance_missing");
    }
    const response: CreateStoryResponse = { storyId };

    c.header("Location", `/api/stories/${storyId}`);

    return c.json(response, 201);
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
    const found = await loadStoryWithPassages(c.env.DB, storyId);
    if (found === null) {
      throw new ApiError("not_found");
    }
    const me = await requireParticipant(
      c,
      deps,
      found.loaded,
      () => new NotParticipantError(openingAndWriters(found)),
    );

    return c.json(buildStoryView(found.loaded, found.passages, me, deps.now()));
  });

  return routes;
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
  if (result === "name_taken") {
    throw new ApiError("name_taken");
  }
  if (result === "refused") {
    return null;
  }

  return createUnderFreeId(db, newStoryId, attemptsLeft - 1, input);
}

// The friendly path; the write itself still refuses a name that another request took in between.
async function requireFreeDisplayName(
  db: Db,
  displayName: NewDisplayName | null,
  userId: string | null,
): Promise<void> {
  if (await isHeldByAnotherUser(db, displayName, userId)) {
    throw new ApiError("name_taken");
  }
}
