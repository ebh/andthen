import { describe, expect, it } from "vitest";

import { deleteDataView, type Visitor } from "./deleteDataView";

const ANA: Visitor = { known: true, account: true, userId: "user_ana", holdsData: true };
const DEVICE: Visitor = { known: true, account: false, userId: null, holdsData: true };
const FAILED = "Couldn’t finish deleting. Some of it may already be gone. Try again.";

describe("deleteDataView", () => {
  it("offers nothing until sign-in is known or given up on, or when nothing is held", () => {
    expect(deleteDataView({ type: "idle" }, { ...DEVICE, known: false })).toBeNull();
    expect(deleteDataView({ type: "idle" }, { ...DEVICE, holdsData: false })).toBeNull();
    expect(deleteDataView({ type: "idle" }, DEVICE)).toMatchObject({
      label: "Delete my data",
      press: "ask",
      message: null,
    });
    expect(deleteDataView({ type: "idle" }, { ...ANA, holdsData: false })).toMatchObject({
      label: "Delete my account",
      press: "ask",
    });
  });

  it("keeps its place while deleting, whoever is there", () => {
    const nobody = { ...DEVICE, known: false, holdsData: false };

    expect(deleteDataView({ type: "deleting" }, nobody)).toMatchObject({
      label: "Deleting…",
      busy: true,
      press: "none",
    });
  });

  it("offers a retry only to whoever was left with the failure", () => {
    const failed = { type: "failed", userId: "user_ana", apple: true } as const;

    expect(deleteDataView(failed, ANA)).toMatchObject({
      message: FAILED,
      label: "Try again",
      press: "retry",
      appleSteps: false,
    });
    expect(deleteDataView(failed, { ...ANA, userId: "user_ben" })).toMatchObject({
      message: null,
      press: "ask",
    });
    expect(deleteDataView(failed, DEVICE)).toMatchObject({ message: null, press: "ask" });
  });

  it("offers sign-in, and Apple’s steps to whoever needs them, after a sign-out", () => {
    const nothingHeld = { ...DEVICE, holdsData: false };

    expect(deleteDataView({ type: "signedOut", account: true, apple: true }, nothingHeld)).toEqual({
      message:
        "You were signed out before the deletion was confirmed. Sign in to check, and delete your account if your stories are still there.",
      label: "Sign in to check",
      busy: false,
      press: "signIn",
      appleSteps: true,
    });
    expect(
      deleteDataView({ type: "signedOut", account: false, apple: false }, nothingHeld),
    ).toMatchObject({
      message:
        "The deletion couldn’t be confirmed. If you have an account, your stories may be in it. Sign in to check.",
      label: "Sign in to check",
      appleSteps: false,
    });
  });
});
