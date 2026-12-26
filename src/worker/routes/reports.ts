import { Hono } from "hono";

import { createReportRequestSchema, type CreateReportResponse } from "../../shared/api";
import { validatePassage } from "../../shared/validation";
import { SUGGESTION_REPORT_LIMIT, SUGGESTION_REPORT_WINDOW_MS } from "../config";
import { createReport, createSuggestionReport, findReportablePassage } from "../db/reportRepo";
import type { Db } from "../db/storyRepo";
import type { CreatedReport, NewReport } from "../db/typeSchemas";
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
    const about = { id: newId(), reporterId: me.userId, storyId, reason: body.reason };
    const input = { ...about, createdAt: deps.now() };

    const report =
      body.passageId === undefined
        ? await reportSuggestion(c.env.DB, input, body.suggestionText)
        : await reportPassage(c.env.DB, input, body.passageId);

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

type ReportInput = Omit<NewReport, "passageId">;

async function reportPassage(
  db: Db,
  input: ReportInput,
  passageId: string,
): Promise<CreatedReport> {
  const passage = await findReportablePassage(db, input.storyId, passageId);
  if (passage === null) {
    throw new ApiError("not_found");
  }
  if (passage.authorId === input.reporterId) {
    throw new ApiError("bad_request");
  }

  const report = await createReport(db, { ...input, passageId });
  if (report === null) {
    throw new ApiError("not_found");
  }

  return report;
}

// Each is a report of its own: without a stored suggestion there is nothing to tell a repeat by.
async function reportSuggestion(db: Db, input: ReportInput, sent: string): Promise<CreatedReport> {
  // A suggestion is cut to a passage's length before it is sent, so anything longer is not one.
  const text = validatePassage(sent);
  if (!text.ok) {
    throw new ApiError("bad_request");
  }

  const saved = await createSuggestionReport(db, {
    ...input,
    suggestionText: text.value,
    windowMs: SUGGESTION_REPORT_WINDOW_MS,
    limit: SUGGESTION_REPORT_LIMIT,
  });
  if (!saved) {
    throw new ApiError("too_many_reports");
  }

  return { id: input.id, created: true };
}
