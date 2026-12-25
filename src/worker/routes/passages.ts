import { Hono } from "hono";

import { createPassageRequestSchema, type CreatePassageResponse } from "../../shared/api";
import { afterContribution } from "../../shared/turnOrder";
import { validatePassage } from "../../shared/validation";
import { appendPassage } from "../db/storyRepo";
import { ApiError, parseJsonBody } from "../http/http";
import { newId } from "../ids";
import { notifyRoom } from "../http/live";
import { requireAllowedText } from "../stories/allowedText";
import { requireTermsOfServiceLegalDocumentAcceptanceOf } from "../stories/legalDocumentAcceptance";
import { parseStoryId, requireParticipant, requireStory } from "../stories/storyRequest";
import { notifyTurnHolder } from "../push/turnPush";
import { requireNotSuspended } from "../stories/suspension";
import type { StoryDeps } from "./stories";

export function passageRoutes(deps: StoryDeps): Hono<{ Bindings: Env }> {
  const routes = new Hono<{ Bindings: Env }>();

  routes.post("/api/stories/:storyId/passages", async (c) => {
    const storyId = parseStoryId(c.req.param("storyId"));
    const body = await parseJsonBody(c, createPassageRequestSchema);
    const loaded = await requireStory(c, storyId);
    await requireNotSuspended(c, deps);
    const me = await requireParticipant(c, deps, loaded);
    await requireTermsOfServiceLegalDocumentAcceptanceOf(c.env.DB, me.userId);
    const passage = validatePassage(body.text);
    if (!passage.ok) {
      throw new ApiError("invalid_passage");
    }
    await requireAllowedText(deps.contentFilter(c.env), "passage", passage.value);

    const now = deps.now();
    const result = afterContribution(loaded.state, now, {
      contributorPosition: me.position,
      turnVersion: body.turnVersion,
    });
    if (!result.ok) {
      throw new ApiError(result.reason);
    }

    const passageId = newId();
    const saved = await appendPassage(c.env.DB, {
      storyId,
      loadedVersion: loaded.state.turnVersion,
      next: result.state,
      passage: {
        id: passageId,
        authorId: me.userId,
        text: passage.value,
        startsParagraph: body.startsParagraph,
        createdAt: now,
      },
    });
    if (!saved) {
      // The author may have been suspended since they were read.
      await requireNotSuspended(c, deps);
      throw new ApiError("stale_turn");
    }

    notifyRoom(c, storyId, result.state);
    notifyTurnHolder(c, deps.pushSender, {
      storyId,
      loaded,
      saved: result.state,
      requesterUserId: me.userId,
      now,
    });

    const response: CreatePassageResponse = { passageId };

    c.header("Location", `/api/stories/${storyId}/passages/${passageId}`);

    return c.json(response, 201);
  });

  return routes;
}
