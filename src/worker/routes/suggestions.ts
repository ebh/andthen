import { Hono } from "hono";

import type { SuggestionsResponse } from "../../shared/api";
import { resolveTurn } from "../../shared/turnOrder";
import { SUGGESTION_LIMIT, SUGGESTION_WINDOW_MS } from "../config";
import { releaseSuggestion, reserveSuggestion } from "../db/suggestionRepo";
import { loadStoryWithPassages, type Db } from "../db/storyRepo";
import { ApiError } from "../http/http";
import { newId } from "../ids";
import { allowedSuggestions } from "../stories/allowedText";
import { requireSuggestionConsent } from "../stories/suggestionConsent";
import { requireNotSuspended } from "../stories/suspension";
import { parseStoryId, requireParticipant } from "../stories/storyRequest";
import { storyTextWithParagraphBreaks } from "../suggestions/prompt";
import { askProvider, failureRefundsQuotaSlot } from "../suggestions/provider";
import type { StoryDeps } from "./stories";

export function suggestionRoutes(deps: StoryDeps): Hono<{ Bindings: Env }> {
  const routes = new Hono<{ Bindings: Env }>();

  // Reads the story and writes only the quota row: no text, no turn change, no version bump.
  routes.post("/api/stories/:storyId/suggestions", async (c) => {
    const storyId = parseStoryId(c.req.param("storyId"));
    const found = await loadStoryWithPassages(c.env.DB, storyId);
    if (found === null) {
      throw new ApiError("not_found");
    }
    await requireNotSuspended(c, deps);
    const me = await requireParticipant(c, deps, found.loaded);

    // The stored holder may have timed out; only the resolved turn says who holds it now.
    const now = deps.now();
    if (resolveTurn(found.loaded.state, now).state.currentPosition !== me.position) {
      throw new ApiError("not_your_turn");
    }

    await requireSuggestionConsent(c, deps);

    // Nothing to continue from when every passage was removed.
    const story = storyTextWithParagraphBreaks(found.passages);
    if (story === "") {
      throw new ApiError("ai_unavailable");
    }

    // Built before reserving, so a bad AI config fails the request without using up quota.
    const provider = deps.suggestionProvider(c.env);
    const filter = deps.contentFilter(c.env);
    const request = { id: newId(), participantId: me.id, now };
    const reserved = await reserveSuggestion(c.env.DB, {
      ...request,
      windowMs: SUGGESTION_WINDOW_MS,
      limit: SUGGESTION_LIMIT,
    });
    if (!reserved) {
      throw new ApiError("ai_rate_limited");
    }

    const result = await askProvider(provider, story);
    if (!result.ok) {
      if (failureRefundsQuotaSlot(result.failure)) {
        await releaseQuietly(c.env.DB, request.id);
      }
      throw new ApiError("ai_unavailable");
    }
    const suggestions = await allowedSuggestions(filter, result.suggestions);
    // The model answered and may have billed for it, so the slot stays taken.
    if (suggestions.length === 0) {
      throw new ApiError("ai_unavailable");
    }
    const response: SuggestionsResponse = { suggestions };

    return c.json(response);
  });

  return routes;
}

// If the refund itself fails the participant loses one slot for an hour; the 503 still goes out.
async function releaseQuietly(db: Db, id: string): Promise<void> {
  try {
    await releaseSuggestion(db, id);
  } catch (error) {
    console.error("Releasing a suggestion slot failed", error);
  }
}
