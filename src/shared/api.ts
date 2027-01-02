import { z } from "zod";

import { isLegalDocumentId } from "./legalDocuments.ts";
import { MY_STORIES_DEFAULT_LIMIT, MY_STORIES_MAX_LIMIT, normaliseStoryId } from "./validation.ts";

// Request bodies carry plain strings: routes run validatePassage and validateDisplayName, so the
// length rules live in one place and fail with invalid_passage or invalid_display_name.

export const healthResponseSchema = z.object({ status: z.literal("ok") });
export type HealthResponse = z.infer<typeof healthResponseSchema>;

const idSchema = z.string().min(1);
const timestampSchema = z.number().int().nonnegative();
const turnVersionSchema = z.number().int().nonnegative();

/** A stored story ID: valid and already lowercase. */
export const storyIdSchema = z.string().refine((id) => normaliseStoryId(id) === id);

const copyrightTermsVersionSchema = z.number().int().positive();

// The version of the terms of service the user accepts by sending the request, for someone who
// has not accepted the current one. It is recorded only if the request does what it asks.
const termsOfServiceVersionSchema = z.number().int().positive();

// A name the page gives one send, and sends again with a repeat, so that it happens once.
const requestIdSchema = z.uuid();

/** Where a name given in one story is used from now on. Passages already written show it too. */
export const useDisplayNameInSchema = z.enum([
  "this_story",
  "this_and_future_stories",
  "all_stories",
]);
export type UseDisplayNameIn = z.infer<typeof useDisplayNameInSchema>;

/**
 * `displayName` is the user's name in this story. It is required while they have no default name
 * (see `GET /api/users/me`), and then becomes their default name. Left out, the default name is
 * used. `useDisplayNameIn` is for someone who has one, and `this_story` when left out.
 * `copyrightTermsVersion` is the version of the copyright terms the user accepts for this story by
 * sending the request. A repeat with the same `requestId` answers with the story the first made.
 */
export const createStoryRequestSchema = z.object({
  copyrightTermsVersion: copyrightTermsVersionSchema,
  displayName: z.string().optional(),
  useDisplayNameIn: useDisplayNameInSchema.optional(),
  opening: z.string(),
  requestId: requestIdSchema.optional(),
  termsOfServiceVersion: termsOfServiceVersionSchema.optional(),
});
export type CreateStoryRequest = z.infer<typeof createStoryRequestSchema>;

/**
 * A story where a user kept their old name, `displayName`, because somebody else there has the new
 * one. The rest is as in `storySummarySchema`.
 */
export const storyWithNameTakenSchema = z.object({
  storyId: storyIdSchema,
  displayName: z.string(),
  opening: z.string(),
  openingAuthorId: idSchema,
  openingIsMine: z.boolean(),
  openingRemoved: z.boolean().optional(),
});
export type StoryWithNameTaken = z.infer<typeof storyWithNameTakenSchema>;

/** `storiesWithNameTaken` comes only with `all_stories`. */
export const createStoryResponseSchema = z.object({
  storyId: storyIdSchema,
  storiesWithNameTaken: z.array(storyWithNameTakenSchema).optional(),
});
export type CreateStoryResponse = z.infer<typeof createStoryResponseSchema>;

/**
 * The fields follow the same rules as in `createStoryRequestSchema`. A `displayName` somebody else
 * in the story has is `name_taken`. Left out, a default name that is taken gets a number after it,
 * because a client from before names belonged to stories has no way to ask for another.
 */
export const joinRequestSchema = z.object({
  copyrightTermsVersion: copyrightTermsVersionSchema,
  displayName: z.string().optional(),
  useDisplayNameIn: useDisplayNameInSchema.optional(),
  termsOfServiceVersion: termsOfServiceVersionSchema.optional(),
});
export type JoinRequest = z.infer<typeof joinRequestSchema>;

/**
 * The new participant's ID: the `me` the story view will report for this browser.
 * `storiesWithNameTaken` comes only with `all_stories`.
 */
export const joinResponseSchema = z.object({
  participantId: idSchema,
  storiesWithNameTaken: z.array(storyWithNameTakenSchema).optional(),
});
export type JoinResponse = z.infer<typeof joinResponseSchema>;

