// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BrowserServices as NativeBrowserServices } from "./BrowserServices.native";

const client = vi.hoisted(() => ({
  startAppInstall: vi.fn<() => void>(),
  startAppUpdates: vi.fn<() => Promise<void>>(() => Promise.resolve()),
  startTurnAlerts: vi.fn<() => Promise<void>>(() => Promise.resolve()),
  useOpenNotifiedStory: vi.fn<() => void>(),
}));
vi.mock("../../client/services/appInstall", () => ({ startAppInstall: client.startAppInstall }));
vi.mock("../../client/services/appUpdate", () => ({ startAppUpdates: client.startAppUpdates }));
vi.mock("../../client/platform/platformAppUpdate", () => ({
  startAppUpdates: client.startAppUpdates,
}));
vi.mock("../../client/services/turnAlerts", () => ({ startTurnAlerts: client.startTurnAlerts }));
vi.mock("../../client/platform/platformNotificationTap", () => ({
  useOpenNotifiedStory: client.useOpenNotifiedStory,
}));

describe("BrowserServices", () => {
  // Pins the order the browser needs: the install listener is added when the module loads, before
  // any render, because `beforeinstallprompt` can fire first. The service worker and the push
  // subscription start once the layout has mounted.
  it("listens for the install prompt on load, then starts updates and turn alerts on mount", async () => {
    vi.resetModules();
    client.startAppInstall.mockClear();
    const { BrowserServices } = await import("./BrowserServices");

    expect(client.startAppInstall).toHaveBeenCalledTimes(1);
    expect(client.startAppUpdates).not.toHaveBeenCalled();
    expect(client.startTurnAlerts).not.toHaveBeenCalled();

    const { container } = render(<BrowserServices />);

    expect(container).toBeEmptyDOMElement();
    expect(client.startAppUpdates).toHaveBeenCalledTimes(1);
    expect(client.startTurnAlerts).toHaveBeenCalledTimes(1);
  });

  // Pins that a store app skips the browser-only install prompt, and starts the update check, the
  // push token refresh and the listener for a tapped notification.
  it("starts updates and turn alerts, and listens for a notification tap, in a store app", () => {
    client.startAppUpdates.mockClear();
    client.startTurnAlerts.mockClear();
    client.useOpenNotifiedStory.mockClear();

    const { container } = render(<NativeBrowserServices />);

    expect(container).toBeEmptyDOMElement();
    expect(client.startAppUpdates).toHaveBeenCalledTimes(1);
    expect(client.startTurnAlerts).toHaveBeenCalledTimes(1);
    expect(client.useOpenNotifiedStory).toHaveBeenCalled();
  });
});
