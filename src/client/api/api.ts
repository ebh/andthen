import { z } from "zod";

import { API_LEVEL, API_LEVEL_HEADER } from "../../shared/apiLevel";
import {
  blocksResponseSchema,
  blockUserResponseSchema,
  createLegalDocumentAcceptanceResponseSchema,
  createPassageResponseSchema,
  createStoryResponseSchema,
  errorBodySchema,
  errorCodeSchema,
  joinResponseSchema,
  meResponseSchema,
  renameResponseSchema,
  type RenameRequest,
  type RenameResponse,
  myStoriesResponseSchema,
  vapidPublicKeyResponseSchema,
  previewHandoverResponseSchema,
  redeemHandoverResponseSchema,
  storyViewSchema,
  suggestionsResponseSchema,
  type BlocksResponse,
  type BlockUserRequest,
  type BlockUserResponse,
  type CreatePassageRequest,
  type CreateLegalDocumentAcceptanceRequest,
  type CreateLegalDocumentAcceptanceResponse,
  type CreatePassageResponse,
  type CreateStoryRequest,
  type CreateStoryResponse,
  type JoinRequest,
  type JoinResponse,
  type MeResponse,
  type MyStoriesResponse,
  type PlainErrorCode,
  type PreviewHandoverRequest,
  type PreviewHandoverResponse,
  type RedeemHandoverRequest,
  type RedeemHandoverResponse,
  type VapidPublicKeyResponse,
  type StoreAppPushTokenRequest,
  type PushSubscriptionRequest,
  type RejoinRequest,
  type SaveLastReadPassageRequest,
  type StoryView,
  type TextNotAllowedErrorBody,
  type SuggestionsResponse,
  createReportResponseSchema,
  type CreateReportRequest,
  type CreateReportResponse,
} from "../../shared/api";
import { COPYRIGHT_TERMS_ID, currentVersion } from "../../shared/legalDocuments";
import { storeAppPushTokenIdOf } from "../../shared/storeAppPushTokenId";
import { pushSubscriptionIdOf } from "../../shared/pushSubscriptionId";
import { platformSha256 } from "../platform/platformSha256";
import { setClientOutdated } from "../services/clientOutdated";
import { storeAppConnection } from "../platform/storeAppConnection";
import { apiUrl, storeAppHeaders } from "./storeAppRequest";
import { currentSession, getSessionToken } from "../services/sessionToken";

export type ApiFailure =
  | { type: "network" }
  // A success status whose body isn't the documented shape, or an error status whose body isn't
  // an error code (a proxy's HTML page, say).
  | { type: "unreadable"; status: number }
  // `field` comes with a create or join's `text_not_allowed`: which of its texts was refused.
  | { type: "rejected"; status: number; code: PlainErrorCode; field?: TextNotAllowedField }
  // 403 `not_participant` from the story's page: this person has never joined it.
  | {
      type: "not_participant";
      opening: string;
      openingAuthorId: string;
      openingRemoved?: boolean | undefined;
      writerNames: readonly string[];
    }
  // An error body whose code this build doesn't know, from a newer Worker.
  | { type: "unknown_code"; status: number; code: string }
  // 426: the Worker no longer accepts this build's API level, so the app must be reloaded.
  | { type: "client_outdated" }
  // 403 `left_story`: this browser was in the story and left it.
  | {
      type: "left_story";
      participantId: string | undefined;
      displayName: string;
      opening: string;
      openingAuthorId: string | undefined;
      openingIsMine: boolean;
      openingRemoved?: boolean | undefined;
      /** Whether the writer may not rejoin because they are suspended. */
      suspended?: boolean | undefined;
      /** Whether rejoining needs the copyright terms accepted for this story. */
      needsCopyrightTerms: boolean;
    };

type TextNotAllowedField = TextNotAllowedErrorBody["field"];

export type ApiResult<T> = { ok: true; value: T } | { ok: false; failure: ApiFailure };

/** The request went out again with a fresh token and was refused again, or the session has ended. */
export function isRefusedSession(failure: ApiFailure): boolean {
  return failure.type === "rejected" && failure.code === "invalid_session_token";
}

type Init = Omit<RequestInit, "headers"> & { headers?: Record<string, string> };

