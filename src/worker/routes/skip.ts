import { Hono } from "hono";

import { skipRequestSchema } from "../../shared/api";
import { skip } from "../../shared/turnOrder";
import { saveTurn } from "../db/storyRepo";
import { ApiError, parseJsonBody } from "../http/http";
import { notifyRoom } from "../http/live";
import { parseStoryId, requireParticipant, requireStory } from "../stories/storyRequest";
import { queueStoryEvent } from "../push/turnPush";
import type { StoryDeps } from "./stories";

export function skipRoutes(deps: StoryDeps): Hono<{ Bindings: Env }> {
  const routes = new Hono<{ Bindings: Env }>();

  routes.post("/api/stories/:storyId/skip", async (c) => {
    const storyId = parseStoryId(c.req.param("storyId"));
    const body = await parseJsonBody(c, skipRequestSchema);
    const loaded = await requireStory(c, storyId);
    const me = await requireParticipant(c, deps, loaded);

    const now = deps.now();
    const result = skip(loaded.state, now, {
      skipperPosition: me.position,
      turnVersion: body.turnVersion,
    });
    if (!result.ok) {
      throw new ApiError(result.reason);
    }

    const saved = await saveTurn(c.env.DB, {
      storyId,
      loadedVersion: loaded.state.turnVersion,
      next: result.state,
    });
    if (!saved) {
      throw new ApiError("stale_turn");
    }

    notifyRoom(c, storyId, result.state);
    queueStoryEvent(c, {
      storyId,
      loaded,
      saved: result.state,
      actorUserId: me.userId,
      happened: { kind: "turnMoved" },
      now,
    });

    return c.body(null, 204);
  });

  return routes;
}
