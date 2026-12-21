import { AlertDialog, Button, XStack, YStack } from "tamagui";

import type { TurnAfterLeaving } from "../../client/logic/storyRules";
import { sectionTitleStyle } from "../shell/textStyles";

interface LeaveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  turnAfterLeaving: TurnAfterLeaving;
  onConfirm: () => void;
}

/**
 * The dialog that asks before leaving, the platform's own alert in the store apps. It says what
 * leaving costs: the turn passes on if the writer holds it, and they can come back through the
 * invite link. It has no trigger of its own: the story sheet's button opens it, and it must sit
 * outside the sheet, because the web sheet makes everything outside itself inert (#365).
 */
export function LeaveDialog({ open, onOpenChange, turnAfterLeaving, onConfirm }: LeaveDialogProps) {
  return (
    <AlertDialog native open={open} onOpenChange={onOpenChange}>
      {/* The store apps' native alert renders only through its trigger and throws without one. The sheet's button opens the dialog, so this trigger is empty. */}
      <AlertDialog.Trigger asChild>
        <YStack />
      </AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay theme="scrim" />
        <AlertDialog.Content gap="3" maxW="narrow" mx="5">
          <AlertDialog.Title {...sectionTitleStyle}>Leave this story?</AlertDialog.Title>
          <AlertDialog.Description>{describeLeaving(turnAfterLeaving)}</AlertDialog.Description>
          <XStack flexWrap="wrap" justify="flex-end" gap="3">
            <AlertDialog.Cancel asChild aria-label="Cancel">
              <Button size="xl" variant="outlined">
                Cancel
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Destructive asChild aria-label="Leave story" onPress={onConfirm}>
              <Button size="xl" theme="destructive">
                Leave story
              </Button>
            </AlertDialog.Destructive>
          </XStack>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog>
  );
}

// The platform's own alert reads the description as one string, so the sentences are joined here.
function describeLeaving(turn: TurnAfterLeaving): string {
  return [
    "Your passages stay in the story under your name. You’ll drop out of the turn order.",
    describeTurn(turn),
    "You can rejoin from the invite link.",
  ]
    .filter(Boolean)
    .join(" ");
}

function describeTurn(turn: TurnAfterLeaving): string {
  if (turn.type === "passes_to") {
    return `If you leave, the turn passes to ${turn.displayName}.`;
  }
  if (turn.type === "waits") {
    return "If you leave, no one else can take the turn, so the story will wait for someone to join.";
  }

  return "";
}