/** One page of the user's stories: the first, or the one after `cursor`. The Worker picks its size without a `limit`. */
export function listMyStories(
  cursor?: string,
  limit?: number,
): Promise<ApiResult<MyStoriesResponse>> {
  const query = new URLSearchParams({
    ...(cursor !== undefined && { cursor }),
    ...(limit !== undefined && { limit: limit.toString() }),
  }).toString();

  return call(
    `/api/stories${query === "" ? "" : `?${query}`}`,
    { method: "GET" },
    myStoriesResponseSchema,
  );
}

export function createStory(request: CreateStoryRequest): Promise<ApiResult<CreateStoryResponse>> {
  return call("/api/stories", postJson(request), createStoryResponseSchema);
}

/** The requesting user, with their default name; null until they have one. Creates no user. */
export function fetchMe(): Promise<ApiResult<MeResponse>> {
  return call("/api/users/me", { method: "GET" }, meResponseSchema);
}

/** Changes the name filled in next time, and the names in the user's stories when `request` asks. */
export function changeDefaultName(request: RenameRequest): Promise<ApiResult<RenameResponse>> {
  return call("/api/users/me", jsonRequest("PATCH", request), renameResponseSchema);
}

/**
 * Deletes everything we hold about the requester, and their account when they are signed in.
 * `stale_turn` asks for the call again, and so does any failure but `not_found`: a device token that
 * names nobody, whose stories may be in an account.
 *
 * `maySend` is asked with the token each send would carry, null for none. What it refuses is not
 * sent, and answers as a request that never arrived. A token not had within `tokenLimitMs` counts
 * as none; a request that was sent has no limit.
 */
export function deleteMyData(
  maySend: (sessionToken: string | null) => boolean,
  tokenLimitMs: number,
): Promise<ApiResult<null>> {
  return call("/api/users/me", { method: "DELETE" }, noBodySchema, maySend, (options) =>
    tokenWithin(tokenLimitMs, getSessionToken(options)),
  );
}

export function fetchStory(storyId: string): Promise<ApiResult<StoryView>> {
  return call(storyPath(storyId), { method: "GET" }, storyViewSchema);
}

export function joinStory(storyId: string, request: JoinRequest): Promise<ApiResult<JoinResponse>> {
  return call(`${storyPath(storyId)}/participants`, postJson(request), joinResponseSchema);
}

export function createPassage(
  storyId: string,
  request: CreatePassageRequest,
): Promise<ApiResult<CreatePassageResponse>> {
  return call(`${storyPath(storyId)}/passages`, postJson(request), createPassageResponseSchema);
}

/** Saves how far the requester has read. The browser finishes the request even as the page closes. */
export function saveLastReadPassage(storyId: string, passageId: string): Promise<ApiResult<null>> {
  return call(
    `${storyPath(storyId)}/last-read-passage`,
    { ...jsonRequest("PUT", { passageId } satisfies SaveLastReadPassageRequest), keepalive: true },
    noBodySchema,
  );
}

export function skipTurn(storyId: string, turnVersion: number): Promise<ApiResult<null>> {
  return call(`${storyPath(storyId)}/skip`, postJson({ turnVersion }), noBodySchema);
}

export function leaveStory(storyId: string): Promise<ApiResult<null>> {
  return call(`${storyPath(storyId)}/leave`, postJson({}), noBodySchema);
}

/** Accepts the terms of service as this build of the app holds them. */
export function acceptTermsOfService(): Promise<ApiResult<CreateLegalDocumentAcceptanceResponse>> {
  const request: CreateLegalDocumentAcceptanceRequest = {
    legalDocumentId: "terms-of-service",
    version: currentVersion("terms-of-service").version,
  };

  return call(
    "/api/users/me/legal-document-acceptances",
    postJson(request),
    createLegalDocumentAcceptanceResponseSchema,
  );
}

export function rejoinStory(
  storyId: string,
  request: RejoinRequest = {},
): Promise<ApiResult<null>> {
  return call(`${storyPath(storyId)}/rejoin`, postJson(request), noBodySchema);
}

export function requestSuggestions(storyId: string): Promise<ApiResult<SuggestionsResponse>> {
  return call(`${storyPath(storyId)}/suggestions`, postJson({}), suggestionsResponseSchema);
}

/** Records the yes to sending story text to the AI, which suggestions need. Safe to repeat. */
export function giveSuggestionConsent(): Promise<ApiResult<null>> {
  return call("/api/users/me/suggestion-consent", jsonRequest("PUT", {}), noBodySchema);
}

