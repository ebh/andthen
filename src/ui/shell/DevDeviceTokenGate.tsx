import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Linking } from "react-native";

import { devDeviceTokenFromUrl } from "../../shared/devDeviceTokenLink";
import { replaceDeviceToken } from "../../client/platform/storeAppConnection";

/**
 * Development only (`__DEV__`): applies the device token a development link carries before the
 * app makes its first request, so the link opens a seeded story as the seeded writer. Renders
 * nothing until the opening link has been read. A link opened while the app runs swaps the token
 * and remounts the screens, so they fetch again as the new writer.
 */
export function DevDeviceTokenGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  // Raised by each link opened while the app runs, to remount the screens.
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    const apply = async (url: string | null | undefined): Promise<boolean> => {
      const token = devDeviceTokenFromUrl(url ?? null);
      if (token === null) {
        return false;
      }
      await replaceDeviceToken(token);

      return true;
    };

    // A link that cannot be read or applied is logged and skipped, so the app still opens as
    // whoever it was before, rather than staying blank.
    void (async () => {
      try {
        await apply(await Linking.getInitialURL());
      } catch (error) {
        console.warn("The development device-token link was not applied:", error);
      } finally {
        setReady(true);
      }
    })();
    const subscription = Linking.addEventListener("url", ({ url }) => {
      void (async () => {
        try {
          if (await apply(url)) {
            setGeneration((current) => current + 1);
          }
        } catch (error) {
          console.warn("The development device-token link was not applied:", error);
        }
      })();
    });

    return () => {
      subscription.remove();
    };
  }, []);

  return ready ? <Fragment key={generation}>{children}</Fragment> : null;
}
