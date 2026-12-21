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

    void (async () => {
      await apply(await Linking.getInitialURL());
      setReady(true);
    })();
    const subscription = Linking.addEventListener("url", ({ url }) => {
      void (async () => {
        if (await apply(url)) {
          setGeneration((current) => current + 1);
        }
      })();
    });

    return () => {
      subscription.remove();
    };
  }, []);

  return ready ? <Fragment key={generation}>{children}</Fragment> : null;
}