/**
 * `turnVersion` is the version the page showed; a stale one gets 409 `stale_turn`.
 * `startsParagraph` is true when the passage opens a new paragraph rather than continuing one.
 *
 * A repeat with the same `requestId` answers as the first did, whatever the turn is by then.
 * `join` is for someone who may not be a writer of the story: they join it, or come back to it,
 * only if the passage is added, and follow the rules of `joinRequestSchema`, except that a name
 * somebody else has is `name_taken` when none is sent too. `lastPassageId` is the newest passage
 * the page knew of, required from someone who is not a writer; a newer one is `stale_turn`.
 * `turnVersion` is ignored for them.
 */
export const createPassageRequestSchema = z.object({
  text: z.string(),
  turnVersion: turnVersionSchema,
  startsParagraph: z.boolean(),
  requestId: requestIdSchema.optional(),
  lastPassageId: idSchema.optional(),
  join: joinRequestSchema.optional(),
});
export type CreatePassageRequest = z.infer<typeof createPassageRequestSchema>;

/**
 * The new passage's ID. With `join`, also the author's participant ID, and
 * `storiesWithNameTaken` as a join answers it.
 */
export const createPassageResponseSchema = z.object({
  passageId: idSchema,
  participantId: idSchema.optional(),
  storiesWithNameTaken: z.array(storyWithNameTakenSchema).optional(),
});
export type CreatePassageResponse = z.infer<typeof createPassageResponseSchema>;

/**
 * `copyrightTermsVersion` is needed only from someone with no legal document acceptance of the
 * current copyright terms for this story, which the `left_story` body says.
 */
export const rejoinRequestSchema = z.strictObject({
  copyrightTermsVersion: copyrightTermsVersionSchema.optional(),
});
export type RejoinRequest = z.infer<typeof rejoinRequestSchema>;

/** The body of a route that takes no input. Anything else in it is refused. */
export const emptyRequestSchema = z.strictObject({});

/**
 * The body of `PUT /api/stories/:storyId/last-read-passage`: the furthest passage the caller has
 * read. One no further on than the saved one changes nothing.
 */
export const saveLastReadPassageRequestSchema = z.object({ passageId: idSchema });
export type SaveLastReadPassageRequest = z.infer<typeof saveLastReadPassageRequestSchema>;

export const skipRequestSchema = z.object({ turnVersion: turnVersionSchema });
export type SkipRequest = z.infer<typeof skipRequestSchema>;

/** `PUT /api/stories/:storyId/writing`: whether the caller's text box has words in it now. */
export const writingRequestSchema = z.object({ isWriting: z.boolean() });
export type WritingRequest = z.infer<typeof writingRequestSchema>;

/**
 * A turn held for someone who has not joined, and is never named. `isWriting` is false while their
 * text box is empty. `nextHolderId` is who writes after them, and `endsAt` when that writer's turn
 * starts; both are null until a writer waits.
 */
export const reservedTurnViewSchema = z.object({
  isMine: z.boolean(),
  isWriting: z.boolean(),
  nextHolderId: idSchema.nullable(),
  endsAt: timestampSchema.nullable(),
});
export type ReservedTurnView = z.infer<typeof reservedTurnViewSchema>;

// `reservedTurn` is there exactly while the turn is reserved. Once its time is up, the next writer
// is the holder too, and whichever of the two adds a passage first has the turn.
const turnExtrasSchema = z.object({
  version: turnVersionSchema,
  /** The holder has started writing. An older Worker omits it, and then it is not known. */
  holderIsWriting: z.boolean().optional(),
  reservedTurn: reservedTurnViewSchema.optional(),
});

/** A holder always has an end time; a waiting story has neither. */
export const turnViewSchema = z.union([
  turnExtrasSchema.extend({ holderId: idSchema, endsAt: timestampSchema }),
  turnExtrasSchema.extend({ holderId: z.null(), endsAt: z.null() }),
]);
export type TurnView = z.infer<typeof turnViewSchema>;

/** `userId` is the ID a passage's `authorId` holds, so a client can match authors to participants. */
export const participantViewSchema = z.object({
  id: idSchema,
  userId: idSchema,
  displayName: z.string(),
});
export type ParticipantView = z.infer<typeof participantViewSchema>;

