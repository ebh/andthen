// The API the owner of the service moderates through. The app has no use for it and imports nothing
// from here, so none of it is shipped to the app.
import { z } from "zod";

import { reportReasonSchema } from "./api.ts";

export const MODERATION_SECRET_MIN_LENGTH = 32;

/** The most reports one page holds, and how many it holds when the query doesn't say. */
export const REPORTS_PAGE_LIMIT = 100;

export const reportsQuerySchema = z.object({
  limit: z
    .string()
    .regex(/^[1-9]\d*$/u)
    .transform(Number)
    .pipe(z.number().max(REPORTS_PAGE_LIMIT))
    .default(REPORTS_PAGE_LIMIT),
  cursor: z.string().min(1).optional(),
});

const openReportColumnsSchema = z.object({
  id: z.string(),
  reason: reportReasonSchema,
  createdAt: z.number(),
  storyId: z.string(),
  reporterId: z.string(),
});

/** A report of a passage, or of a suggestion, whose text is as the reporter's app sent it. */
export const openReportSchema = z.union([
  openReportColumnsSchema.extend({
    passageId: z.string(),
    authorId: z.string(),
    passageCreatedAt: z.number(),
    text: z.string(),
  }),
  openReportColumnsSchema.extend({ suggestionText: z.string() }),
]);
export type OpenReport = z.infer<typeof openReportSchema>;

/** Open reports, oldest first. `nextCursor` is null on the last page. */
export const reportsResponseSchema = z.object({
  reports: z.array(openReportSchema),
  nextCursor: z.string().nullable(),
});
export type ReportsResponse = z.infer<typeof reportsResponseSchema>;

/** Who wrote the passage now. A sign-in moves a user's passages to another ID. */
export const removePassageResponseSchema = z.object({ authorId: z.string() });
export type RemovePassageResponse = z.infer<typeof removePassageResponseSchema>;

/** The body of a 409 to a restore: the passage's author deleted their data, so no text is left. */
export const authorDeletedResponseSchema = z.object({ error: z.literal("author_deleted") });
export type AuthorDeletedResponse = z.infer<typeof authorDeletedResponseSchema>;

/** The body of a 401: the request named no moderator. */
export const unauthorizedResponseSchema = z.object({ error: z.literal("unauthorized") });
export type UnauthorizedResponse = z.infer<typeof unauthorizedResponseSchema>;
