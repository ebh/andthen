import { pushSubscriptionIdOf, type Sha256 } from "./pushSubscriptionId.ts";

/**
 * The ID of an store app push token: the SHA-256 of the token as 64 lowercase hex characters, made the
 * way a push subscription's ID is. The path carries the hash so the token stays out of URLs and
 * logs, and the Worker refuses a path that does not match the body. The store apps pass their own
 * digest, because Hermes has no Web Crypto.
 */
export function storeAppPushTokenIdOf(token: string, sha256: Sha256): Promise<string> {
  return pushSubscriptionIdOf(token, sha256);
}