/** `authorId` is the author's user ID, the same in every story. */
export const passageViewSchema = z.object({
  id: idSchema,
  authorId: idSchema,
  authorName: z.string(),
  text: z.string(),
  startsParagraph: z.boolean(),
  createdAt: timestampSchema,
  /** The passage was removed, and `text` is empty. */
  removed: z.boolean().optional(),
  /** The author deleted their data: `authorName` only stands in for a name, and they can't be blocked. */
  authorDeleted: z.boolean().optional(),
});
export type PassageView = z.infer<typeof passageViewSchema>;

/**
 * Passages oldest first; participants in turn order; `me` is the caller's participant ID.
 * `lastReadPassageId` is how far the caller has read, or null while that is not known. An older
 * Worker omits it. No other participant's is ever sent.
 */
export const storyViewSchema = z.object({
  passages: z.array(passageViewSchema),
  participants: z.array(participantViewSchema),
  turn: turnViewSchema,
  me: idSchema,
  lastReadPassageId: idSchema.nullable().default(null),
});
export type StoryView = z.infer<typeof storyViewSchema>;

// The ID is a plain string in a response: a Worker that registers a new legal document must not
// make an older client reject the whole response.
const legalDocumentVersionSchema = z.object({
  legalDocumentId: z.string(),
  version: z.number().int().positive(),
});

/** The legal document acceptance a user gives: this version of this legal document. */
export const createLegalDocumentAcceptanceRequestSchema = z.strictObject({
  legalDocumentId: z.string().refine(isLegalDocumentId),
  version: z.number().int().positive(),
});
export type CreateLegalDocumentAcceptanceRequest = z.infer<
  typeof createLegalDocumentAcceptanceRequestSchema
>;

export const createLegalDocumentAcceptanceResponseSchema = z.object({
  legalDocumentAcceptanceId: idSchema,
});
export type CreateLegalDocumentAcceptanceResponse = z.infer<
  typeof createLegalDocumentAcceptanceResponseSchema
>;

/**
 * The requesting user, as `GET /api/users/me` reports them. `displayName` is their default name,
 * null until they have one. `missingLegalDocumentAcceptances` lists the legal document versions
 * they still have to accept. The Worker always sends it, but the schema leaves it optional so that a
 * level-3 response from before it existed still parses (`docs/api.md`, "Versioning").
 */
export const meResponseSchema = z.object({
  displayName: z.string().nullable(),
  missingLegalDocumentAcceptances: z.array(legalDocumentVersionSchema).optional(),
  /** There is something of the user's to delete. An older Worker omits it. */
  holdsData: z.boolean().optional(),
  /**
   * The user has given suggestion consent and not withdrawn it. An older Worker omits it, and then
   * neither answer is known.
   */
  suggestionConsent: z.boolean().optional(),
});
export type MeResponse = z.infer<typeof meResponseSchema>;

/** The body of `PATCH /api/users/me`: a new default name, and whether stories they are in take it. */
export const renameRequestSchema = z.object({
  displayName: z.string(),
  useDisplayNameIn: z.enum(["future_stories", "all_stories"]),
});
export type RenameRequest = z.infer<typeof renameRequestSchema>;

/** `renamedStoryCount` counts the stories that now show the new name, ones they left included. */
export const renameResponseSchema = z.object({
  renamedStoryCount: z.number().int().nonnegative(),
  storiesWithNameTaken: z.array(storyWithNameTakenSchema),
});
export type RenameResponse = z.infer<typeof renameResponseSchema>;

/** `blockedUserId` is the ID a passage's `authorId` holds, so a client can match authors to blocks. */
export const blockUserRequestSchema = z.object({ blockedUserId: idSchema });
export type BlockUserRequest = z.infer<typeof blockUserRequestSchema>;

export const blockUserResponseSchema = z.object({ blockId: idSchema });
export type BlockUserResponse = z.infer<typeof blockUserResponseSchema>;

/** The caller's blocks, oldest first. */
export const blocksResponseSchema = z.object({
  blocks: z.array(z.object({ id: idSchema, blockedUserId: idSchema })),
});
export type BlocksResponse = z.infer<typeof blocksResponseSchema>;

/**
 * A story the caller is in, as the list of their stories shows it. `opening` is the first passage
 * in full, and `openingAuthorId` its author's user ID; the page decides how much of it to show. An
 * older Worker omits `openingAuthorId`, and the page then hides the opening. It omits
 * `openingIsMine` too, which then counts as false. A waiting story has no holder and no end time,
 * and `reservedTurn` while someone who has not joined holds its turn.
 */
