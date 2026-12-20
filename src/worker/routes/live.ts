import { Hono } from "hono";

import { requireTrustedOrigin } from "../http/http";
import { upgradeRequestForRoom } from "../http/live";
import { parseStoryId, requireParticipant, requireStory } from "../stories/storyRequest";
import type { StoryDeps } from "./stories";

export function liveRoutes(deps: StoryDeps): Hono<{ Bindings: Env }> {
  const routes = new Hono<{ Bindings: Env }>();

  // Same checks as reading the story, so a socket never hears about a story its browser can't read.
  routes.get("/api/stories/:storyId/live", async (c) => {
    if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") {
      return c.text("Expected a WebSocket upgrade", 426);
    }
    requireTrustedOrigin(c);

    const storyId = parseStoryId(c.req.param("storyId"));
    const loaded = await requireStory(c, storyId);
    await requireParticipant(c, deps, loaded);

    return c.env.STORY_ROOM.getByName(storyId).fetch(upgradeRequestForRoom(c.req.raw));
  });

  return routes;
}
