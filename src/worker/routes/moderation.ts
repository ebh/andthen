import { Hono } from "hono";
import { createMiddleware } from "hono/factory";

import {
  reportsQuerySchema,
  type ReportsResponse,
  type UnauthorizedResponse,
} from "../../shared/moderationApi";
import { closeReport, listOpenReports } from "../db/reportRepo";
import { ApiError, parseQuery } from "../http/http";
import { isModerator } from "../moderation/moderator";

const requireModerator = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  const authorization = c.req.header("Authorization");
  if (!isModerator(c.env, authorization)) {
    const body: UnauthorizedResponse = { error: "unauthorized" };
    // A rejected credential is named as such, as RFC 6750 asks.
    c.header(
      "WWW-Authenticate",
      authorization === undefined ? "Bearer" : 'Bearer error="invalid_token"',
    );

    return c.json(body, 401);
  }

  await next();
  return undefined;
});

/**
 * The owner's routes, behind the moderation secret. None of them asks who the user is, and a user
 * route given the secret treats it as any other bad session token.
 */
export function moderationRoutes(): Hono<{ Bindings: Env }> {
  const routes = new Hono<{ Bindings: Env }>();

  routes.get("/api/reports", requireModerator, async (c) => {
    const { limit, cursor } = parseQuery(c, reportsQuerySchema);
    const page = await listOpenReports(c.env.DB, { limit, after: cursor ?? null });
    if (page === null) {
      throw new ApiError("bad_request");
    }
    const response: ReportsResponse = page;

    return c.json(response);
  });

  routes.post("/api/reports/:reportId/close", requireModerator, async (c) => {
    const reportId = c.req.param("reportId");
    done("close", reportId, await closeReport(c.env.DB, reportId));

    return c.body(null, 204);
  });

  return routes;
}

// One line for each action, with no story text. Throws `not_found` when the ID named nothing.
function done(action: string, id: string, found: boolean): void {
  console.log("Moderation", { action, id, outcome: found ? "done" : "not_found" });
  if (!found) {
    throw new ApiError("not_found");
  }
}