export const storySummarySchema = z.object({
  id: storyIdSchema,
  opening: z.string(),
  openingAuthorId: idSchema.optional(),
  openingIsMine: z.boolean().optional(),
  openingRemoved: z.boolean().optional(),
  holderName: z.string().nullable(),
  isMyTurn: z.boolean(),
  endsAt: timestampSchema.nullable(),
  reservedTurn: reservedTurnViewSchema.pick({ isMine: true }).optional(),
  writerCount: z.number().int().positive(),
});
export type StorySummary = z.infer<typeof storySummarySchema>;

/**
 * The query of `GET /api/stories`. `limit` is a plain positive decimal; `cursor` is the
 * `nextCursor` of the previous page, which is opaque to the client.
 */
export const myStoriesQuerySchema = z.object({
  limit: z
    .string()
    .regex(/^[1-9][0-9]*$/)
    .transform(Number)
    .pipe(z.number().max(MY_STORIES_MAX_LIMIT))
    .default(MY_STORIES_DEFAULT_LIMIT),
  cursor: z.string().min(1).optional(),
});

/**
 * One page of the caller's stories that they have not left: the one they hold the turn in first,
 * then newest passage first. `nextCursor` is null on the last page.
 */
export const myStoriesResponseSchema = z.object({
  stories: z.array(storySummarySchema),
  nextCursor: z.string().nullable(),
});
export type MyStoriesResponse = z.infer<typeof myStoriesResponseSchema>;

/** One to three suggestions: a client shows however many arrive. */
export const suggestionsResponseSchema = z.object({
  suggestions: z.array(z.string()).min(1).max(3),
});
export type SuggestionsResponse = z.infer<typeof suggestionsResponseSchema>;

/** Sent over the story's WebSocket after any change. Clients refetch on every message. */
export const liveMessageSchema = z.object({ version: turnVersionSchema });
export type LiveMessage = z.infer<typeof liveMessageSchema>;

const MAX_PUSH_ENDPOINT_LENGTH = 2048;
const MAX_STORE_APP_PUSH_TOKEN_LENGTH = 100;

// Unpadded base64url, as a browser's `PushSubscription.toJSON()` writes it. A P-256 public key is
// 65 bytes (87 characters) and the authentication secret is 16 bytes (22 characters).
const subscriptionKeySchema = (length: number) =>
  z
    .string()
    .length(length)
    .regex(/^[A-Za-z0-9_-]+$/);

const pushEndpointSchema = z.url({ protocol: /^https$/ }).max(MAX_PUSH_ENDPOINT_LENGTH);

// The hosts of the push services browsers use: Chrome and Edge (FCM), Firefox, Safari and
// Windows. Without a limit the Worker would POST to any https host a client names.
const PUSH_SERVICE_HOSTS = new Set(["fcm.googleapis.com", "updates.push.services.mozilla.com"]);
const PUSH_SERVICE_HOST_SUFFIXES = [".push.apple.com", ".notify.windows.com"];

/**
 * Whether `endpoint` is an https URL on a known push service: an exact host, or a subdomain of
 * an Apple or Windows push domain (matched on the dot, so `xpush.apple.com` is not one). A port
 * or userinfo is refused because no push service uses either.
 */
export function isPushServiceEndpoint(endpoint: string): boolean {
  const url = URL.parse(endpoint);
  if (url === null || url.protocol !== "https:") {
    return false;
  }
  if (url.port !== "" || url.username !== "" || url.password !== "") {
    return false;
  }

  return (
    PUSH_SERVICE_HOSTS.has(url.hostname) ||
    PUSH_SERVICE_HOST_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix))
  );
}

/**
 * Whether a device is also told of new passages and new writers, not only of its user's turn. A
 * client from before these leaves it out, and what is stored stays: off for a new device.
 */
const allStoryEventsSchema = z.boolean().optional();

/** A browser's Web Push subscription, as `PushSubscription.toJSON()` gives it. */
export const pushSubscriptionSchema = z.object({
  endpoint: pushEndpointSchema.refine(isPushServiceEndpoint, "not a known push service"),
  keys: z.object({ p256dh: subscriptionKeySchema(87), auth: subscriptionKeySchema(22) }),
  allStoryEvents: allStoryEventsSchema,
});
export type PushSubscriptionRequest = z.infer<typeof pushSubscriptionSchema>;

