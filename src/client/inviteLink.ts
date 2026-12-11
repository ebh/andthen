import type { StoreAppConnection } from "./deviceTokenSource";
import { storeAppConnection } from "./storeAppConnection";

/**
 * The address a story is shared at. On the web it opens the story in a browser. A store app shares
 * the app's own `andthen://` link instead, because the https link opens Safari, whose device
 * identity is separate from the app's, so a story joined there never appears in the app.
 * Temporary: universal links (#114) let the https link open the app, and this goes.
 */
export function inviteLinkUrl(
  storyId: string,
  connection: StoreAppConnection | null = storeAppConnection,
): string {
  return connection === null ? `${window.location.origin}/${storyId}` : `andthen://${storyId}`;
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
