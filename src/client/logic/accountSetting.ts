import type { SignOutState } from "../services/signOut";
import type { SettingsGroupContent } from "./settingsGroup";
import { OPEN_SETTINGS, type SettingsOutcome } from "./settingsOutcome";

/** What the settings page knows of who is signed in. */
export type AccountSetting =
  | { type: "loading" }
  /** `justNow` when they signed out while the page has been open. */
  | { type: "signedOut"; justNow: boolean }
  | {
      type: "signedIn";
      /** Null until Clerk has said. */
      email: string | null;
      signOut: SignOutState;
      /** Whether their account is being deleted, which signs them out itself. */
      deleting: boolean;
    };

const SIGN_OUT = "Sign out";
const SIGNING_OUT = "Signing out…";
const FAILED = "Couldn’t sign out.";
const ALERTS_LOST = "Your turn notifications are now off.";
export const SIGNED_OUT = "You’re signed out.";

export function accountSettingView(setting: AccountSetting): SettingsGroupContent {
  switch (setting.type) {
    case "loading": {
      return { ...NOTHING, lead: { text: "Loading…", is: "loading" } };
    }
    case "signedOut": {
      return {
        ...NOTHING,
        lead: setting.justNow ? { text: SIGNED_OUT, is: "answer" } : null,
        notes: ["An account keeps your stories on all your devices."],
      };
    }
    default: {
      const { email, signOut, deleting } = setting;
      const signingOut = signOut.type === "signingOut";

      return {
        ...NOTHING,
        lead: { text: email ?? "Signed in", is: "fact" },
        action: {
          press: "signOut",
          label: signingOut ? SIGNING_OUT : SIGN_OUT,
          labels: [SIGN_OUT, SIGNING_OUT],
          busy: signingOut,
          disabled: deleting,
        },
        problem: signOutProblem(signOut),
      };
    }
  }
}

/** What a sign-out that did not work out has to say, or null for one that has nothing to. */
export function signOutProblem(signOut: SignOutState): string | null {
  if (signOut.type !== "failed") {
    return null;
  }

  return [FAILED, "Try again.", ...(signOut.alertsLost ? [ALERTS_LOST] : [])].join(" ");
}

/** The same for someone on another page. */
export function signOutOutcome(signOut: SignOutState): SettingsOutcome | null {
  if (signOut.type !== "failed") {
    return null;
  }

  return {
    text: [FAILED, ...(signOut.alertsLost ? [ALERTS_LOST] : [])].join(" "),
    link: OPEN_SETTINGS,
  };
}

const NOTHING: SettingsGroupContent = { lead: null, notes: [], action: null, problem: null };

/** The tallest view, so a page that keeps room for it holds still as someone signs in or out. */
export const TALLEST_ACCOUNT_VIEWS: readonly SettingsGroupContent[] = [
  accountSettingView({
    type: "signedIn",
    email: null,
    signOut: { type: "failed", alertsLost: false },
    deleting: false,
  }),
];
