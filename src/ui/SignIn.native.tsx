import { Redirect } from "expo-router";

/**
 * Clerk's prebuilt form is web-only, and the store apps have no sign-in until #79, so a deep link
 * to `/sign-in` lands on the home page.
 */
export function SignIn() {
  return <Redirect href="/" />;
}
