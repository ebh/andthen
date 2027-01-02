import { Hono } from "hono";

import { requireTrustedOrigin } from "../http/http";
import { upgradeRequestForRoom } from "../http/live";
import { findParticipant, parseStoryId, requireStory } from "../stories/storyRequest";
import type { StoryDeps } from "./stories";

export function liveRoutes(deps: StoryDeps): Hono<{ Bindings: Env }> {
  const routes = new Hono<{ Bindings: Env }>();

  // Anyone with the story's link may listen: a message carries only the turn version. The room
  // limits how many sockets it holds for people who are not in the story.
  routes.get("/api/stories/:storyId/live", async (c) => {
    if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") {
      return c.text("Expected a WebSocket upgrade", 426);
    }
    requireTrustedOrigin(c);

    const storyId = parseStoryId(c.req.param("storyId"));
    const loaded = await requireStory(c, storyId);
    const me = await findParticipant(c, deps, loaded);
    const isParticipant = me !== undefined && me.leftAt === null;

    return c.env.STORY_ROOM.getByName(storyId).fetch(
      upgradeRequestForRoom(c.req.raw, { isParticipant }),
    );
  });

  return routes;
}
