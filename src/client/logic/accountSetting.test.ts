import { describe, expect, it } from "vitest";

import {
  TALLEST_ACCOUNT_VIEWS,
  accountSettingView,
  signOutOutcome,
  type AccountSetting,
} from "./accountSetting";

const SIGNED_IN: Extract<AccountSetting, { type: "signedIn" }> = {
  type: "signedIn",
  email: "ana@example.com",
  signOut: { type: "idle" },
  deleting: false,
};
const SIGN_OUT = {
  press: "signOut",
  label: "Sign out",
  labels: ["Sign out", "Signing out…"],
  busy: false,
  disabled: false,
};

describe("accountSettingView", () => {
  it("offers nothing while it loads", () => {
    expect(accountSettingView({ type: "loading" })).toEqual({
      lead: { text: "Loading…", is: "loading" },
      notes: [],
      action: null,
      problem: null,
    });
  });

  it.each([
    [false, null],
    [true, { text: "You’re signed out.", is: "answer" }],
  ])("says what signing in is for, and that they signed out if just now (%s)", (justNow, lead) => {
    expect(accountSettingView({ type: "signedOut", justNow })).toEqual({
      lead,
      notes: ["An account keeps your stories on all your devices."],
      action: null,
      problem: null,
    });
  });

  it("says who is signed in and offers to sign out", () => {
    expect(accountSettingView(SIGNED_IN)).toEqual({
      lead: { text: "ana@example.com", is: "fact" },
      notes: [],
      action: SIGN_OUT,
      problem: null,
    });
    expect(accountSettingView({ ...SIGNED_IN, email: null }).lead?.text).toBe("Signed in");
  });

  it("says that it is signing out, that it could not, and holds it during a deletion", () => {
    expect(accountSettingView({ ...SIGNED_IN, signOut: { type: "signingOut" } }).action).toEqual({
      ...SIGN_OUT,
      label: "Signing out…",
      busy: true,
    });
    const failed = (alertsLost: boolean) =>
      accountSettingView({ ...SIGNED_IN, signOut: { type: "failed", alertsLost } }).problem;
    expect(failed(false)).toBe("Couldn’t sign out. Try again.");
    expect(failed(true)).toBe("Couldn’t sign out. Try again. Your turn notifications are now off.");
    expect(accountSettingView({ ...SIGNED_IN, deleting: true }).action?.disabled).toBe(true);
  });

  it("keeps room for the view with everything on it", () => {
    expect(TALLEST_ACCOUNT_VIEWS).toEqual([
      {
        lead: { text: "Signed in", is: "fact" },
        notes: [],
        action: SIGN_OUT,
        problem: "Couldn’t sign out. Try again.",
      },
    ]);
  });
});

describe("signOutOutcome", () => {
  it("says on another page that signing out failed, and what it took with it", () => {
    expect(signOutOutcome({ type: "failed", alertsLost: false })).toEqual({
      text: "Couldn’t sign out.",
      link: "Open Settings",
    });
    expect(signOutOutcome({ type: "failed", alertsLost: true })?.text).toBe(
      "Couldn’t sign out. Your turn notifications are now off.",
    );
    expect(signOutOutcome({ type: "signingOut" })).toBeNull();
  });
});
