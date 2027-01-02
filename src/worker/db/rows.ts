import { z } from "zod";

import {
  blocksTableSchema,
  legalDocumentAcceptancesTableSchema,
  participantsTableSchema,
  passagesTableSchema,
  pushSubscriptionsTableSchema,
  reportsTableSchema,
  storeAppPushTokensTableSchema,
  storiesTableSchema,
  usersTableSchema,
} from "./tableSchemas";

// Column names are aliased to camelCase in the SQL, so a row parses straight into these shapes.

/** A waiting story has neither a holder nor a start time; a running one has both. */
export const storyRowSchema = z.intersection(
  storiesTableSchema.pick({
    id: true,
    createdAt: true,
    turnVersion: true,
    lastContributorPosition: true,
    reservedUserId: true,
    reservedPosition: true,
    reservedUntil: true,
    reservedEmptiedAt: true,
    writingTurnStartedAt: true,
  }),
  z.union([
    z.object({ currentPosition: z.null(), turnStartedAt: z.null() }),
    z.object({
      currentPosition: storiesTableSchema.shape.currentPosition.unwrap(),
      turnStartedAt: storiesTableSchema.shape.turnStartedAt.unwrap(),
    }),
  ]),
);
export type StoryRow = z.infer<typeof storyRowSchema>;

/**
 * A participant with the display name the story shows, or the words that stand in for a deleted
 * user's. Those take up no name, so their key is null.
 */
export const participantRowSchema = participantsTableSchema
  .pick({
    id: true,
    position: true,
    userId: true,
    leftAt: true,
    lastReadPassageId: true,
    displayNameKey: true,
  })
  .extend({ displayName: participantsTableSchema.shape.displayName.unwrap() });
export type ParticipantRow = z.infer<typeof participantRowSchema>;

// SQLite answers a test with 0 or 1.
const flagSchema = z.union([z.literal(0), z.literal(1)]).transform((flag) => flag === 1);

/** A passage as the story view shows it, without its author's name. */
export const passageRowSchema = passagesTableSchema
  .pick({ id: true, authorId: true, text: true, createdAt: true })
  .extend({
    startsParagraph: passagesTableSchema.shape.startsParagraph.transform((flag) => flag === 1),
    // The story view carries each mark only where it applies.
    removed: flagSchema.transform((removed) => (removed ? true : undefined)),
    authorDeleted: flagSchema.transform((deleted) => (deleted ? true : undefined)),
  });
export type PassageRow = z.infer<typeof passageRowSchema>;

/** A story the caller is in, with the position they hold in its turn order. */
export const myStoryRowSchema = z.intersection(
  storyRowSchema,
  z.object({ myPosition: participantsTableSchema.shape.position }),
);
export type MyStoryRow = z.infer<typeof myStoryRowSchema>;

/** One writer who has not left a story, for the list of a user's stories. */
export const storyWriterRowSchema = participantsTableSchema
  .pick({ storyId: true, position: true })
  .extend({ displayName: participantsTableSchema.shape.displayName.unwrap() });
export type StoryWriterRow = z.infer<typeof storyWriterRowSchema>;

/** A story's first passage and when its newest passage was written. */
export const storyPassageRowSchema = passagesTableSchema.pick({ storyId: true }).extend({
  opening: passagesTableSchema.shape.text,
  openingAuthorId: passagesTableSchema.shape.authorId,
  openingRemoved: flagSchema,
  latestAt: passagesTableSchema.shape.createdAt,
});
export type StoryPassageRow = z.infer<typeof storyPassageRowSchema>;

/** A story's first passage and who wrote it. */
export const openingRowSchema = passagesTableSchema
  .pick({ authorId: true, text: true })
  .extend({ removed: flagSchema });
export type OpeningRow = z.infer<typeof openingRowSchema>;

/** A story's opening, among those of several stories. */
export const storyOpeningRowSchema = openingRowSchema.extend({
  storyId: passagesTableSchema.shape.storyId,
});

