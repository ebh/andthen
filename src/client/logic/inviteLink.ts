import type { StoreAppConnection } from "../services/deviceTokenSource";
import { storeAppConnection } from "../platform/storeAppConnection";

/**
 * The address a story is shared at: the same https link everywhere. On iOS with the app installed,
 * a universal link opens it in the app; otherwise it opens the web app in a browser.
 */
export function inviteLinkUrl(
  storyId: string,
  connection: StoreAppConnection | null = storeAppConnection,
): string {
  return `${connection?.origin ?? window.location.origin}/${storyId}`;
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
