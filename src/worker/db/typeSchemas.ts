import { z } from "zod";

import { useDisplayNameInSchema } from "../../shared/api";
import type { TurnState } from "../../shared/turnOrder";
import {
  databaseColumnRowSchema,
  foreignKeyRowSchema,
  indexRowSchema,
  myStoryRowSchema,
  participantRowSchema,
  reportDetailsRowSchema,
  passageRowSchema,
  storyPassageRowSchema,
  storyRowSchema,
  storyWriterRowSchema,
  tableSqlRowSchema,
} from "./rows";
import {
  blocksTableSchema,
  deletedClerkUsersTableSchema,
  deviceTokensTableSchema,
  handoversTableSchema,
  legalDocumentAcceptancesTableSchema,
  participantsTableSchema,
  passagesTableSchema,
  pushSubscriptionsTableSchema,
  reportsTableSchema,
  storeAppPushTokensTableSchema,
  storiesTableSchema,
  suggestionRequestsTableSchema,
  usersTableSchema,
} from "./tableSchemas";

// Types only: import these with `import type`. Nothing here is ever parsed.

const turnStateSchema = z.custom<TurnState>();

const loadedStorySchema = z.object({
  story: storyRowSchema,
  /** Everyone who ever joined, in turn order. A leaver keeps their row, and their place if they rejoin. */
  participants: z.array(participantRowSchema),
  /** The participants who have not left, in turn order. They hold the turn and fill the cap. */
  activeParticipants: z.array(participantRowSchema),
  /** One past the highest position anyone has held, a leaver's included, so a new one never collides. */
  nextPosition: z.number(),
  /** The stored turn state; `resolveTurn(state, now)` applies any expiry. */
  state: turnStateSchema,
});
export type LoadedStory = z.infer<typeof loadedStorySchema>;

/** A passage with the name its author has in the story. */
const namedPassageSchema = passageRowSchema.extend({
  authorName: participantRowSchema.shape.displayName,
});
export type NamedPassage = z.infer<typeof namedPassageSchema>;

/** A loaded story with its passages, oldest first. */
const loadedStoryWithPassagesSchema = z.object({
  loaded: loadedStorySchema,
  passages: z.array(namedPassageSchema),
});
export type LoadedStoryWithPassages = z.infer<typeof loadedStoryWithPassagesSchema>;

/** What the list of one user's stories is built from. */
const myStoryRowsSchema = z.object({
  stories: z.array(myStoryRowSchema),
  /** The writers of those stories who have not left, in turn order. */
  writers: z.array(storyWriterRowSchema),
  passages: z.array(storyPassageRowSchema),
});
export type MyStoryRows = z.infer<typeof myStoryRowsSchema>;

const newParticipantSchema = participantsTableSchema.pick({
  id: true,
  position: true,
  userId: true,
});
export type NewParticipant = z.infer<typeof newParticipantSchema>;

/** A name for a user, and where else than in the story at hand, if there is one, they use it. */
const newDisplayNameSchema = z.object({
  displayName: participantsTableSchema.shape.displayName.unwrap(),
  displayNameKey: participantsTableSchema.shape.displayNameKey.unwrap(),
  useDisplayNameIn: useDisplayNameInSchema,
});
export type NewDisplayName = z.infer<typeof newDisplayNameSchema>;

const newLegalDocumentAcceptanceSchema = legalDocumentAcceptancesTableSchema.pick({
  id: true,
  userId: true,
  legalDocumentId: true,
  version: true,
  storyId: true,
  acceptedAt: true,
});
export type NewLegalDocumentAcceptance = z.infer<typeof newLegalDocumentAcceptanceSchema>;

const createStoryInputSchema = z.object({
  storyId: storiesTableSchema.shape.id,
  now: z.number(),
  /** `newStoryState()`. */
  state: turnStateSchema,
  creator: newParticipantSchema,
  displayName: newDisplayNameSchema,
  opening: passagesTableSchema.pick({ id: true, text: true }),
  /** The creator's yes to the copyright terms, for this story. */
  legalDocumentAcceptance: newLegalDocumentAcceptanceSchema,
});
export type CreateStoryInput = z.infer<typeof createStoryInputSchema>;

const appendPassageInputSchema = z.object({
  storyId: storiesTableSchema.shape.id,
  loadedVersion: z.number(),
  next: turnStateSchema,
  passage: passagesTableSchema
    .pick({ id: true, authorId: true, text: true, createdAt: true })
    .extend({ startsParagraph: z.boolean() }),
});
export type AppendPassageInput = z.infer<typeof appendPassageInputSchema>;

