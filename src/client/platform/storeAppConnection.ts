import { deviceTokenSchema } from "../../shared/deviceToken";
import type { StoreAppConnection } from "../services/deviceTokenSource";

/** The web has no store-app connection: it reaches the Worker on its own origin, with its cookie. */
export const storeAppConnection: StoreAppConnection | null = null;

/** A browser's token is a cookie that only the Worker can take back, which it does itself. */
export function forgetDeviceToken(): Promise<void> {
  return Promise.resolve();
}

/**
 * Gives the browser `token` as its device token cookie, as the Worker does on `http://localhost`.
 * Only a development link calls it. A script cannot overwrite the Worker's HttpOnly cookie, so it
 * works only in a browser that has none yet, such as a private window or a new browser context.
 */
export function replaceDeviceToken(token: string): Promise<void> {
  const valid = deviceTokenSchema.parse(token);
  document.cookie = `andthen_bt=${valid}; path=/; SameSite=Lax`;

  return Promise.resolve();
}
