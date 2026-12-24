import type { ClerkProviderProps } from "@clerk/expo";

/**
 * Our words for Clerk's web form. With two providers Clerk shortens their buttons to "Apple" and
 * "Google", which both companies' button rules forbid, so the short form is written out in full.
 * `formButtonPrimary` is one key for every step, so its words must fit them all.
 */
export const clerkText = {
  socialButtonsBlockButtonManyInView: "Continue with {{provider|titleize}}",
  formButtonPrimary: "Continue",
  formFieldLabel__emailAddress: "Email",
  formFieldInputPlaceholder__emailAddress: "",
  formFieldInputPlaceholder__signUpPassword: "",
  signIn: {
    start: {
      titleCombined: "Sign in to And\u00A0then",
      subtitleCombined:
        "Open your stories on any device. New here? Continue and you’ll get an account.",
    },
    emailCode: { title: "Check your email", subtitle: "Enter the code sent to" },
  },
  signUp: {
    start: {
      subtitleCombined: "Choose a password to finish.",
    },
    emailCode: { title: "Check your email", subtitle: "Enter the code sent to" },
  },
} satisfies ClerkProviderProps["localization"];
