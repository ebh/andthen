import { useEffect, useState } from "react";
import { Button, H2, Paragraph, YStack } from "tamagui";

import { SimplePage } from "./SimplePage";

// Updates are meant to be published minutes after the Worker deploys (#110), so a raised minimum
// reaches open apps before its fix does. A minute finds the fix soon after it appears and costs one
// small request while the screen is showing.
const RECHECK_INTERVAL_MS = 60_000;

/**
 * The update screen of the store apps. An update published over the air that has been downloaded
 * fixes a refused build, so the screen offers that, and looks for one while it is shown. With none
 * waiting, only a newer store build helps, and this tells the reader to install it. Where the app
 * has a store page to open (`openStore`), a button opens it.
 */
export function UpdateRequiredScreen({
  updateReady,
  applyUpdate,
  checkForUpdate,
  openStore,
}: {
  updateReady: boolean;
  applyUpdate: () => Promise<void>;
  checkForUpdate: () => Promise<void>;
  openStore?: (() => Promise<void>) | undefined;
}) {
  const [storeFailed, setStoreFailed] = useState(false);

  // An open app has not been backgrounded, so no foreground check will find the fix.
  useEffect(() => {
    void checkForUpdate();
    const timer = setInterval(() => void checkForUpdate(), RECHECK_INTERVAL_MS);

    return () => {
      clearInterval(timer);
    };
  }, [checkForUpdate]);

  return (
    <SimplePage>
      <YStack gap="3" items="flex-start">
        <H2 fontFamily="story" fontSize="2xl" lineHeight="2xl" fontWeight="600">
          Update to continue
        </H2>
        <Paragraph>This version of the app is out of date.</Paragraph>
        {updateReady ? (
          <Button
            size="xl"
            theme="brand"
            onPress={() => {
              void applyUpdate();
            }}
          >
            Update now
          </Button>
        ) : (
          <>
            <Paragraph>Install the latest version of the app to carry on.</Paragraph>
            {openStore && (
              <Button
                size="xl"
                theme="brand"
                onPress={() => {
                  setStoreFailed(false);
                  openStore().catch(() => {
                    setStoreFailed(true);
                  });
                }}
              >
                Open the App Store
              </Button>
            )}
            {openStore && (
              <Paragraph color="error" role="alert" minH="6">
                {storeFailed
                  ? "Couldn’t open the App Store. Open it yourself and search for And then."
                  : ""}
              </Paragraph>
            )}
          </>
        )}
      </YStack>
    </SimplePage>
  );
}
