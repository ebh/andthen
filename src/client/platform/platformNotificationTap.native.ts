import * as Notifications from "expo-notifications";
import { useRootNavigationState, useRouter } from "expo-router";
import { useEffect } from "react";

import { notifiedStoryPath } from "../logic/notifiedStory";

/**
 * Opens the story of a tapped "your turn" notification, whether the tap launched the app or came
 * while it ran. It waits for the router, which has no pages to open before its navigator mounts.
 */
export function useOpenNotifiedStory(): void {
  const response = Notifications.useLastNotificationResponse();
  const router = useRouter();
  const routerReady = hasKey(useRootNavigationState());

  useEffect(() => {
    if (
      !routerReady ||
      !response ||
      response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER
    ) {
      return;
    }

    const path = notifiedStoryPath(response.notification.request.content.data);
    if (path !== undefined) {
      router.push(path);
    }
    // The hook keeps returning the last response, so a reload would open the story again.
    Notifications.clearLastNotificationResponse();
  }, [response, routerReady, router]);
}

// The hook's type says the state is always there, but it has no key until the navigator mounts.
function hasKey(state: { key?: string } | undefined): boolean {
  return state?.key !== undefined;
}
