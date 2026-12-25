import { useState } from "react";
import { Button, H2, Paragraph } from "tamagui";

import { primaryButton } from "./buttonStyles";
import { SimplePage } from "./SimplePage";
import { bodyTextStyle, noteStyle, pageTitleStyle } from "./textStyles";

interface UpdateRequiredScreenProps {
  updateReady: boolean;
  applyUpdate: () => Promise<void>;
  openStore?: (() => Promise<void>) | undefined;
}

/** A page still up this long after the restart was asked for was not updated. A slow network takes a while. */
export const RESTARTS_WITHIN_MS = 15_000;

const COULD_NOT_UPDATE = "Couldn’t update. Check your connection and try again.";
const COULD_NOT_OPEN_STORE =
  "Couldn’t open the App Store. Open it yourself and search for And then.";

/**
 * The update screen, shown on both platforms. An update that has been downloaded fixes a refused
 * build, so the screen offers that. With none waiting, only a newer store build helps in a store
 * app, and this tells the reader to install it. Where the app has a store page to open
 * (`openStore`), a button opens it.
 */
export function UpdateRequiredScreen({
  updateReady,
  applyUpdate,
  openStore,
}: UpdateRequiredScreenProps) {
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

  return (
    <SimplePage
      alone
      action={
        updateReady || openStore !== undefined ? (
          <>
            {shownError !== null && (
              <Paragraph role="alert" {...noteStyle} color="error">
                {shownError}
              </Paragraph>
            )}
            {updateReady ? (
              <Button {...primaryButton} aria-busy={updating} onPress={update}>
                {updating ? "Updating…" : "Update now"}
              </Button>
            ) : (
              openStore !== undefined && (
                <Button
                  {...primaryButton}
                  onPress={() => {
                    goToStore(openStore);
                  }}
                >
                  Open the App Store
                </Button>
              )
            )}
          </>
        ) : undefined
      }
    >
      <H2 {...pageTitleStyle}>Update to carry on</H2>
      <Paragraph {...bodyTextStyle}>
        This version of the app is out of date. {whatToDo(updateReady, openStore !== undefined)}
      </Paragraph>
    </SimplePage>
  );
}

function whatToDo(updateReady: boolean, hasStore: boolean): string {
  if (updateReady) {
    return "The new one is ready.";
  }

  return hasStore ? "Get the latest one from the App Store." : "Install the latest one.";
}
