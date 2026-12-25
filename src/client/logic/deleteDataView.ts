import type { DeletionState } from "../services/dataDeletion";

/** Who is looking at the place that offers to delete. */
export interface Visitor {
  /** Whether Clerk has said who is signed in, or the wait for it has run out. */
  known: boolean;
  account: boolean;
  userId: string | null;
  /** Whether the server holds anything of theirs. */
  holdsData: boolean;
}

export interface DeleteDataView {
  message: string | null;
  label: string;
  busy: boolean;
  press: "ask" | "retry" | "signIn" | "none";
  appleSteps: boolean;
}

const FAILED = "Couldn’t finish deleting. Some of it may already be gone. Try again.";

const SIGNED_OUT =
  "You were signed out before the deletion was confirmed. Sign in to check, and delete your account if your stories are still there.";

const DEVICE_UNCONFIRMED =
  "The deletion couldn’t be confirmed. If you have an account, your stories may be in it. Sign in to check.";

/** What that place shows, or null for nothing. */
export function deleteDataView(deletion: DeletionState, visitor: Visitor): DeleteDataView | null {
  const quiet = { message: null, busy: false, appleSteps: false };
  const { known, account, userId, holdsData } = visitor;

  // A deletion keeps its place, whatever the server now holds.
  if (deletion.type === "deleting") {
    return { ...quiet, label: "Deleting…", busy: true, press: "none" };
  }
  if (deletion.type === "signedOut") {
    const { account: wasAccount, apple } = deletion;

    return {
      ...quiet,
      message: wasAccount ? SIGNED_OUT : DEVICE_UNCONFIRMED,
      label: "Sign in to check",
      press: "signIn",
      appleSteps: apple,
    };
  }
  // A failure another person was left with says nothing to this one, who is asked first.
  if (deletion.type === "failed" && deletion.userId === (account ? userId : null)) {
    return { ...quiet, message: FAILED, label: "Try again", press: "retry" };
  }
  if (!known || (!account && !holdsData)) {
    return null;
  }

  return { ...quiet, label: account ? "Delete my account" : "Delete my data", press: "ask" };
}
