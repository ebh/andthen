import { Hono } from "hono";

import {
  blockUserRequestSchema,
  type BlocksResponse,
  type BlockUserResponse,
} from "../../shared/api";
import { canBlock } from "../../shared/blocks";
import { createBlock, deleteBlock, listBlocks } from "../db/blockRepo";
import { findUserById } from "../db/userRepo";
import { ApiError, parseJsonBody } from "../http/http";
import { newId } from "../ids";
import { requireMe, resolveMe, type MeDeps } from "../http/me";

export function blockRoutes(deps: MeDeps): Hono<{ Bindings: Env }> {
  const routes = new Hono<{ Bindings: Env }>();

  // Only reads: a request with no user has no blocks.
  routes.get("/api/users/me/blocks", async (c) => {
    const me = await resolveMe(c, deps);
    const response: BlocksResponse = {
      blocks: me === null ? [] : await listBlocks(c.env.DB, me.id),
    };

    return c.json(response);
  });

  routes.post("/api/users/me/blocks", async (c) => {
    const body = await parseJsonBody(c, blockUserRequestSchema);
    const me = await requireMe(c, deps);
    if (!canBlock(me.id, body.blockedUserId)) {
      throw new ApiError("cannot_block_self");
    }
    if ((await findUserById(c.env.DB, body.blockedUserId)) === null) {
      throw new ApiError("not_found");
    }

    const block = await createBlock(c.env.DB, {
      id: newId(),
      userId: me.id,
      blockedUserId: body.blockedUserId,
      createdAt: deps.now(),
    });
    if (block === null) {
      throw new ApiError("not_found");
    }
    const { id: blockId, created } = block;
    const response: BlockUserResponse = { blockId };

    c.header("Location", `/api/users/me/blocks/${blockId}`);

    return c.json(response, created ? 201 : 200);
  });

  routes.delete("/api/users/me/blocks/:blockId", async (c) => {
    const me = await requireMe(c, deps);
    if (!(await deleteBlock(c.env.DB, c.req.param("blockId"), me.id))) {
      throw new ApiError("not_found");
    }

    return c.body(null, 204);
  });

  return routes;
}
