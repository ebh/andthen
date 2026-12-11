import type { StoreAppConnection } from "./deviceTokenSource";
import { storeAppConnection } from "./storeAppConnection";

/**
 * The address a story is shared at, which opens the story in a browser. A store app has no page
 * origin, but the Worker serves the web app on the same origin as its API.
 */
export function inviteLinkUrl(
  storyId: string,
  connection: StoreAppConnection | null = storeAppConnection,
): string {
  const origin = connection === null ? window.location.origin : connection.origin;

  return `${origin}/${storyId}`;
}

/**
 * What the system share sheet is given. iOS shares `url` as a link and `message` as plain text;
 * Android has no `url`. Giving both makes some share targets show the link twice.
 */
export function shareContent(
  url: string,
  platformOS: string,
): { url: string } | { message: string } {
  return platformOS === "ios" ? { url } : { message: url };
}
