/**
 * What release 1.0.0 of the iPhone app makes of a story, of the list of stories and of a story it
 * is not in: a copy of its
 * schemas, never to be edited. That app stays in use, so a test that a newer Worker still serves it
 * can't read the answer with the schemas in `api.ts`, which change.
 */
import { z } from "zod";

const idSchema = z.string().min(1);
const timestampSchema = z.number().int().nonnegative();
const turnVersionSchema = z.number().int().nonnegative();

export const release1StoryViewSchema = z.object({
  passages: z.array(
    z.object({
      id: idSchema,
      authorId: idSchema,
      authorName: z.string(),
      text: z.string(),
      startsParagraph: z.boolean(),
      createdAt: timestampSchema,
      removed: z.boolean().optional(),
      authorDeleted: z.boolean().optional(),
    }),
  ),
  participants: z.array(z.object({ id: idSchema, userId: idSchema, displayName: z.string() })),
  turn: z.union([
    z.object({ holderId: idSchema, endsAt: timestampSchema, version: turnVersionSchema }),
    z.object({ holderId: z.null(), endsAt: z.null(), version: turnVersionSchema }),
  ]),
  me: idSchema,
  lastReadPassageId: idSchema.nullable().default(null),
});

export const release1MyStoriesResponseSchema = z.object({
  stories: z.array(
    z.object({
      id: z.string(),
      opening: z.string(),
      openingAuthorId: idSchema.optional(),
      openingIsMine: z.boolean().optional(),
      openingRemoved: z.boolean().optional(),
      holderName: z.string().nullable(),
      isMyTurn: z.boolean(),
      endsAt: timestampSchema.nullable(),
      writerCount: z.number().int().positive(),
    }),
  ),
  nextCursor: z.string().nullable(),
});

const release1LegalDocumentVersionSchema = z.object({
  legalDocumentId: z.string(),
  version: z.number().int().positive(),
});

export const release1LeftStoryErrorBodySchema = z.object({
  error: z.literal("left_story"),
  participantId: idSchema.optional(),
  displayName: z.string(),
  opening: z.string(),
  openingAuthorId: idSchema.optional(),
  openingIsMine: z.boolean().optional(),
  openingRemoved: z.boolean().optional(),
  suspended: z.boolean().optional(),
  missingLegalDocumentAcceptances: z.array(release1LegalDocumentVersionSchema).optional(),
});

export const release1NotParticipantErrorBodySchema = z.object({
  error: z.literal("not_participant"),
  opening: z.string(),
  openingAuthorId: idSchema,
  openingRemoved: z.boolean().optional(),
  writerNames: z.array(z.string()),
});

/** Of its error bodies, the two a refused text can match, in the order that app tries them. */
export const release1TextRefusalSchema = z.union([
  z.object({
    error: z.literal("text_not_allowed"),
    field: z.enum(["opening", "displayName"]),
  }),
  z.object({ error: z.literal("text_not_allowed") }),
]);
