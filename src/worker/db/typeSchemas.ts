import { z } from "zod";

import { useDisplayNameInSchema } from "../../shared/api";
import type { TurnState } from "../../shared/turnOrder";
import {
  databaseColumnRowSchema,
  foreignKeyRowSchema,
  indexRowSchema,
  lastPassageRowSchema,
  myStoryRowSchema,
  openingRowSchema,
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
  /**
   * One past the highest position anyone has held, a leaver's and a reserved one included, so a new
   * one never collides.
   */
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

/** A story as someone who is not in it is shown it: no passage after the opening. */
const storyOutlineSchema = z.object({
  loaded: loadedStorySchema,
  opening: openingRowSchema,
  lastPassage: lastPassageRowSchema,
});
export type StoryOutline = z.infer<typeof storyOutlineSchema>;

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
  requestId: passagesTableSchema.shape.requestId.optional(),
  /** The creator's yes to the copyright terms, for this story. */
  legalDocumentAcceptance: newLegalDocumentAcceptanceSchema,
  /** Their yes to the terms of service, when it is sent with the start. */
  termsAcceptances: z.array(newLegalDocumentAcceptanceSchema).optional(),
});
export type CreateStoryInput = z.infer<typeof createStoryInputSchema>;

const saveTurnInputSchema = z.object({
  storyId: storiesTableSchema.shape.id,
  loadedVersion: z.number(),
  next: turnStateSchema,
  /** Who reserves the turn with this write, when it makes a reservation. */
  reserverUserId: storiesTableSchema.shape.reservedUserId.unwrap().optional(),
  /** The holder of the turn that starts with this write has started writing in it. */
  holderIsWriting: z.boolean().optional(),
  /** When given, the save also fails if the reserver's box has changed since this was loaded. */
  loadedEmptiedAt: storiesTableSchema.shape.reservedEmptiedAt.optional(),
});
export type SaveTurnInput = z.infer<typeof saveTurnInputSchema>;

const reservationBoxInputSchema = z.object({
  storyId: storiesTableSchema.shape.id,
  loadedVersion: z.number(),
  userId: storiesTableSchema.shape.reservedUserId.unwrap(),
  loadedEmptiedAt: storiesTableSchema.shape.reservedEmptiedAt,
  emptiedAt: storiesTableSchema.shape.reservedEmptiedAt,
});
export type ReservationBoxInput = z.infer<typeof reservationBoxInputSchema>;

/** What a turn is saved for must have been written: a participant in the story, or a passage. */
const turnUpdateSchema = saveTurnInputSchema.extend({
  requiredParticipantId: participantsTableSchema.shape.id.optional(),
  requiredPassageId: passagesTableSchema.shape.id.optional(),
});
export type TurnUpdate = z.infer<typeof turnUpdateSchema>;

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
  /** As in `addParticipant`. */
  placeLimit: z.number(),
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
  /** MAX_PARTICIPANTS, less the place that somebody else has reserved. */
  placeLimit: z.number(),
  participant: newParticipantSchema,
  displayName: newDisplayNameSchema,
  joinedAt: participantsTableSchema.shape.joinedAt,
  /** The joiner's yes to the copyright terms, for this story. */
  legalDocumentAcceptance: newLegalDocumentAcceptanceSchema,
  /** Their yes to the terms of service, when it is sent with the join. */
  termsAcceptances: z.array(newLegalDocumentAcceptanceSchema).optional(),
});
export type AddParticipantInput = z.infer<typeof addParticipantInputSchema>;

/** How someone who is not a writer of the story comes to be one with the passage they send. */
const arrivalSchema = z.union([
  addParticipantInputSchema
    .pick({ participant: true, displayName: true, joinedAt: true, placeLimit: true })
    .extend({ kind: z.literal("join") }),
  rejoinStoryInputSchema
    .pick({ participantId: true, position: true, placeLimit: true })
    .extend({ kind: z.literal("rejoin") }),
]);
export type Arrival = z.infer<typeof arrivalSchema>;

const appendPassageInputSchema = z.object({
  storyId: storiesTableSchema.shape.id,
  loadedVersion: z.number(),
  next: turnStateSchema,
  passage: passagesTableSchema
    .pick({ id: true, authorId: true, text: true, createdAt: true })
    .extend({
      startsParagraph: z.boolean(),
      requestId: passagesTableSchema.shape.requestId.optional(),
    }),
  /** The author's participant, which must be in the story for anything to be written. */
  participantId: participantsTableSchema.shape.id.optional(),
  /** The author's join or rejoin, written ahead of the passage. */
  arrival: arrivalSchema.optional(),
  /** What the author agreed to with this send. */
  legalDocumentAcceptances: z.array(newLegalDocumentAcceptanceSchema).optional(),
});
export type AppendPassageInput = z.infer<typeof appendPassageInputSchema>;

const newAccountUserSchema = usersTableSchema.pick({ id: true, createdAt: true }).extend({
  clerkUserId: usersTableSchema.shape.clerkUserId.unwrap(),
  clerkUserIdHash: deletedClerkUsersTableSchema.shape.clerkUserIdHash,
});
export type NewAccountUser = z.infer<typeof newAccountUserSchema>;

const newAnonymousUserSchema = usersTableSchema
  .pick({ id: true, createdAt: true })
  .extend({ browserTokenHash: usersTableSchema.shape.browserTokenHash.unwrap() });
export type NewAnonymousUser = z.infer<typeof newAnonymousUserSchema>;

const newPushSubscriptionSchema = pushSubscriptionsTableSchema
  .pick({
    endpoint: true,
    p256dh: true,
    auth: true,
    userId: true,
    createdAt: true,
  })
  /** Left out by a client that only knows turn notifications, and the stored value then stays. */
  .extend({ allStoryEvents: z.boolean().optional() });
export type NewPushSubscription = z.infer<typeof newPushSubscriptionSchema>;

const newStoreAppPushTokenSchema = storeAppPushTokensTableSchema
  .pick({
    token: true,
    userId: true,
    createdAt: true,
  })
  /** Left out by a client that only knows turn notifications, and the stored value then stays. */
  .extend({ allStoryEvents: z.boolean().optional() });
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
