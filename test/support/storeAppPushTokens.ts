import { z } from "zod";

import { webSha256 } from "../../src/shared/pushSubscriptionId";
import { storeAppPushTokenIdOf } from "../../src/shared/storeAppPushTokenId";
import type { Browser } from "./browser";

const STORE_APP_PUSH_TOKENS = "/api/store-app-push-tokens";

const bodyWithTokenSchema = z.object({ token: z.string() });

type Options = Parameters<Browser["put"]>[2];

/**
 * PUTs `body` at the path its token names. A body with no token goes to the path of the empty
 * token, so a test of a bad body still reaches the body check.
 */
export async function putStoreAppPushToken(
  browser: Browser,
  body: unknown,
  options?: Options,
): Promise<Response> {
  const parsed = bodyWithTokenSchema.safeParse(body);
  const token = parsed.success ? parsed.data.token : "";

  return browser.put(
    `${STORE_APP_PUSH_TOKENS}/${await storeAppPushTokenIdOf(token, webSha256)}`,
    body,
    options,
  );
}

/** DELETEs the store app push token `token`, with no body. */
export async function deleteStoreAppPushToken(
  browser: Browser,
  token: string,
  options?: Options,
): Promise<Response> {
  return browser.delete(
    `${STORE_APP_PUSH_TOKENS}/${await storeAppPushTokenIdOf(token, webSha256)}`,
    undefined,
    options,
  );
}