/** The passage a user's send added, with their participant in its story. */
export const sentRequestRowSchema = passagesTableSchema.pick({ storyId: true, seq: true }).extend({
  passageId: passagesTableSchema.shape.id,
  participantId: participantsTableSchema.shape.id,
  displayNameKey: participantsTableSchema.shape.displayNameKey.unwrap(),
  /** 1 when that send was also their first join. */
  joinedWithIt: z.union([z.literal(0), z.literal(1)]),
});
export type SentRequestRow = z.infer<typeof sentRequestRowSchema>;

/** A story's newest passage, without its words. */
export const lastPassageRowSchema = passagesTableSchema.pick({ id: true, seq: true });
export type LastPassageRow = z.infer<typeof lastPassageRowSchema>;

/** A story a user has joined, with the name they have in it. */
export const nameInStoryRowSchema = participantsTableSchema
  .pick({ storyId: true, displayNameKey: true })
  .extend({
    displayName: participantsTableSchema.shape.displayName.unwrap(),
    turnVersion: storiesTableSchema.shape.turnVersion,
    opening: passagesTableSchema.shape.text,
    openingAuthorId: passagesTableSchema.shape.authorId,
    openingRemoved: flagSchema,
  });
export type NameInStoryRow = z.infer<typeof nameInStoryRowSchema>;

export const participantStoryIdRowSchema = participantsTableSchema.pick({ storyId: true });

/** A story whose turn a user has reserved. */
export const reservationRowSchema = z.object({
  storyId: storiesTableSchema.shape.id,
  userId: storiesTableSchema.shape.reservedUserId.unwrap(),
});
export type ReservationRow = z.infer<typeof reservationRowSchema>;

export const userRowSchema = usersTableSchema.pick({
  id: true,
  displayName: true,
  displayNameKey: true,
  suspendedAt: true,
  suggestionConsentAt: true,
});
export type UserRow = z.infer<typeof userRowSchema>;

/** One block a user holds, as the list of their blocks shows it. */
export const blockRowSchema = blocksTableSchema.pick({ id: true, blockedUserId: true });
export type BlockRow = z.infer<typeof blockRowSchema>;

/** Who blocks whom. */
export const blockPairRowSchema = blocksTableSchema.pick({ userId: true, blockedUserId: true });
export type BlockPairRow = z.infer<typeof blockPairRowSchema>;

/** What a push needs to reach one browser. */
export const pushSubscriptionRowSchema = pushSubscriptionsTableSchema.pick({
  endpoint: true,
  p256dh: true,
  auth: true,
});
export type PushSubscriptionRow = z.infer<typeof pushSubscriptionRowSchema>;

/** A subscription with its user, to push several users at once. */
export const recipientPushSubscriptionRowSchema = pushSubscriptionRowSchema.extend({
  userId: pushSubscriptionsTableSchema.shape.userId,
  allStoryEvents: flagSchema,
});
export type RecipientPushSubscriptionRow = z.infer<typeof recipientPushSubscriptionRowSchema>;

/** What a push needs to reach one installed app. */
export const storeAppPushTokenRowSchema = storeAppPushTokensTableSchema.pick({ token: true });
export type StoreAppPushTokenRow = z.infer<typeof storeAppPushTokenRowSchema>;

/** A token with its user, to push several users at once. */
export const recipientStoreAppPushTokenRowSchema = storeAppPushTokenRowSchema.extend({
  userId: storeAppPushTokensTableSchema.shape.userId,
  allStoryEvents: flagSchema,
});
export type RecipientStoreAppPushTokenRow = z.infer<typeof recipientStoreAppPushTokenRowSchema>;

/** Which version of which legal document a user has accepted. */
export const legalDocumentAcceptanceRowSchema = legalDocumentAcceptancesTableSchema.pick({
  legalDocumentId: true,
  version: true,
});
export type LegalDocumentAcceptanceRow = z.infer<typeof legalDocumentAcceptanceRowSchema>;