/**
 * An installed app's Expo push token, such as `ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]`. The
 * Worker sends it only to Expo's push service, so it must not be able to carry anything else.
 */
export const storeAppPushTokenSchema = z
  .string()
  .max(MAX_STORE_APP_PUSH_TOKEN_LENGTH)
  .regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/);

/** The body of `PUT /api/store-app-push-tokens/:storeAppPushTokenId`. */
export const storeAppPushTokenRequestSchema = z.object({
  token: storeAppPushTokenSchema,
  allStoryEvents: allStoryEventsSchema,
});
export type StoreAppPushTokenRequest = z.infer<typeof storeAppPushTokenRequestSchema>;

/** The shape of `pushSubscriptionIdOf`: a SHA-256 as 64 lowercase hex characters. */
export const pushSubscriptionIdSchema = z.string().regex(/^[0-9a-f]{64}$/);

/** The shape of `storeAppPushTokenIdOf`, the same as a push subscription's ID. */
export const storeAppPushTokenIdSchema = pushSubscriptionIdSchema;

/** The server's VAPID public key, which a browser passes to `pushManager.subscribe`. */
export const vapidPublicKeyResponseSchema = z.object({ publicKey: z.string().min(1) });
export type VapidPublicKeyResponse = z.infer<typeof vapidPublicKeyResponseSchema>;

/**
 * The push message the Worker sends and the service worker shows: the declarative Web Push shape
 * (RFC 8030's `web_push` marker), which Safari shows by itself and other browsers pass to the
 * service worker's `push` handler.
 */
export const turnPushPayloadSchema = z.object({
  web_push: z.literal(8030),
  notification: z.object({
    title: z.string(),
    body: z.string(),
    /** The address to open on a tap: the story's page. */
    navigate: z.url(),
    /** A newer notification with the same tag replaces the older one. */
    tag: z.string().min(1),
  }),
});
export type TurnPushPayload = z.infer<typeof turnPushPayloadSchema>;

export const reportReasonSchema = z.enum([
  "hate_harassment_threats",
  "sexual_content",
  "violence_self_harm_terrorism",
  "copied_work",
  "other",
]);
export type ReportReason = z.infer<typeof reportReasonSchema>;

/**
 * A report of a passage, or of an AI suggestion, whose text travels with it because suggestions
 * are not stored. A body with both, or with neither, matches neither shape.
 */
export const createReportRequestSchema = z.union([
  z.object({
    passageId: idSchema,
    suggestionText: z.undefined().optional(),
    reason: reportReasonSchema,
  }),
  z.object({
    passageId: z.undefined().optional(),
    suggestionText: z.string(),
    reason: reportReasonSchema,
  }),
]);
export type CreateReportRequest = z.infer<typeof createReportRequestSchema>;

export const createReportResponseSchema = z.object({ reportId: idSchema });
export type CreateReportResponse = z.infer<typeof createReportResponseSchema>;

// Every error code the API sends. A suggestions request from a non-holder is `not_your_turn`.
export const errorCodeSchema = z.enum([
  "bad_request", // malformed JSON or body, or a Content-Type other than application/json
  "forbidden_origin",
  "not_participant",
  "already_joined", // this browser is already a participant
  "not_found",
  "payload_too_large", // body over the size cap
  "internal_error", // an unexpected server failure
  "stale_turn",
  "not_your_turn",
  "cannot_skip_self",
  "no_one_to_skip_to",
  "name_taken",
  "story_full", // the story already has MAX_PARTICIPANTS; a join is refused
  "invalid_passage",
  "invalid_display_name",
  "ai_unavailable",
  "ai_rate_limited",
  "left_story", // this browser was in the story and left; the body says what to rejoin
  "client_outdated", // the client's API level is below the Worker's minimum; it must update
  "invalid_session_token", // a session token was sent and is expired, forged, for another origin or malformed
  "cannot_block_self", // a user asked to block themselves
  // The user has not accepted the current terms of service, or the copyright terms sent are not current.
  "legal_document_acceptance_missing",
  // The content filter refused a passage, an opening or a display name; nothing was saved.
  "text_not_allowed",
  // A suggestions request from a user who has not agreed to send story text to the AI.
  "suggestion_consent_missing",
  // The user is suspended for breaking the terms of service: they can't write in any story.
  "user_suspended",
  // The user has sent as many reports of suggestions from this story as an hour allows.
  "too_many_reports",
]);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

