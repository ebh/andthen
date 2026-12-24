import { useState } from "react";
import { Button, H2, Paragraph, YStack } from "tamagui";

import { SimplePage } from "./SimplePage";
import { pageTitleStyle } from "./textStyles";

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
}: {
  updateReady: boolean;
  applyUpdate: () => Promise<void>;
  openStore?: (() => Promise<void>) | undefined;
}) {
  const [storeFailed, setStoreFailed] = useState(false);

  return (
    <SimplePage alone>
      <YStack gap="3" items="flex-start">
        <H2 {...pageTitleStyle}>Update to continue</H2>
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