const leaveStoryInputSchema = z.object({
  storyId: storiesTableSchema.shape.id,
  loadedVersion: z.number(),
  next: turnStateSchema,
  participantId: participantsTableSchema.shape.id,
  leftAt: participantsTableSchema.shape.leftAt.unwrap(),
  /** Who takes over the leaver's last read passage when it is further on than theirs. */
  carryLastReadToId: participantsTableSchema.shape.id.nullable(),
});
export type LeaveStoryInput = z.infer<typeof leaveStoryInputSchema>;

const rejoinStoryInputSchema = z.object({
  storyId: storiesTableSchema.shape.id,
  loadedVersion: z.number(),
  next: turnStateSchema,
  participantId: participantsTableSchema.shape.id,
  /** The place at the end of the turn order: `LoadedStory.nextPosition`. */
  position: participantsTableSchema.shape.position,
  /** Null when the rejoiner already has one of the current copyright terms for this story. */
  legalDocumentAcceptance: newLegalDocumentAcceptanceSchema.nullable(),
});
export type RejoinStoryInput = z.infer<typeof rejoinStoryInputSchema>;

const addParticipantInputSchema = z.object({
  storyId: storiesTableSchema.shape.id,
  loadedVersion: z.number(),
  next: turnStateSchema,
  participant: newParticipantSchema,
  displayName: newDisplayNameSchema,
  joinedAt: participantsTableSchema.shape.joinedAt,
  /** The joiner's yes to the copyright terms, for this story. */
  legalDocumentAcceptance: newLegalDocumentAcceptanceSchema,
});
export type AddParticipantInput = z.infer<typeof addParticipantInputSchema>;

const newAccountUserSchema = usersTableSchema.pick({ id: true, createdAt: true }).extend({
  clerkUserId: usersTableSchema.shape.clerkUserId.unwrap(),
  clerkUserIdHash: deletedClerkUsersTableSchema.shape.clerkUserIdHash,
});
export type NewAccountUser = z.infer<typeof newAccountUserSchema>;

const newAnonymousUserSchema = usersTableSchema
  .pick({ id: true, createdAt: true })
  .extend({ browserTokenHash: usersTableSchema.shape.browserTokenHash.unwrap() });
export type NewAnonymousUser = z.infer<typeof newAnonymousUserSchema>;

const newPushSubscriptionSchema = pushSubscriptionsTableSchema.pick({
  endpoint: true,
  p256dh: true,
  auth: true,
  userId: true,
  createdAt: true,
});
export type NewPushSubscription = z.infer<typeof newPushSubscriptionSchema>;

const newStoreAppPushTokenSchema = storeAppPushTokensTableSchema.pick({
  token: true,
  userId: true,
  createdAt: true,
});
export type NewStoreAppPushToken = z.infer<typeof newStoreAppPushTokenSchema>;

const newBlockSchema = blocksTableSchema.pick({
  id: true,
  userId: true,
  blockedUserId: true,
  createdAt: true,
});
export type NewBlock = z.infer<typeof newBlockSchema>;

const createdBlockSchema = z.object({
  /** The block's ID: the existing block's when the pair was already blocked. */
  id: blocksTableSchema.shape.id,
  created: z.boolean(),
});
export type CreatedBlock = z.infer<typeof createdBlockSchema>;

const suggestionReservationSchema = suggestionRequestsTableSchema
  .pick({ id: true, participantId: true })
  .extend({
    now: z.number(),
    /** A request counts against the limit while it is newer than `now - windowMs`. */
    windowMs: z.number(),
    limit: z.number(),
  });
export type SuggestionReservation = z.infer<typeof suggestionReservationSchema>;

/** What the generated database reference is rendered from: flat rows read from the database. */
const databaseDocInputSchema = z.object({
  columns: z.array(databaseColumnRowSchema),
  foreignKeys: z.array(foreignKeyRowSchema),
  indexes: z.array(indexRowSchema),
  tableSql: z.array(tableSqlRowSchema),
});
export type DatabaseDocInput = z.infer<typeof databaseDocInputSchema>;

const newReportSchema = reportsTableSchema
  .pick({ id: true, reporterId: true, storyId: true, reason: true, createdAt: true })
  .extend({ passageId: passagesTableSchema.shape.id });
export type NewReport = z.infer<typeof newReportSchema>;

