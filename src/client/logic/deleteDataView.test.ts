import { describe, expect, it } from "vitest";

import { deleteDataView, deletionOutcome, type Visitor } from "./deleteDataView";

const ANA: Visitor = { known: true, account: true, userId: "user_ana", holdsData: true };
const DEVICE: Visitor = { known: true, account: false, userId: null, holdsData: true };
const FAILED = "Couldn’t finish deleting. Some of it may already be gone. Try again.";
const SIGNED_OUT =
  "You were signed out before the deletion was confirmed. Sign in to check. If your stories are still there, delete your account in Settings.";
const failed = { type: "failed", userId: "user_ana", apple: true } as const;
const signedOut = { type: "signedOut", account: true, apple: true } as const;
const deviceSignedOut = { type: "signedOut", account: false, apple: false } as const;

describe("deleteDataView", () => {
  it("offers nothing until sign-in is known or given up on, or when nothing is held", () => {
    expect(deleteDataView({ type: "idle" }, { ...DEVICE, known: false })).toBeNull();
    expect(deleteDataView({ type: "idle" }, { ...DEVICE, holdsData: false })).toBeNull();
    expect(deleteDataView({ type: "idle" }, DEVICE)).toEqual({
      content: {
        lead: null,
        notes: [],
        action: {
          press: "delete",
          label: "Delete my data",
          labels: ["Delete my data", "Deleting…", "Try again"],
          busy: false,
          destructive: true,
        },
        problem: null,
      },
      press: "ask",
      appleSteps: false,
      alert: null,
    });
    expect(deleteDataView({ type: "idle" }, { ...ANA, holdsData: false })).toMatchObject({
      content: { action: { label: "Delete my account" } },
      press: "ask",
    });
  });

  it("keeps its place while deleting, whoever is there", () => {
    const nobody = { ...DEVICE, known: false, holdsData: false };

    expect(deleteDataView({ type: "deleting" }, nobody)).toMatchObject({
      content: { action: { press: "delete", label: "Deleting…", busy: true } },
      press: "none",
      appleSteps: false,
      alert: null,
    });
  });

  it("offers a retry only to whoever was left with the failure", () => {
    expect(deleteDataView(failed, ANA)).toMatchObject({
      content: { problem: FAILED, action: { press: "delete", label: "Try again", busy: false } },
      press: "retry",
      appleSteps: false,
      alert: {
        title: "Couldn’t finish deleting",
        description: "Some of it may already be gone.",
        agree: "Try again",
        destructive: true,
      },
    });
    const asked = { content: { problem: null }, press: "ask", alert: null };
    expect(deleteDataView(failed, { ...ANA, userId: "user_ben" })).toMatchObject(asked);
    expect(deleteDataView(failed, DEVICE)).toMatchObject(asked);
  });

  it("offers sign-in, and Apple’s steps to whoever needs them, after a sign-out", () => {
    const nothingHeld = { ...DEVICE, holdsData: false };

    expect(deleteDataView(signedOut, nothingHeld)).toEqual({
      content: {
        lead: null,
        notes: [],
        action: {
          press: "delete",
          label: "Sign in to check",
          labels: ["Sign in to check"],
          busy: false,
        },
        problem: SIGNED_OUT,
      },
      press: "signIn",
      appleSteps: true,
      alert: {
        title: "Couldn’t confirm the deletion",
        description: SIGNED_OUT,
        agree: "Sign in to check",
        destructive: false,
      },
    });
    expect(deleteDataView(deviceSignedOut, nothingHeld)).toMatchObject({
      content: {
        problem:
          "Couldn’t confirm the deletion. If you have an account, your stories may be in it. Sign in to check.",
      },
      press: "signIn",
      appleSteps: false,
      alert: {
        description: "If you have an account, your stories may be in it. Sign in to check.",
      },
    });
  });
});

describe("deletionOutcome", () => {
  it("says how a deletion ended, and nothing of one that has not", () => {
    const done = { type: "done", apple: false } as const;
    const unfinished = { text: "Couldn’t finish deleting.", link: "Open Settings" };

    expect(deletionOutcome({ ...done, account: true })).toEqual({
      text: "Your account is deleted.",
      link: null,
    });
    expect(deletionOutcome({ ...done, account: false })).toEqual({
      text: "Your data is deleted.",
      link: null,
    });
    // Only what the person must do at Apple is left to read.
    expect(deletionOutcome({ ...done, account: true, apple: true })?.link).toBe("See details");
    expect(deletionOutcome(failed)).toEqual(unfinished);
    // Signed out before the answer, so it may well have gone through.
    const unconfirmed = { text: "Couldn’t confirm the deletion.", link: "Open Settings" };
    expect(deletionOutcome(signedOut)).toEqual(unconfirmed);
    expect(deletionOutcome(deviceSignedOut)).toEqual(unconfirmed);
    expect(deletionOutcome({ type: "signedInMeanwhile" })).toEqual(unfinished);
    expect(deletionOutcome({ type: "idle" })).toBeNull();
    expect(deletionOutcome({ type: "deleting" })).toBeNull();
  });
});
