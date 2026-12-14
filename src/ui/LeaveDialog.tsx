import { AlertDialog, Button, Paragraph, XStack } from "tamagui";

import type { TurnAfterLeaving } from "../client/storyRules";
import { sectionTitleStyle } from "./textStyles";

interface LeaveDialogProps {
  turnAfterLeaving: TurnAfterLeaving;
  /** True while the request to leave is in flight. */
  leaving: boolean;
  /** Why the last attempt failed, or null. */
  error: string | null;
  /** Called each time the dialog opens, so the page can forget an earlier attempt's error. */
  onOpen: () => void;
  onConfirm: () => void;
}

/**
 * The quiet "Leave story" button and the dialog it opens, with the error of a failed leave under
 * the button. The dialog is the platform's own alert in the store apps. It asks first and says what
 * leaving costs: the turn passes on if the writer holds it, and they can come back through the
 * invite link.
 */
export function LeaveDialog({
  turnAfterLeaving,
  leaving,
  error,
  onOpen,
  onConfirm,
}: LeaveDialogProps) {
  return (
    <>
      <AlertDialog
        native
        onOpenChange={(open) => {
          if (open) {
            onOpen();
          }
        }}
      >
        <AlertDialog.Trigger asChild>
          {/* Not disabled while leaving: the dialog returns focus here, and a disabled button drops it to the page. */}
          <Button size="xl" variant="quiet" aria-busy={leaving}>
            {leaving ? "Leaving…" : "Leave story"}
          </Button>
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
      <Paragraph role="alert" minH="6" color="error">
        {error}
      </Paragraph>
    </>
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
