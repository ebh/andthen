import { Hono } from "hono";

import { webSha256 } from "../../shared/pushSubscriptionId";
import { storeAppPushTokenIdSchema, storeAppPushTokenRequestSchema } from "../../shared/api";
import { storeAppPushTokenIdOf } from "../../shared/storeAppPushTokenId";
import {
  deleteStoreAppPushToken,
  deleteStoreAppPushTokenByToken,
  loadStoreAppPushTokens,
  saveStoreAppPushToken,
} from "../db/storeAppPushTokenRepo";
import { ApiError, parseJsonBody, type AppContext } from "../http/http";
import { resolveMe, type MeDeps } from "../http/me";

export type StoreAppPushTokenDeps = MeDeps;

export function storeAppPushTokenRoutes(deps: StoreAppPushTokenDeps): Hono<{ Bindings: Env }> {
  const routes = new Hono<{ Bindings: Env }>();

  // The token belongs to whoever sends it now, because holding it proves the request comes from
  // that install. A request with no user is answered as for a save but its token is dropped, so a
  // session that ended elsewhere stops pushing on the next load. The client must wait for its
  // session to load before it sends this.
  routes.put("/api/store-app-push-tokens/:storeAppPushTokenId", async (c) => {
    const body = await parseJsonBody(c, storeAppPushTokenRequestSchema);
    if (
      c.req.param("storeAppPushTokenId") !== (await storeAppPushTokenIdOf(body.token, webSha256))
    ) {
      throw new ApiError("bad_request");
    }

    const me = await resolveMe(c, deps);
    if (me === null) {
      await deleteStoreAppPushTokenByToken(c.env.DB, body.token);

      return c.body(null, 204);
    }

    await saveStoreAppPushToken(c.env.DB, {
      token: body.token,
      userId: me.id,
      createdAt: deps.now(),
      allStoryEvents: body.allStoryEvents,
    });

    return c.body(null, 204);
  });

  // Removing what isn't there is not an error, so a client can switch off without checking first.
  routes.delete("/api/store-app-push-tokens/:storeAppPushTokenId", async (c) => {
    const storeAppPushTokenId = parseStoreAppPushTokenId(c);
    const me = await resolveMe(c, deps);
    if (me !== null) {
      const owned = await loadStoreAppPushTokens(c.env.DB, me.id);
      const ids = await Promise.all(
        owned.map((row) => storeAppPushTokenIdOf(row.token, webSha256)),
      );
      const token = owned[ids.indexOf(storeAppPushTokenId)]?.token;
      if (token !== undefined) {
        await deleteStoreAppPushToken(c.env.DB, me.id, token);
      }
    }

    return c.body(null, 204);
  });

  return routes;
}

// An ID that can't be an store app push token ID is an unknown token.
function parseStoreAppPushTokenId(c: AppContext): string {
  const parsed = storeAppPushTokenIdSchema.safeParse(c.req.param("storeAppPushTokenId"));
  if (!parsed.success) {
    throw new ApiError("not_found");
  }

  return parsed.data;
}
