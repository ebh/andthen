// Stryker disable StringLiteral,ObjectLiteral: descriptions and column lists are documentation, checked by the description test and the drift test
import { z } from "zod";

import { reportReasonSchema, storyIdSchema } from "../../shared/api";
import { handoverTypeSchema } from "../../shared/handover";

const countSchema = z.number().int().nonnegative();
const idSchema = z.string().min(1);

export const storiesTableSchema = z
  .object({
    id: storyIdSchema.meta({
      description:
        "Five-character story ID of lowercase letters and digits, also its URL path (/<id>).",
    }),
    createdAt: countSchema.meta({ description: "When the story was created, in epoch ms." }),
    currentPosition: countSchema
      .nullable()
      .meta({ description: "Position of the turn holder; null while the story is waiting." }),
    turnStartedAt: countSchema.nullable().meta({
      description: "When the current turn began, in epoch ms; null while the story is waiting.",
    }),
    turnVersion: countSchema.meta({
      description:
        "Starts at 0 and goes up by one on each contribution, skip, expired window, join, rejoin and leave.",
    }),
    lastContributorPosition: countSchema.nullable().meta({
      description:
        "Position of the last contributor, whom the turn passes over. Set from the opening on, so never null in practice.",
    }),
  })
  .meta({
    description:
      "One row per story. The turn fields hold the turn as last saved: an expired window moves the turn only on the next write, so read them through resolveTurn. A waiting story has no turn holder, so its current position and turn start are null.",
  });

export const participantsTableSchema = z
  .object({
    id: idSchema.meta({ description: "Opaque ID of the participant." }),
    storyId: storyIdSchema.meta({ description: "The story the participant joined." }),
    position: countSchema.meta({
      description:
        "Place in the turn order, unique in the story; a leaver keeps theirs, and a rejoin gets a new last one.",
    }),
    userId: idSchema.meta({ description: "The user this participant belongs to." }),
    joinedAt: countSchema.meta({
      description: "When the participant first joined, in epoch ms; a rejoin keeps it.",
    }),
    leftAt: countSchema.nullable().meta({
      description: "When the participant left the story, in epoch ms; null while they are in it.",
    }),
    lastReadPassageId: idSchema.nullable().meta({
      description:
        "The last read passage, seen by no one else; null until one is saved, and cleared when the participant leaves.",
    }),
    displayName: z.string().nullable().meta({
      description:
        "Name shown beside the participant's passages in this story. Null once the user deletes their data, and for a row written before names belonged to stories, which shows the user's default name.",
    }),
    displayNameKey: z.string().nullable().meta({
      description:
        "The display name trimmed, NFKC-normalised and case-folded; no other user in the story has the same. Null when the display name is.",
    }),
  })
  .meta({
    description:
      "One row per user who joins a story. A leaver's row stays, so the story keeps its turn order and the user keeps their place if they rejoin. After a merge, a user can also hold a left row in a story they are in; both rows then have one name.",
  });

export const passagesTableSchema = z
  .object({
    id: idSchema.meta({ description: "Opaque ID of the passage." }),
    storyId: storyIdSchema.meta({ description: "The story the passage belongs to." }),
    authorId: idSchema.meta({ description: "The user who wrote it, its author." }),
    seq: countSchema.meta({
      description: "Place in the story, 1 for the opening, unique within the story.",
    }),
    text: z.string().meta({ description: "The text of the passage." }),
    startsParagraph: z.union([z.literal(0), z.literal(1)]).meta({
      description: "1 if the passage begins a new paragraph, 0 if it continues the last one.",
    }),
    createdAt: countSchema.meta({ description: "When the passage was written, in epoch ms." }),
    removedAt: countSchema.nullable().meta({
      description:
        "When the passage was removed for breaking the rules, in epoch ms; null while readers see it.",
    }),
  })
  .meta({
    description:
      "Every passage of a story. The app never edits the text. A removed passage keeps it, and readers are not sent it; deleting your data empties the text of your passages and marks them removed. author_id changes only when two users merge.",
  });

export const suggestionRequestsTableSchema = z
  .object({
    id: idSchema.meta({ description: "Opaque ID of the request." }),
    participantId: idSchema.meta({ description: "The participant who asked for suggestions." }),
    createdAt: countSchema.meta({ description: "When the request was made, in epoch ms." }),
  })
  .meta({
    description:
      "One row per suggestion request. Rows newer than SUGGESTION_WINDOW_MS count towards the participant's SUGGESTION_LIMIT. The app deletes a row only when the AI provider errors; a timeout or unusable reply still counts.",
  });

