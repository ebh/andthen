import { useState } from "react";
import { Button, Paragraph, YStack } from "tamagui";

import { DOCKED_BUTTON_TEXT, buttonTextStyle, primaryButton } from "./buttonStyles";
import { noteStyle } from "./textStyles";

export interface UpdateActionProps {
  updateReady: boolean;
  applyUpdate: () => Promise<void>;
  openStore?: (() => Promise<void>) | undefined;
  updateLabel?: string;
  updatingLabel?: string;
}

/** A page still up this long after the restart was asked for was not updated. A slow network takes a while. */
export const RESTARTS_WITHIN_MS = 15_000;

const COULD_NOT_UPDATE = "Couldn’t update. Check your connection and try again.";
const COULD_NOT_OPEN_STORE =
  "Couldn’t open the App Store. Open it yourself and search for And then.";

/**
 * The button that gets a newer version of the app, with what went wrong above it: it applies an
 * update that is ready, or else opens the store. Draws nothing where neither can be done.
 */
export function UpdateAction({
  updateReady,
  applyUpdate,
  openStore,
  updateLabel = "Update now",
  updatingLabel = "Updating…",
}: UpdateActionProps) {
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // An update that has arrived takes the App Store's place, so what went wrong there no longer matters.
  const shownError = updateReady && error === COULD_NOT_OPEN_STORE ? null : error;

  const update = (): void => {
    if (updating) {
      return;
    }

    setUpdating(true);
    setError(null);
    void (async () => {
      const restarts = await applyUpdate().then(
        () => true,
        () => false,
      );
      if (restarts) {
        await new Promise((resolve) => setTimeout(resolve, RESTARTS_WITHIN_MS));
      }
      setUpdating(false);
      setError(COULD_NOT_UPDATE);
    })();
  };

  const goToStore = (open: () => Promise<void>): void => {
    setError(null);
    open().catch(() => {
      setError(COULD_NOT_OPEN_STORE);
    });
  };

  if (!updateReady && openStore === undefined) {
    return null;
  }

  return (
    <>
      {shownError !== null && (
        <Paragraph role="alert" {...noteStyle} {...DOCKED_BUTTON_TEXT} color="error">
          {shownError}
        </Paragraph>
      )}
      {updateReady ? (
        <Button
          {...primaryButton}
          aria-busy={updating}
          // Named outright, or a screen reader could read the other label too.
          aria-label={updating ? updatingLabel : updateLabel}
          onPress={update}
        >
          <YStack items="center">
            <Button.Text {...DOCKED_BUTTON_TEXT} {...buttonTextStyle} color="on-primary">
              {updating ? updatingLabel : updateLabel}
            </Button.Text>
            {/* The other label, taking no height: the button is always as wide as the wider one. */}
            <YStack h={0} overflow="hidden" opacity={0} aria-hidden>
              <Button.Text {...DOCKED_BUTTON_TEXT} {...buttonTextStyle}>
                {updating ? updateLabel : updatingLabel}
              </Button.Text>
            </YStack>
          </YStack>
        </Button>
      ) : (
        openStore !== undefined && (
          <Button
            {...primaryButton}
            onPress={() => {
              goToStore(openStore);
            }}
          >
            <Button.Text {...DOCKED_BUTTON_TEXT} {...buttonTextStyle} color="on-primary">
              Open the App Store
            </Button.Text>
          </Button>
        )
      )}
    </>
  );
}
