import { Hono } from "hono";

import { createReportRequestSchema, type CreateReportResponse } from "../../shared/api";
import { createReport, findReportablePassage } from "../db/reportRepo";
import { ApiError, parseJsonBody } from "../http/http";
import type { MeDeps } from "../http/me";
import { newId } from "../ids";
import { emailReport, type ReportMailer } from "../moderation/reportMailer";
import { parseStoryId, requireParticipant, requireStory } from "../stories/storyRequest";

export interface ReportDeps extends MeDeps {
  /** Null when the environment can't send the email. */
  reportMailer: (env: object) => ReportMailer | null;
}

export function reportRoutes(deps: ReportDeps): Hono<{ Bindings: Env }> {
  const routes = new Hono<{ Bindings: Env }>();

  // Asks for no acceptance of the terms and no check of suspension: anyone in a story can say that
  // something in it breaks the rules.
  routes.post("/api/stories/:storyId/reports", async (c) => {
    const storyId = parseStoryId(c.req.param("storyId"));
    const body = await parseJsonBody(c, createReportRequestSchema);
    const loaded = await requireStory(c, storyId);
    const me = await requireParticipant(c, deps, loaded);
    const passage = await findReportablePassage(c.env.DB, storyId, body.passageId);
    if (passage === null) {
      throw new ApiError("not_found");
    }
    if (passage.authorId === me.userId) {
      throw new ApiError("bad_request");
    }

    const report = await createReport(c.env.DB, {
      id: newId(),
      reporterId: me.userId,
      storyId,
      passageId: body.passageId,
      reason: body.reason,
      createdAt: deps.now(),
    });
    if (report === null) {
      throw new ApiError("not_found");
    }

    // After the report is saved, so that a failed or slow send changes nothing for the reporter.
    if (report.created) {
      c.executionCtx.waitUntil(
        emailReport(c.env.DB, deps.reportMailer(c.env), {
          reportId: report.id,
          environment: c.env.ENVIRONMENT,
        }),
      );
    }

    const response: CreateReportResponse = { reportId: report.id };

    c.header("Location", `/api/stories/${storyId}/reports/${report.id}`);

    return c.json(response, report.created ? 201 : 200);
  });

  return routes;
}