export const usersTableSchema = z
  .object({
    id: idSchema.meta({ description: "Opaque ID of the user." }),
    clerkUserId: z.string().nullable().meta({
      description: "Clerk user ID of the user's account; null for an anonymous user.",
    }),
    browserTokenHash: z.string().nullable().meta({
      description:
        "Hex SHA-256 hash of the user's first device token; null for an account user. The user's other device tokens are in device_tokens.",
    }),
    displayName: z.string().nullable().meta({
      description:
        "The user's default name, filled in when they start or join a story; null until they first do. Users may share one.",
    }),
    displayNameKey: z.string().nullable().meta({
      description:
        "The default name trimmed, NFKC-normalised and case-folded. Null exactly when the default name is.",
    }),
    createdAt: countSchema.meta({ description: "When the user was created, in epoch ms." }),
    suspendedAt: countSchema.nullable().meta({
      description:
        "When the user was suspended, in epoch ms; null while they can write. A suspended user is in no story.",
    }),
    suggestionConsentAt: countSchema.nullable().meta({
      description:
        "When the user agreed to send story text to the AI, in epoch ms; null until they have, and again once they withdraw. A merge keeps only the account user's.",
    }),
    deletedAt: countSchema.nullable().meta({
      description:
        "When the user deleted their data, in epoch ms; null for a user who has not. A deleted user has no name, sign-in or device token, and is in no story.",
    }),
    movedToAppAt: countSchema.nullable().meta({
      description:
        "When the app last took the user over from a browser, in epoch ms; null until it does, and again once the app undoes it.",
    }),
  })
  .meta({
    description:
      "One row per user, found by the hash of its device token or by its Clerk user ID. Passages, participants and push subscriptions belong to a user, and so does the default name.",
  });

export const pushSubscriptionsTableSchema = z
  .object({
    endpoint: z.string().meta({ description: "Web Push endpoint of the subscription." }),
    userId: idSchema.meta({ description: "The user the subscription belongs to." }),
    p256dh: z.string().meta({
      description: "The browser's public key, used to encrypt each message, base64url.",
    }),
    auth: z.string().meta({
      description: "Authentication secret used to encrypt each message, base64url.",
    }),
    createdAt: countSchema.meta({
      description: "When the subscription was first stored, in epoch ms.",
    }),
  })
  .meta({
    description:
      "A browser's Web Push subscription, one per push service endpoint. It belongs to a user, not a story, and covers every story the user is in.",
  });

export const storeAppPushTokensTableSchema = z
  .object({
    token: z.string().meta({ description: "Expo push token of the installed app." }),
    userId: idSchema.meta({ description: "The user the token belongs to." }),
    createdAt: countSchema.meta({ description: "When the token was first stored, in epoch ms." }),
  })
  .meta({
    description:
      "An installed app's push token, one per app install. It belongs to a user, not a story, and covers every story the user is in.",
  });

export const legalDocumentAcceptancesTableSchema = z
  .object({
    id: idSchema.meta({ description: "Opaque ID of the legal document acceptance." }),
    userId: idSchema.meta({ description: "The user who accepted the legal document." }),
    legalDocumentId: z.string().meta({
      description:
        "ID of the legal document, as in LEGAL_DOCUMENTS: terms-of-service or copyright-terms/<copyright model>.",
    }),
    version: countSchema.meta({
      description: "The version of the legal document that was accepted.",
    }),
    storyId: storyIdSchema.nullable().meta({
      description:
        "The story a per-story legal document was accepted for; null for one accepted per user.",
    }),
    acceptedAt: countSchema.meta({ description: "When the user accepted it, in epoch ms." }),
  })
  .meta({
    description:
      "One row per legal document acceptance: a user's recorded yes to one version of one legal document. Never updated, so a new version means a new row and old rows stay as the record of what each user agreed to, until they delete their data. user_id changes only when two users merge.",
  });

export const blocksTableSchema = z
  .object({
    id: idSchema.meta({ description: "Opaque ID of the block." }),
    userId: idSchema.meta({ description: "The user who blocks." }),
    blockedUserId: idSchema.meta({
      description: "The user who is blocked; never the same user as the one who blocks.",
    }),
    createdAt: countSchema.meta({ description: "When the block was made, in epoch ms." }),
  })
  .meta({
    description:
      "One row per user blocked by another user, for every story the two share. A block hides the blocked user's passages from the user who blocks and from no one else. Deleting the row unblocks. A merge moves a user's blocks, in both directions, to the account user.",
  });

