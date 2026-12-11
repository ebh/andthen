/**
 * The store apps have no sign-in yet: Clerk's development key, which the first builds carry, is
 * rejected by the production Worker, and its prebuilt form is web-only. Until #79 brings sign-in
 * to the apps, this renders nothing, so the home page never links to `/sign-in`.
 */
export function SignInStatus() {
  return null;
}