const newSuggestionReportSchema = reportsTableSchema
  .pick({ id: true, reporterId: true, storyId: true, reason: true, createdAt: true })
  .extend({
    suggestionText: reportsTableSchema.shape.suggestionText.unwrap(),
    windowMs: z.number(),
    /** The most reports of suggestions the user may make from the story in the window. */
    limit: z.number(),
  });
export type NewSuggestionReport = z.infer<typeof newSuggestionReportSchema>;

const createdReportSchema = z.object({
  /** The report's ID: the existing report's when the passage was already reported. */
  id: reportsTableSchema.shape.id,
  created: z.boolean(),
});
export type CreatedReport = z.infer<typeof createdReportSchema>;

const reportsPageQuerySchema = z.object({
  limit: z.number(),
  /** The last report of the previous page; null for the first page. */
  after: z.string().nullable(),
});
export type ReportsPageQuery = z.infer<typeof reportsPageQuerySchema>;

const reportsPageSchema = z.object({
  reports: z.array(reportDetailsRowSchema),
  /** Null on the last page. */
  nextCursor: z.string().nullable(),
});
export type ReportsPage = z.infer<typeof reportsPageSchema>;

const deletedClerkUserSchema = deletedClerkUsersTableSchema.pick({
  clerkUserIdHash: true,
  deletedOn: true,
});
export type DeletedClerkUser = z.infer<typeof deletedClerkUserSchema>;

const erasureSchema = z.object({
  userId: usersTableSchema.shape.id,
  now: z.number(),
  /** Null for a user with no account. */
  deletedClerkUser: deletedClerkUserSchema.nullable(),
});
export type Erasure = z.infer<typeof erasureSchema>;

/** A handover as the browser asks for it. */
const newHandoverSchema = handoversTableSchema.pick({
  secretHash: true,
  type: true,
  challenge: true,
  userId: true,
  storyId: true,
  browserTokenHash: true,
  unsentPassage: true,
  createdAt: true,
  expiresAt: true,
});
export type NewHandover = z.infer<typeof newHandoverSchema>;

const attachmentSchema = z.object({
  /** The anonymous user this device's token names. */
  userId: usersTableSchema.shape.id,
  clerkUserId: usersTableSchema.shape.clerkUserId.unwrap(),
  clerkUserIdHash: deletedClerkUsersTableSchema.shape.clerkUserIdHash,
  /** The token of the device that signed in, which uses its session from now on. */
  deviceTokenHash: deviceTokensTableSchema.shape.tokenHash,
  now: z.number(),
});
export type Attachment = z.infer<typeof attachmentSchema>;

/** The handover that a merge carries out. */
const mergeHandoverSchema = z.object({
  secretHash: handoversTableSchema.shape.secretHash,
  type: handoversTableSchema.shape.type,
  /** The app that uses it. */
  appTokenHash: deviceTokensTableSchema.shape.tokenHash,
  /** Whether the surviving user is found by `appTokenHash`, not by a session token. */
  appIsDevice: z.boolean(),
});

/**
 * Why two users merge, which decides whose devices keep working.
 *
 * - `sign_in`: the device of `deviceTokenHash` signed in, so its user folds into the account user.
 * - `handover`: the browser's user folds into the app's user, which had stories or an account.
 * - `empty_app`: the app's user has nothing, and folds into the browser's user.
 */
const mergeReasonSchema = z.union([
  z.object({
    type: z.literal("sign_in"),
    deviceTokenHash: deviceTokensTableSchema.shape.tokenHash,
    now: z.number(),
  }),
  z.object({
    type: z.literal("handover"),
    handover: mergeHandoverSchema.extend({
      browserTokenHash: handoversTableSchema.shape.browserTokenHash,
    }),
    now: z.number(),
  }),
  z.object({ type: z.literal("empty_app"), handover: mergeHandoverSchema, now: z.number() }),
]);
export type MergeReason = z.infer<typeof mergeReasonSchema>;

/** The app that takes over a browser's user with nothing of its own to fold in. */
const appLinkSchema = mergeHandoverSchema
  .omit({ appIsDevice: true })
  .extend({ userId: usersTableSchema.shape.id, now: z.number() });
export type AppLink = z.infer<typeof appLinkSchema>;

/** A test to add to a statement's WHERE, and what its question marks stand for, in order. */
const conditionSchema = z.object({
  sql: z.string(),
  values: z.array(z.union([z.string(), z.number(), z.null()])),
});
export type Condition = z.infer<typeof conditionSchema>;