export const reportsTableSchema = z
  .object({
    id: idSchema.meta({ description: "Opaque ID of the report." }),
    reporterId: idSchema.meta({ description: "The user who made the report." }),
    storyId: storyIdSchema.meta({ description: "The story the report is about." }),
    passageId: idSchema.nullable().meta({
      description: "The reported passage; null for a report of a suggestion.",
    }),
    reason: reportReasonSchema.meta({ description: "The reason the reporter chose." }),
    status: z.enum(["open", "closed"]).meta({
      description: "open until the owner of the service closes the report or removes the passage.",
    }),
    createdAt: countSchema.meta({ description: "When the report was made, in epoch ms." }),
    suggestionText: z.string().nullable().meta({
      description:
        "The reported AI suggestion, as the reporter's app sent it and so unverified; null for a report of a passage. Exactly one of this and passage_id is set.",
    }),
  })
  .meta({
    description:
      "One row per report of something that breaks the rules: at most one per user and passage, while each report of a suggestion is a row of its own. Deleting your data deletes your reports and the reports of your passages. reporter_id changes only when two users merge.",
  });

export const deletedClerkUsersTableSchema = z
  .object({
    clerkUserIdHash: z.string().meta({
      description: "Hex SHA-256 hash of the Clerk user ID of a deleted account.",
    }),
    deletedOn: countSchema.meta({
      description: "The start of the UTC day it was deleted, in epoch ms.",
    }),
  })
  .meta({
    description:
      "One row per deleted account, so that a session token that still verifies makes no new user. It names no row of users.",
  });

export const deviceTokensTableSchema = z
  .object({
    tokenHash: idSchema.meta({ description: "Hex SHA-256 hash of the device token." }),
    userId: idSchema.meta({ description: "The user the device is." }),
    linkedBy: handoverTypeSchema.meta({
      description:
        "How the device came to be this user. Only app_started proves that the user's devices belong to one person. The others are not trusted with an account or with more stories.",
    }),
    createdAt: countSchema.meta({ description: "When the device was linked, in epoch ms." }),
  })
  .meta({
    description:
      "One row per device of a user beyond the one in users.browser_token_hash. A token is in one of the two places, never in both.",
  });

export const handoversTableSchema = z
  .object({
    secretHash: idSchema.meta({ description: "Hex SHA-256 hash of the pass or the code." }),
    type: handoverTypeSchema.meta({
      description:
        "Who began it and what it carries: the app or the page a pass, and typed a browser-to-app code.",
    }),
    challenge: z.string().nullable().meta({
      description:
        "Hex SHA-256 hash of the secret the app keeps, for app_started only; null for the others.",
    }),
    userId: idSchema.meta({
      description: "The browser's user, or the app's user once the two are merged.",
    }),
    storyId: storyIdSchema.nullable().meta({
      description: "The story the browser showed, which the app opens; null for none.",
    }),
    browserTokenHash: idSchema.meta({
      description: "Hex SHA-256 hash of the device token of the browser that made it.",
    }),
    unsentPassage: z.string().nullable().meta({
      description: "The words in the browser's text box that were not added; null for none.",
    }),
    usedByTokenHash: z.string().nullable().meta({
      description:
        "Hex SHA-256 hash of the device token of the app that used it; null until one does.",
    }),
    mergedStories: z.union([z.literal(0), z.literal(1)]).meta({
      description:
        "1 when using it put the stories of two users together, which can't be undone, else 0.",
    }),
    createdAt: countSchema.meta({ description: "When the browser made it, in epoch ms." }),
    expiresAt: countSchema.meta({
      description: "From when it no longer works, in epoch ms. A daily job then deletes it.",
    }),
  })
  .meta({
    description:
      "One row per browser-to-app handover. It works for the first app that uses it, which gets the same answer again until it expires.",
  });

/** Every table schema, under its SQL table name. */
export const TABLE_SCHEMAS = {
  stories: storiesTableSchema,
  participants: participantsTableSchema,
  passages: passagesTableSchema,
  suggestion_requests: suggestionRequestsTableSchema,
  users: usersTableSchema,
  push_subscriptions: pushSubscriptionsTableSchema,
  store_app_push_tokens: storeAppPushTokensTableSchema,
  legal_document_acceptances: legalDocumentAcceptancesTableSchema,
  blocks: blocksTableSchema,
  reports: reportsTableSchema,
  deleted_clerk_users: deletedClerkUsersTableSchema,
  device_tokens: deviceTokensTableSchema,
  handovers: handoversTableSchema,
};
