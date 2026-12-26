import { createBrowser, type Browser } from "./browser";

export const MODERATION_SECRET = "a-moderation-secret-for-the-tests";

/** The owner's command: the secret as a bearer token on every request, and no `Origin`. */
export function createModerator(app: Parameters<typeof createBrowser>[0], env: Env): Browser {
  const withSecret = { ...env, MODERATION_SECRET };
  const moderator = createBrowser(app, withSecret);
  moderator.sessionToken = MODERATION_SECRET;
  const { post } = moderator;
  moderator.post = (path, body, options) => post(path, body, { origin: null, ...options });

  return moderator;
}
