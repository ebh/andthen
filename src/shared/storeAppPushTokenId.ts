import { pushSubscriptionIdOf } from "./pushSubscriptionId";

/**
 * The ID of an store app push token: the SHA-256 of the token as 64 lowercase hex characters, made the
 * way a push subscription's ID is. The path carries the hash so the token stays out of URLs and
 * logs, and the Worker refuses a path that does not match the body.
 */
export function storeAppPushTokenIdOf(token: string): Promise<string> {
  return pushSubscriptionIdOf(token);
}
