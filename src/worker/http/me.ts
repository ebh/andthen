import { DEVICE_TOKEN_HEADER, deviceTokenSchema } from "../../shared/deviceToken";
import { readOfferedSubprotocols } from "../../shared/liveSubprotocol";
import {
  hashBrowserToken,
  hashClerkUserId,
  readDeviceToken,
  readOrIssueDeviceToken,
} from "./cookies";
import {
  createAccountUser,
  createAnonymousUser,
  findUserByBrowserTokenHash,
  findUserByClerkUserId,
} from "../db/userRepo";
import type { UserRow } from "../db/rows";
import { ApiError, isWebSocketUpgrade, NO_TOKEN_CHALLENGE, type AppContext } from "./http";
import { newId } from "../ids";
import type { SessionVerifier } from "./sessionToken";

export interface MeDeps {
  /** The clock, in epoch milliseconds. */
  now: () => number;
  /** The verifier for this request's bindings; tests use the real one with a test key. */
  sessionVerifier: (env: Env) => SessionVerifier;
}

/** A session token that passed verification. */
export interface VerifiedSession {
  clerkUserId: string;
}

/**
 * The user making the request, or null when there is none. Never creates a user or a cookie.
 *
 * A session token decides alone: the browser token is not consulted, so a rejected token can't
 * quietly turn a signed-in request into an anonymous one. Throws `invalid_session_token` for a
 * token that is present and bad.
 */
export async function resolveMe(c: AppContext, deps: MeDeps): Promise<UserRow | null> {
  const session = await findSession(c, deps);
  if (session !== null) {
    return findUserByClerkUserId(c.env.DB, session.clerkUserId);
  }

  return findDeviceUser(c);
}

/**
 * The user making the request, created when there is none yet. A session token makes an account
 * user; no token makes an anonymous user and issues the browser token in a `Set-Cookie` header
 * when the browser has none. For writes that may start a person's history. Throws
 * `invalid_session_token` for the session of a deleted account, which may still verify.
 */
export async function requireOrCreateMe(c: AppContext, deps: MeDeps): Promise<UserRow> {
  const session = await findSession(c, deps);
  if (session !== null) {
    return (
      (await findUserByClerkUserId(c.env.DB, session.clerkUserId)) ??
      newAccountUser(c, deps, session)
    );
  }

  const browserTokenHash = await hashBrowserToken(readOrIssueDeviceToken(c));

  return (
    (await findUserByBrowserTokenHash(c.env.DB, browserTokenHash)) ??
    createAnonymousUser(c.env.DB, { id: newId(), browserTokenHash, createdAt: deps.now() })
  );
}

/**
 * Makes the user of a signed-in account that has none. Throws `invalid_session_token` for a deleted
 * account.
 */
export async function newAccountUser(
  c: AppContext,
  deps: MeDeps,
  { clerkUserId }: VerifiedSession,
): Promise<UserRow> {
  const user = await createAccountUser(c.env.DB, {
    id: newId(),
    clerkUserId,
    clerkUserIdHash: await hashClerkUserId(clerkUserId),
    createdAt: deps.now(),
  });
  if (user === null) {
    throw new ApiError("invalid_session_token");
  }

  return user;
}

/**
 * The user a request must have to reach what is theirs; throws `not_found` when it has none, as
 * a user with nothing stored has nothing to find. Never creates one.
 */
export async function requireMe(c: AppContext, deps: MeDeps): Promise<UserRow> {
  const me = await resolveMe(c, deps);
  if (me === null) {
    throw new ApiError("not_found");
  }

  return me;
}

/** The verified session token of a request that must be signed in; throws 401 when it has none. */
export async function requireSession(c: AppContext, deps: MeDeps): Promise<VerifiedSession> {
  const session = await findSession(c, deps);
  if (session === null) {
    throw new ApiError("invalid_session_token", NO_TOKEN_CHALLENGE);
  }

  return session;
}

/** The hash of this device's token, or null when the request has none. */
export async function findDeviceTokenHash(c: AppContext): Promise<string | null> {
  const token = readDeviceToken(c);

  return token === null ? null : hashBrowserToken(token);
}

/**
 * The hash of a store app's device token, for what only an app may ask. Throws `bad_request` for a
 * browser, which sends none in a header.
 */
export async function requireStoreAppTokenHash(c: AppContext): Promise<string> {
  const tokenHash = await findDeviceTokenHash(c);
  if (tokenHash === null || c.req.header(DEVICE_TOKEN_HEADER) === undefined) {
    throw new ApiError("bad_request");
  }

  return tokenHash;
}

/**
 * The user this device's token names, whether or not the request also carries a session token.
 * Null when it has no token or the token names no user.
 */
export async function findDeviceUser(c: AppContext): Promise<UserRow | null> {
  const tokenHash = await findDeviceTokenHash(c);

  return tokenHash === null ? null : findUserByBrowserTokenHash(c.env.DB, tokenHash);
}

/**
 * The request's verified session token, or null when it carries none. A token that is present and
 * bad throws `invalid_session_token`.
 */
export async function findSession(c: AppContext, deps: MeDeps): Promise<VerifiedSession | null> {
  const token = readSessionToken(c);
  if (token === null) {
    return null;
  }

  const verdict = await deps.sessionVerifier(c.env)(token, {
    origin: new URL(c.req.url).origin,
    fromStoreApp: deviceTokenSchema.safeParse(c.req.header(DEVICE_TOKEN_HEADER)).success,
  });
  if (verdict.type === "rejected") {
    console.warn(`Session token rejected: ${verdict.reason}`);
    throw new ApiError("invalid_session_token");
  }

  return { clerkUserId: verdict.clerkUserId };
}

const BEARER_HEADER = /^Bearer (\S+)$/i;

// A browser can't set headers on a WebSocket, so the live socket carries it in its subprotocols.
function readSessionToken(c: AppContext): string | null {
  const header = c.req.header("Authorization");
  if (header === undefined) {
    return isWebSocketUpgrade(c)
      ? readOfferedSubprotocols(c.req.header("Sec-WebSocket-Protocol")).sessionToken
      : null;
  }

  const token = BEARER_HEADER.exec(header)?.[1];
  if (token === undefined) {
    throw new ApiError("invalid_session_token");
  }

  return token;
}
