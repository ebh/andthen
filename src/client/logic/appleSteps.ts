/** Apple's page on removing an app from an Apple Account. */
export const APPLE_HELP = {
  href: "https://support.apple.com/en-us/102571",
  label: "Apple’s help page",
};

// A non-breaking space, so that the name never wraps.
const APP_NAME = "And\u00A0then";

export const APPLE_STEPS_TITLE = `Remove ${APP_NAME} from your Apple Account`;

/** How someone who signed in with Apple removes the app there, which only they can do. */
export const APPLE_STEPS = [
  `Your Apple Account may still list “${APP_NAME}”, and only you can remove it.`,
  `On iPhone or iPad, open Settings and tap your name. Tap Sign in with Apple, choose “${APP_NAME}”, and tap Delete.`,
  `On the web, go to account.apple.com. Open Sign-In & Security, choose Sign in with Apple, and remove “${APP_NAME}”.`,
] as const;
