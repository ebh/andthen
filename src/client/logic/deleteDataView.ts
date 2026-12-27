import type { DeletionState } from "../services/dataDeletion";
import type { SettingsGroupContent } from "./settingsGroup";
import { OPEN_SETTINGS, type SettingsOutcome } from "./settingsOutcome";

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
  content: SettingsGroupContent;
  /** What a press of the action does. */
  press: "ask" | "retry" | "signIn" | "none";
  appleSteps: boolean;
  /** A failure in the words of the platform's own alert, whose button does what the action does. */
  alert: DeletionAlert | null;
}

export interface DeletionAlert {
  title: string;
  description: string;
  agree: string;
  destructive: boolean;
}

const FAILED_TITLE = "Couldn’t finish deleting";
const FAILED_MEANS = "Some of it may already be gone.";
const FAILED = `${FAILED_TITLE}. ${FAILED_MEANS} Try again.`;
const UNCONFIRMED_TITLE = "Couldn’t confirm the deletion";
const SIGNED_OUT =
  "You were signed out before the deletion was confirmed. Sign in to check. If your stories are still there, delete your account in Settings.";
const DEVICE_UNCONFIRMED = "If you have an account, your stories may be in it. Sign in to check.";
const DELETING = "Deleting…";
const TRY_AGAIN = "Try again";
const CHECK = "Sign in to check";

/** What that place shows, or null for nothing. */
export function deleteDataView(deletion: DeletionState, visitor: Visitor): DeleteDataView | null {
  const { known, account, userId, holdsData } = visitor;
  const offer = account ? "Delete my account" : "Delete my data";
  const deleteAction = (label: string, busy = false): SettingsGroupContent["action"] => ({
    ...ONE_ACTION,
    label,
    labels: [offer, DELETING, TRY_AGAIN],
    busy,
    destructive: true,
  });
  const quiet: SettingsGroupContent = { lead: null, notes: [], action: null, problem: null };

  // A deletion keeps its place, whatever the server now holds.
  if (deletion.type === "deleting") {
    return {
      content: { ...quiet, action: deleteAction(DELETING, true) },
      press: "none",
      appleSteps: false,
      alert: null,
    };
  }
  if (deletion.type === "signedOut") {
    return {
      content: {
        ...quiet,
        action: { ...ONE_ACTION, label: CHECK, labels: [CHECK], busy: false },
        problem: deletion.account ? SIGNED_OUT : `${UNCONFIRMED_TITLE}. ${DEVICE_UNCONFIRMED}`,
      },
      press: "signIn",
      appleSteps: deletion.apple,
      alert: {
        title: UNCONFIRMED_TITLE,
        description: deletion.account ? SIGNED_OUT : DEVICE_UNCONFIRMED,
        agree: CHECK,
        destructive: false,
      },
    };
  }
  // A failure another person was left with says nothing to this one, who is asked first.
  if (deletion.type === "failed" && deletion.userId === (account ? userId : null)) {
    return {
      content: { ...quiet, action: deleteAction(TRY_AGAIN), problem: FAILED },
      press: "retry",
      appleSteps: false,
      alert: {
        title: FAILED_TITLE,
        description: FAILED_MEANS,
        agree: TRY_AGAIN,
        destructive: true,
      },
    };
  }
  if (!known || (!account && !holdsData)) {
    return null;
  }

  return {
    content: { ...quiet, action: deleteAction(offer) },
    press: "ask",
    appleSteps: false,
    alert: null,
  };
}

/** How a deletion ended, for someone on another page. Null for one that is no longer theirs to see. */
export function deletionOutcome(deletion: DeletionState): SettingsOutcome | null {
  switch (deletion.type) {
    case "done": {
      return {
        text: deletion.account ? "Your account is deleted." : "Your data is deleted.",
        link: deletion.apple ? "See details" : null,
      };
    }
    case "signedOut": {
      return { text: `${UNCONFIRMED_TITLE}.`, link: OPEN_SETTINGS };
    }
    case "failed":
    case "signedInMeanwhile": {
      return { text: `${FAILED_TITLE}.`, link: OPEN_SETTINGS };
    }
    default: {
      return null;
    }
  }
}

// One action through every state, so that focus stays on it. What went wrong is said under it, so
// that it holds still too.
const ONE_ACTION = { press: "delete" } as const;
