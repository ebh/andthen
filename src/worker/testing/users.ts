import { displayNameKey } from "../../shared/validation";
import { hashBrowserToken } from "../http/cookies";
import type { MergeReason, NewDisplayName } from "../db/typeSchemas";
import { findUserByBrowserTokenHash } from "../db/userRepo";
import type { Browser } from "./browser";

/**
 * Adds an anonymous user straight to D1 and returns its ID, which is `id` itself. `displayName`
 * gives the user a name, with its lowercase form as the key.
 */
export async function insertUser(
  db: Env["DB"],
  id: string,
  displayName: string | null = null,
): Promise<string> {
  await db
    .prepare(
      `INSERT INTO users (id, browser_token_hash, display_name, display_name_key, created_at)
       VALUES (?, ?, ?, ?, 0)`,
    )
    .bind(id, `hash-of-${id}`, displayName, displayName?.toLowerCase() ?? null)
    .run();

  return id;
}

/** A name as the routes hand it to the repo, for one story unless `useDisplayNameIn` says more. */
export function displayNameInput(
  displayName: string,
  useDisplayNameIn: NewDisplayName["useDisplayNameIn"] = "this_story",
): NewDisplayName {
  return { displayName, displayNameKey: displayNameKey(displayName), useDisplayNameIn };
}

/** The ID of the user a browser's token names; the browser must have a cookie. */
export async function userIdOf(db: Env["DB"], browser: Browser): Promise<string> {
  const token = browser.cookies.get("andthen_bt");
  if (token === undefined) {
    throw new Error("The browser has no cookie");
  }

  const user = await findUserByBrowserTokenHash(db, await hashBrowserToken(token));
  if (user === null) {
    throw new Error("The browser's token names no user");
  }

  return user.id;
}

/** A merge because this device signed in. */
export function signInOn(deviceTokenHash: string): MergeReason {
  return { type: "sign_in", deviceTokenHash, now: 0 };
}

/** The same, of a device whose token the test gives to nobody. */
export const SIGN_IN = signInOn("hash-of-the-device-that-signs-in");