/** Every code whose body can be the code alone. */
export const plainErrorCodeSchema = errorCodeSchema.exclude(["left_story"]);
export type PlainErrorCode = z.infer<typeof plainErrorCodeSchema>;

/**
 * The turn as someone who is not in the story sees it: writers' display names and no IDs. With no
 * holder the story waits, or its turn is reserved, which `reservedTurn` says. `reservedTurn` is as
 * in the story view, with the name of who writes after the reserver.
 */
export const nonParticipantTurnViewSchema = z.object({
  holderName: z.string().nullable(),
  holderIsWriting: z.boolean(),
  endsAt: timestampSchema.nullable(),
  reservedTurn: reservedTurnViewSchema
    .omit({ nextHolderId: true })
    .extend({ nextHolderName: z.string().nullable() })
    .optional(),
});
export type NonParticipantTurnView = z.infer<typeof nonParticipantTurnViewSchema>;

// What `GET /api/stories/:storyId` adds to its two refusals of someone who is not in the story: how
// long the story is and whose turn it is, but no passage after the opening. An older Worker omits
// all three. `lastPassageId` names the newest passage without its words.
const storyProgressFields = {
  passageCount: z.number().int().positive().optional(),
  lastPassageId: idSchema.optional(),
  turn: nonParticipantTurnViewSchema.optional(),
};

/**
 * Sent with 403 `left_story` to a browser that left the story: the name it had there and the
 * story's opening passage and its author's user ID (omitted by an older Worker), so the page can
 * offer to rejoin without a second request. `participantId` is the caller's own (omitted by an older
 * Worker), so that the device can forget the draft of the person who left and nobody else's.
 * `missingLegalDocumentAcceptances` lists the copyright terms version the caller must accept to
 * rejoin this story, and is empty when they need none. An older Worker omits it, which means none.
 */
export const leftStoryErrorBodySchema = z.object({
  error: z.literal("left_story"),
  participantId: idSchema.optional(),
  displayName: z.string(),
  opening: z.string(),
  openingAuthorId: idSchema.optional(),
  openingIsMine: z.boolean().optional(),
  openingRemoved: z.boolean().optional(),
  /** The caller is suspended, so there is no way back into the story. */
  suspended: z.boolean().optional(),
  missingLegalDocumentAcceptances: z.array(legalDocumentVersionSchema).optional(),
  ...storyProgressFields,
});
export type LeftStoryErrorBody = z.infer<typeof leftStoryErrorBodySchema>;

/**
 * Sent with 403 `not_participant` to someone who opens the story's page and has never joined it: what
 * the page shows them before they join. The names are of the writers who have not left, in turn order.
 * The other routes send the code alone, and so does an older Worker.
 */
export const notParticipantErrorBodySchema = z.object({
  error: z.literal("not_participant"),
  opening: z.string(),
  openingAuthorId: idSchema,
  openingRemoved: z.boolean().optional(),
  writerNames: z.array(z.string()),
  ...storyProgressFields,
});
export type NotParticipantErrorBody = z.infer<typeof notParticipantErrorBodySchema>;

/**
 * Sent with 400 `text_not_allowed`: which of the request's texts was refused, and in `words` the
 * part of a passage or an opening that the filter refused, when it can be told. An older Worker
 * sends the code alone for a passage, and no `words`.
 */
export const textNotAllowedErrorBodySchema = z.object({
  error: z.literal("text_not_allowed"),
  field: z.enum(["opening", "displayName", "passage"]),
  words: z.string().optional(),
});
export type TextNotAllowedErrorBody = z.infer<typeof textNotAllowedErrorBodySchema>;

export const errorBodySchema = z.union([
  leftStoryErrorBodySchema,
  // Before the plain code, which also fits this body and would drop what it carries.
  notParticipantErrorBodySchema,
  textNotAllowedErrorBodySchema,
  z.object({ error: plainErrorCodeSchema }),
]);
export type ErrorBody = z.infer<typeof errorBodySchema>;