/** One column of a table in the migrated database, as `pragma_table_info` reports it. */
export const databaseColumnRowSchema = z.object({
  tableName: z.string(),
  cid: z.number().int().nonnegative(),
  name: z.string(),
  /** The declared SQLite type, such as `INTEGER` or `TEXT`. */
  type: z.string(),
  notNull: z.union([z.literal(0), z.literal(1)]),
  defaultValue: z.string().nullable(),
  /** 0 when the column is not in the primary key, else its 1-based position in it. */
  primaryKey: z.number().int().nonnegative(),
});
export type DatabaseColumnRow = z.infer<typeof databaseColumnRowSchema>;

/** One foreign key column, as `pragma_foreign_key_list` reports it. */
export const foreignKeyRowSchema = z.object({
  tableName: z.string(),
  /** The table the key points at. */
  parentTable: z.string(),
  /** The column of `tableName` that holds the key. */
  fromColumn: z.string(),
  /** 0 for the only or first column of the key; above 0 only in a composite key. */
  seq: z.number().int().nonnegative(),
});
export type ForeignKeyRow = z.infer<typeof foreignKeyRowSchema>;

/** One column of one index, as `pragma_index_xinfo` reports it. */
export const indexColumnRowSchema = z.object({
  tableName: z.string(),
  name: z.string(),
  unique: z.union([z.literal(0), z.literal(1)]),
  /** `c` for CREATE INDEX, `u` for a UNIQUE constraint, `pk` for the primary key. */
  origin: z.enum(["c", "u", "pk"]),
  partial: z.union([z.literal(0), z.literal(1)]),
  /** The CREATE INDEX statement; null for an index SQLite makes by itself. */
  sql: z.string().nullable(),
  seqno: z.number().int().nonnegative(),
  /** Null for an expression such as `lower(name)`. */
  columnName: z.string().nullable(),
  descending: z.union([z.literal(0), z.literal(1)]),
  collation: z.string(),
});
export type IndexColumnRow = z.infer<typeof indexColumnRowSchema>;

/** One index of a table, with its columns in order. */
export const indexRowSchema = indexColumnRowSchema
  .omit({ seqno: true, columnName: true, descending: true, collation: true })
  .extend({ columns: z.array(indexColumnRowSchema.shape.columnName.unwrap()) });
export type IndexRow = z.infer<typeof indexRowSchema>;

/** The CREATE TABLE statement SQLite kept for a table. */
export const tableSqlRowSchema = z.object({
  tableName: z.string(),
  sql: z.string(),
});
export type TableSqlRow = z.infer<typeof tableSqlRowSchema>;

/** The passage a report is being made about, as far as taking the report needs it. */
export const reportedPassageRowSchema = passagesTableSchema.pick({ authorId: true });
export type ReportedPassageRow = z.infer<typeof reportedPassageRowSchema>;

export const reportIdRowSchema = reportsTableSchema.pick({ id: true });

const reportColumnsSchema = reportsTableSchema.pick({
  id: true,
  reporterId: true,
  storyId: true,
  reason: true,
  createdAt: true,
});

/**
 * A report with what it is about: a passage, raw text included because the owner reads what was
 * reported, or the text of a suggestion.
 */
export const reportDetailsRowSchema = z.union([
  reportColumnsSchema.extend({
    passageId: passagesTableSchema.shape.id,
    authorId: passagesTableSchema.shape.authorId,
    text: passagesTableSchema.shape.text,
    passageCreatedAt: passagesTableSchema.shape.createdAt,
  }),
  reportColumnsSchema.extend({
    suggestionText: reportsTableSchema.shape.suggestionText.unwrap(),
  }),
]);
export type ReportDetailsRow = z.infer<typeof reportDetailsRowSchema>;

/** The story a moderation action changed, to tell its open pages. */
export const changedStoryRowSchema = storiesTableSchema.pick({ id: true, turnVersion: true });
export type ChangedStoryRow = z.infer<typeof changedStoryRowSchema>;

/** The story of a removed passage, and who wrote it. */
export const removedPassageRowSchema = changedStoryRowSchema.extend({
  authorId: passagesTableSchema.shape.authorId,
});
export type RemovedPassageRow = z.infer<typeof removedPassageRowSchema>;
