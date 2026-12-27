import { YStack } from "tamagui";

import { useStore } from "../../client/hooks/useStore";
import { signOutOutcome } from "../../client/logic/accountSetting";
import { deletionOutcome } from "../../client/logic/deleteDataView";
import type { SettingsOutcome as Outcome } from "../../client/logic/settingsOutcome";
import { dataDeletion } from "../../client/services/dataDeletion";
import { signOut } from "../../client/services/signOut";
import { Toast } from "../shell/Toast";

/**
 * On the home page, how a deletion or a sign-out ended for someone who left the settings while it ran.
 * Its live region is there first, as a screen reader announces only a change inside one it knows.
 */
export function SettingsOutcome({
  aboveOther,
  onHeight,
}: {
  aboveOther: boolean;
  /** Hears how much of the page it covers, which is nothing once it has gone. */
  onHeight: (height: number) => void;
}) {
  const outcome = useSettingsOutcome();

  return (
    <YStack
      aria-live="polite"
      pointerEvents="box-none"
      onLayout={(event) => {
        onHeight(event.nativeEvent.layout.height);
      }}
    >
      <Toast
        message={
          outcome === null
            ? null
            : {
                text: outcome.text,
                stays: true,
                ...(outcome.link !== null && {
                  page: { href: "/settings", label: outcome.link },
                }),
              }
        }
        aboveOther={aboveOther}
        onUndo={putAway}
        onClose={putAway}
      />
    </YStack>
  );
}

/** Null once the person has been back to the settings or closed the message. */
function useSettingsOutcome(): Outcome | null {
  const deletion = useStore(dataDeletion);
  const isDeletionUnseen = useStore(dataDeletion.endedUnseen);
  const leaving = useStore(signOut);
  const isSignOutUnseen = useStore(signOut.failedUnseen);

  if (isDeletionUnseen) {
    return deletionOutcome(deletion);
  }

  return isSignOutUnseen ? signOutOutcome(leaving) : null;
}

function putAway(): void {
  dataDeletion.putAway();
  signOut.putAway();
}
