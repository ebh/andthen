import { isWeb, type TamaguiElement } from "tamagui";

import type { TurnAfterLeaving } from "../../client/logic/storyRules";
import { isolated } from "../../client/logic/turnSummary";
import { Question } from "../shell/Question";

interface LeaveDialogProps {
  open: boolean;
  turnAfterLeaving: TurnAfterLeaving;
  hasDraft: boolean;
  returnFocusTo: () => TamaguiElement | null;
  onLeave: () => void;
  onCancel: () => void;
}

export function LeaveDialog(props: LeaveDialogProps) {
  const { open, turnAfterLeaving, hasDraft, returnFocusTo, onLeave, onCancel } = props;

  return (
    <Question
      open={open}
      title="Leave this story?"
      description={describeLeaving(turnAfterLeaving, hasDraft)}
      agree="Leave story"
      destructive
      returnFocusTo={returnFocusTo}
      onAgree={onLeave}
      onCancel={onCancel}
    />
  );
}

function describeLeaving(turn: TurnAfterLeaving, hasDraft: boolean): string {
  return [
    "Your passages stay in the story under your name. You’ll drop out of the turn order.",
    describeTurn(turn),
    hasDraft ? "What you’ve written won’t be added." : "",
    "You can rejoin from the invite link.",
  ]
    .filter((sentence) => sentence !== "")
    .join(" ");
}

function describeTurn(turn: TurnAfterLeaving): string {
  // A store app's alert cannot change its words once it is up, and the turn can end meanwhile.
  if (!isWeb && turn.type !== "unchanged") {
    return turn.type === "waits"
      ? "If it’s still your turn, the story will wait for someone to join."
      : "If it’s still your turn, it passes to the next writer.";
  }
  if (turn.type === "passes_to") {
    return `The turn passes to ${isolated(turn.displayName)}.`;
  }

  return turn.type === "waits"
    ? "No one else can take the turn, so the story will wait for someone to join."
    : "";
}
