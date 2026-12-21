import { notifiedStoryPath } from "../logic/notifiedStory";

/** The part of a notification response that says what was tapped and what it carries. */
export interface NotificationTap {
  /** True for a tap on the notification itself, not on one of its buttons. */
  opensApp: boolean;
  data: unknown;
}

export interface NotificationTapsEnvironment {
  /** The last tap not yet cleared, or null. The one that launched the app is there from the start. */
  lastTap: () => NotificationTap | null;
  /** Forgets the last tap. */
  clearLastTap: () => void;
  /** Calls the listener after each tap while the app runs. */
  onTap: (listener: () => void) => void;
  openPage: (path: string) => void;
}

/**
 * Opens the story of a tapped "your turn" notification, whether the tap launched the app or came
 * while it ran. Call the returned function each time the navigator shows a page: the router can
 * open nothing before the first one, and calling it again does nothing without a new tap.
 */
export function createNotificationTaps(environment: NotificationTapsEnvironment): () => void {
  let listening = false;

  function openTappedStory(): void {
    const tap = environment.lastTap();
    if (tap?.opensApp !== true) {
      return;
    }

    // The tap stays the last one until it is cleared, so the next page would open the story again.
    environment.clearLastTap();
    const path = notifiedStoryPath(tap.data);
    if (path !== undefined) {
      environment.openPage(path);
    }
  }

  return () => {
    if (!listening) {
      listening = true;
      environment.onTap(openTappedStory);
    }
    openTappedStory();
  };
}
