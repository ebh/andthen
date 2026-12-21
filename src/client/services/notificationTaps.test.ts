import { describe, expect, it, vi } from "vitest";

import { createNotificationTaps, type NotificationTap } from "./notificationTaps";

const STORY_TAP: NotificationTap = { opensApp: true, data: { storyId: "abc12" } };

function setUp(tap: NotificationTap | null) {
  let lastTap = tap;
  const listeners: (() => void)[] = [];
  const openPage = vi.fn<(path: string) => void>();
  const clearLastTap = vi.fn<() => void>(() => {
    lastTap = null;
  });
  const pageShown = createNotificationTaps({
    lastTap: () => lastTap,
    clearLastTap,
    onTap: (listener) => {
      listeners.push(listener);
    },
    openPage,
  });

  return {
    pageShown,
    openPage,
    clearLastTap,
    listeners,
    tapWhileRunning: (next: NotificationTap) => {
      lastTap = next;
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

describe("createNotificationTaps", () => {
  it("opens nothing before the first page shows", () => {
    const { openPage, listeners } = setUp(STORY_TAP);

    expect(openPage).not.toHaveBeenCalled();
    expect(listeners).toHaveLength(0);
  });

  it("opens the story of the tap that launched the app once a page shows", () => {
    const { pageShown, openPage } = setUp(STORY_TAP);

    pageShown();

    expect(openPage).toHaveBeenCalledExactlyOnceWith("/abc12");
  });

  it("opens the story of a tap that comes while the app runs", () => {
    const { pageShown, openPage, tapWhileRunning } = setUp(null);
    pageShown();

    tapWhileRunning(STORY_TAP);

    expect(openPage).toHaveBeenCalledExactlyOnceWith("/abc12");
  });

  // Pins that one tap opens one page: the story it opens is itself a page that shows.
  it("opens a story once, and listens once, however many pages show", () => {
    const { pageShown, openPage, listeners } = setUp(STORY_TAP);

    pageShown();
    pageShown();

    expect(openPage).toHaveBeenCalledOnce();
    expect(listeners).toHaveLength(1);
  });

  it("forgets a tap that carries no story and opens nothing", () => {
    const { pageShown, openPage, clearLastTap } = setUp({ opensApp: true, data: {} });

    pageShown();

    expect(clearLastTap).toHaveBeenCalledOnce();
    expect(openPage).not.toHaveBeenCalled();
  });

  it("ignores a press on one of the notification's buttons", () => {
    const { pageShown, openPage, clearLastTap } = setUp({ ...STORY_TAP, opensApp: false });

    pageShown();

    expect(openPage).not.toHaveBeenCalled();
    expect(clearLastTap).not.toHaveBeenCalled();
  });
});
