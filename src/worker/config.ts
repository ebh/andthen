import { z } from "zod";

/** Largest request body the API accepts, checked before any parsing. */
export const MAX_BODY_BYTES = 8 * 1024;

export const BROWSER_TOKEN_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

/**
 * Live sockets one story holds for people who are not in it: in all, and from one network address.
 * A socket past either is refused, and the sockets of its writers are never counted.
 */
export const NON_PARTICIPANT_SOCKETS_PER_STORY = 200;
export const NON_PARTICIPANT_SOCKETS_PER_ADDRESS = 50;

/** Fresh story IDs to try before giving up; a collision is rare, so several in a row is a bug. */
export const STORY_ID_ATTEMPTS = 5;

/**
 * Times a merge or a suspension reloads a story and tries to leave it for a user, when other writes
 * keep moving the turn.
 */
export const LEAVE_ATTEMPTS = 3;

/** Times a passage's send that can be repeated reads the story and tries to save. */
export const SEND_ATTEMPTS = 3;

/** Times a request about someone starting or stopping to write reads the story and tries to save. */
export const WRITING_ATTEMPTS = 3;

/**
 * Times the account route reads the device user and merges it, when the device user was named
 * between the read and the merge.
 */
export const MERGE_ATTEMPTS = 2;

/**
 * Browsers, and installed apps, that one user is pushed to: the last saved of each. Saving one more
 * drops the one saved longest ago, which keeps a story's pushes inside a Free plan request.
 */
export const PUSH_DEVICES_PER_USER = 3;

/**
 * Browsers one request pushes to. Encrypting and signing each takes about 0.5 ms of CPU, and a Free
 * plan request has 10 ms, so this leaves about half for the rest of the request.
 */
export const MAX_BROWSER_PUSHES_PER_REQUEST = 12;

/**
 * Stories one request takes users out of, for a suspension or a deletion, so that its work stays
 * bounded. Each can hand one writer the turn, so no more than the browsers a request pushes to,
 * which leaves every one of them a push.
 */
export const SUSPENSION_LEAVES_PER_REQUEST = MAX_BROWSER_PUSHES_PER_REQUEST;

/**
 * Times a deletion reads the requester's users and empties them, when another request changes them
 * meanwhile.
 */
export const DELETION_ATTEMPTS = 3;

/** Suggestion requests one participant may make in any rolling SUGGESTION_WINDOW_MS. */
export const SUGGESTION_LIMIT = 3;

export const SUGGESTION_WINDOW_MS = 60 * 60 * 1000;

/**
 * Reports of suggestions one user may make from one story in any rolling
 * SUGGESTION_REPORT_WINDOW_MS. Their text can't be checked, so this bounds what a made-up one
 * can send to the owner's inbox.
 */
export const SUGGESTION_REPORT_LIMIT = 10;

export const SUGGESTION_REPORT_WINDOW_MS = 60 * 60 * 1000;

/** How long a request waits for the model, including its one retry. */
export const SUGGESTION_TIMEOUT_MS = 25_000;

/** Supports JSON-schema output (docs/constraints.md). Any model set in `AI_MODEL` must too. */
export const DEFAULT_AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

const aiConfigSchema = z.object({
  AI_PROVIDER: z.enum(["workers-ai", "fake"]),
  AI_MODEL: z.string().min(1).default(DEFAULT_AI_MODEL),
});

export type AiConfig = z.infer<typeof aiConfigSchema>;

/** Throws an error naming the bad variable, so a misconfigured deploy fails loudly. */
export function parseAiConfig(vars: { AI_PROVIDER: unknown; AI_MODEL?: unknown }): AiConfig {
  const parsed = aiConfigSchema.safeParse({
    AI_PROVIDER: vars.AI_PROVIDER,
    AI_MODEL: vars.AI_MODEL,
  });
  if (!parsed.success) {
    throw new Error(`Invalid AI config: ${z.prettifyError(parsed.error)}`);
  }

  return parsed.data;
}

/** Names the sender to a push service, which uses it to contact the app's operator (RFC 8292). */
export const VAPID_SUBJECT = "https://andthen.page";

// A P-256 public key is 65 bytes (87 base64url characters); a private scalar is 32 bytes (43).
const vapidPublicKeySchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{87}$/, "expected 87 base64url characters");
const vapidPrivateKeySchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/, "expected 43 base64url characters");

const vapidPublicConfigSchema = z.object({ VAPID_PUBLIC_KEY: vapidPublicKeySchema });
const vapidConfigSchema = vapidPublicConfigSchema.extend({
  VAPID_PRIVATE_KEY: vapidPrivateKeySchema,
});

export interface VapidConfig {
  subject: string;
  publicKey: string;
  privateKey: string;
}

/**
 * The public VAPID key, for a route that only hands it to a browser. A plain var in
 * `wrangler.jsonc`. Throws an error naming the variable when it is missing or malformed.
 */
export function parseVapidPublicKey(env: object): string {
  const parsed = vapidPublicConfigSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid VAPID config: ${z.prettifyError(parsed.error)}`);
  }

  return parsed.data.VAPID_PUBLIC_KEY;
}

/**
 * Both VAPID keys, to sign a push. The private key is a Worker secret, so the generated `Env`
 * type does not list it (`wrangler types` runs without secrets in CI): read it from the object,
 * not from a typed property. The error names the variable and never echoes a value.
 */
export function parseVapidConfig(env: object): VapidConfig {
  const parsed = vapidConfigSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid VAPID config: ${z.prettifyError(parsed.error)}`);
  }

  return {
    subject: VAPID_SUBJECT,
    publicKey: parsed.data.VAPID_PUBLIC_KEY,
    privateKey: parsed.data.VAPID_PRIVATE_KEY,
  };
}