/** Takes that yes back, so suggestions are refused until the user agrees again. Safe to repeat. */
export function withdrawSuggestionConsent(): Promise<ApiResult<null>> {
  return call("/api/users/me/suggestion-consent", { method: "DELETE" }, noBodySchema);
}

export function fetchVapidPublicKey(): Promise<ApiResult<VapidPublicKeyResponse>> {
  return call("/api/vapid-public-key", { method: "GET" }, vapidPublicKeyResponseSchema);
}

export async function savePushSubscription(
  subscription: PushSubscriptionRequest,
): Promise<ApiResult<null>> {
  return call(
    await pushSubscriptionPath(subscription.endpoint),
    jsonRequest("PUT", subscription),
    noBodySchema,
  );
}

export async function removePushSubscription(endpoint: string): Promise<ApiResult<null>> {
  return call(await pushSubscriptionPath(endpoint), { method: "DELETE" }, noBodySchema);
}

/** Gives the Worker this install's push token, so it can send "your turn" to the app. */
export async function saveStoreAppPushToken(token: string): Promise<ApiResult<null>> {
  return call(
    await storeAppPushTokenPath(token),
    jsonRequest("PUT", { token } satisfies StoreAppPushTokenRequest),
    noBodySchema,
  );
}

export async function removeStoreAppPushToken(token: string): Promise<ApiResult<null>> {
  return call(await storeAppPushTokenPath(token), { method: "DELETE" }, noBodySchema);
}

/** The users the requester has blocked, oldest block first. Empty for a requester with no user. */
export function listBlocks(): Promise<ApiResult<BlocksResponse>> {
  return call("/api/users/me/blocks", { method: "GET" }, blocksResponseSchema);
}

export function createReport(
  storyId: string,
  request: CreateReportRequest,
): Promise<ApiResult<CreateReportResponse>> {
  return call(`/api/stories/${storyId}/reports`, postJson(request), createReportResponseSchema);
}

/** A new block answers 201 and a repeat 200, both with the block's ID, so any success counts. */
export function blockUser(request: BlockUserRequest): Promise<ApiResult<BlockUserResponse>> {
  return call("/api/users/me/blocks", postJson(request), blockUserResponseSchema);
}

export function unblockUser(blockId: string): Promise<ApiResult<null>> {
  return call(
    `/api/users/me/blocks/${encodeURIComponent(blockId)}`,
    { method: "DELETE" },
    noBodySchema,
  );
}

/** Brings this device's stories into the signed-in account. Needs a session token; safe to repeat. */
export function requestAddDeviceUserToAccount(): Promise<ApiResult<null>> {
  return call("/api/users/me/account", jsonRequest("PUT", {}), noBodySchema);
}

/** Whom a handover would make this app. Uses nothing up. */
export function previewHandover(
  request: PreviewHandoverRequest,
): Promise<ApiResult<PreviewHandoverResponse>> {
  return call("/api/handovers/preview", postJson(request), previewHandoverResponseSchema);
}

/** Makes this app the person a handover names. Safe to repeat until it expires. */
export function redeemHandover(
  request: RedeemHandoverRequest,
): Promise<ApiResult<RedeemHandoverResponse>> {
  return call("/api/handovers/redeem", postJson(request), redeemHandoverResponseSchema);
}

/** Makes this app nobody again, after a handover that put no stories together. */
export function undoHandover(): Promise<ApiResult<null>> {
  return call("/api/users/me/device-token", { method: "DELETE" }, noBodySchema);
}

// Mutating routes answer 204, so reading the body fails and yields null.
const noBodySchema = z.null();

const anyErrorBodySchema = z.object({ error: z.string() });

// A token that expired between being fetched and arriving is rejected once; a fresh one fixes it.
async function call<T>(
  path: string,
  init: Init,
  schema: z.ZodType<T>,
  maySend: (sessionToken: string | null) => boolean = () => true,
  readToken: typeof getSessionToken = getSessionToken,
): Promise<ApiResult<T>> {
  const token = await readToken();
  // Sent without a token, it would be answered for someone else: a list of blocks that is empty, and so
  // a blocked author's text on the page.
  if ((token === null && currentSession() !== null) || !maySend(token)) {
    return { ok: false, failure: { type: "network" } };
  }

  const result = await send(path, init, schema, token);
  if (token === null || result.ok || !isRefusedSession(result.failure)) {
    return result;
  }

  const fresh = await readToken({ fresh: true });
  if (fresh !== null) {
    return maySend(fresh)
      ? send(path, init, schema, fresh)
      : { ok: false, failure: { type: "network" } };
  }

  // Someone is still signed in, so the token had only expired and Clerk is out of reach.
  return currentSession() === null ? result : { ok: false, failure: { type: "network" } };
}

