import { Fragment, useState, useSyncExternalStore, type ReactNode } from "react";
import { Linking } from "react-native";

import { replaceDeviceToken } from "../../client/platform/storeAppConnection";
import { createDevDeviceTokenLinks } from "../../client/services/devDeviceTokenLinks";

/**
 * Development only (`__DEV__`): applies the device token a development link carries before the
 * app makes its first request, so the link opens a seeded story as the seeded writer. Renders
 * nothing until the opening link has been read. A link opened while the app runs swaps the token
 * and remounts the screens, so they fetch again as the new writer.
 */
export function DevDeviceTokenGate({ children }: { children: ReactNode }) {
  const [links] = useState(() =>
    createDevDeviceTokenLinks({
      openingUrl: () => Linking.getInitialURL(),
      onUrl: (listener) => {
        const subscription = Linking.addEventListener("url", ({ url }) => {
          listener(url);
        });

        return () => {
          subscription.remove();
        };
      },
      replaceDeviceToken,
    }),
  );
  const { ready, generation } = useSyncExternalStore(links.subscribe, links.getSnapshot);

  return ready ? <Fragment key={generation}>{children}</Fragment> : null;
}
