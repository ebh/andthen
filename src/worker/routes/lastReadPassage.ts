import { Hono } from "hono";

import { saveLastReadPassageRequestSchema } from "../../shared/api";
import { saveLastReadPassage } from "../db/storyRepo";
import { ApiError, parseJsonBody } from "../http/http";
import type { MeDeps } from "../http/me";
import { parseStoryId, requireParticipant, requireStory } from "../stories/storyRequest";

export function lastReadPassageRoutes(deps: MeDeps): Hono<{ Bindings: Env }> {
  const routes = new Hono<{ Bindings: Env }>();

  // Private to the caller, so the story's live sockets are not told.
  routes.put("/api/stories/:storyId/last-read-passage", async (c) => {
    const storyId = parseStoryId(c.req.param("storyId"));
    const { passageId } = await parseJsonBody(c, saveLastReadPassageRequestSchema);
    const loaded = await requireStory(c, storyId);
    const me = await requireParticipant(c, deps, loaded);

    if (!(await saveLastReadPassage(c.env.DB, storyId, me.id, passageId))) {
      throw new ApiError("not_found");
    }

    return c.body(null, 204);
  });

  return routes;
}