async function tokenWithin(limitMs: number, token: Promise<string | null>): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(resolve, limitMs, null);
  });
  try {
    return await Promise.race([token, late]);
  } finally {
    clearTimeout(timer);
  }
}

async function send<T>(
  path: string,
  init: Init,
  schema: z.ZodType<T>,
  sessionToken: string | null,
): Promise<ApiResult<T>> {
  let deviceHeaders: Record<string, string>;
  try {
    deviceHeaders = await storeAppHeaders(storeAppConnection);
  } catch {
    // Secure storage or the random source failed, so no request can go out, as when offline.
    return { ok: false, failure: { type: "network" } };
  }

  let response: Response;
  try {
    response = await fetch(apiUrl(path, storeAppConnection), {
      ...init,
      headers: {
        ...init.headers,
        ...deviceHeaders,
        [API_LEVEL_HEADER]: String(API_LEVEL),
        ...(sessionToken !== null && { Authorization: `Bearer ${sessionToken}` }),
      },
    });
  } catch {
    // React Native's fetch rejects with a plain Error ("Network request failed" or the
    // system's own message), not the TypeError a browser throws, so any rejection means the
    // request never got a response. Nothing here aborts a request.
    return { ok: false, failure: { type: "network" } };
  }

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const error = errorBodySchema.safeParse(body);
    if (!error.success) {
      return { ok: false, failure: unrecognisedError(response.status, body) };
    }

    const { data } = error;
    if (data.error === "client_outdated") {
      setClientOutdated(true);

      return { ok: false, failure: { type: "client_outdated" } };
    }
    if (data.error === "left_story") {
      const { participantId, displayName, opening, openingAuthorId, openingIsMine = false } = data;
      const needsCopyrightTerms = (data.missingLegalDocumentAcceptances ?? []).some(
        ({ legalDocumentId }) => legalDocumentId === COPYRIGHT_TERMS_ID,
      );

      return {
        ok: false,
        failure: {
          type: "left_story",
          participantId,
          displayName,
          opening,
          openingAuthorId,
          openingIsMine,
          openingRemoved: data.openingRemoved,
          suspended: data.suspended,
          needsCopyrightTerms,
        },
      };
    }

    if ("writerNames" in data) {
      const { opening, openingAuthorId, openingRemoved, writerNames } = data;

      return {
        ok: false,
        failure: {
          type: "not_participant",
          opening,
          openingAuthorId,
          openingRemoved,
          writerNames,
        },
      };
    }

    return {
      ok: false,
      failure: {
        type: "rejected",
        status: response.status,
        code: data.error,
        ...("field" in data && { field: data.field }),
      },
    };
  }

  const parsed = schema.safeParse(body);

  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, failure: { type: "unreadable", status: response.status } };
}

function unrecognisedError(status: number, body: unknown): ApiFailure {
  const parsed = anyErrorBodySchema.safeParse(body);
  // A known code that failed errorBodySchema is a malformed body, not a newer Worker's code.
  if (!parsed.success || errorCodeSchema.safeParse(parsed.data.error).success) {
    return { type: "unreadable", status };
  }

  return { type: "unknown_code", status, code: parsed.data.error };
}

async function storeAppPushTokenPath(token: string): Promise<string> {
  return `/api/store-app-push-tokens/${await storeAppPushTokenIdOf(token, platformSha256)}`;
}

async function pushSubscriptionPath(endpoint: string): Promise<string> {
  return `/api/push-subscriptions/${await pushSubscriptionIdOf(endpoint, platformSha256)}`;
}

function storyPath(storyId: string): string {
  return `/api/stories/${storyId}`;
}

function postJson(body: object): Init {
  return jsonRequest("POST", body);
}

function jsonRequest(method: "POST" | "PUT" | "PATCH" | "DELETE", body: object): Init {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}
