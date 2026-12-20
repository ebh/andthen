// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { inTheme, renderPage } from "../testing/testRender";
import { UpdateRequiredScreen } from "./UpdateRequiredScreen";

const appUpdate = vi.hoisted(() => ({
  updateReady: false,
  applyUpdate: vi.fn<() => Promise<void>>(),
  checkForUpdate: vi.fn<() => Promise<void>>(),
}));
vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);

afterEach(() => {
  vi.useRealTimers();
  appUpdate.updateReady = false;
  appUpdate.applyUpdate.mockReset();
  appUpdate.checkForUpdate.mockReset();
});

describe("UpdateRequiredScreen", () => {
  // Pins that with no update downloaded the screen offers no button: reloading would restart the
  // same refused build. Only a newer store build helps, so the text says so.
  it("tells the reader to install the latest version when no update is waiting", () => {
    renderPage(<UpdateRequiredScreen {...appUpdate} />);

    expect(screen.getByRole("heading", { name: "Update to continue" })).toBeInTheDocument();
    expect(screen.getByText("Install the latest version of the app to carry on.")).toBeVisible();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  // Pins that the App Store button shows only where there is a store page to open, and only while
  // no update is waiting: a waiting update fixes the build without a store visit.
  it("offers the store button only with a store page and no waiting update", async () => {
    const openStore = vi.fn<() => Promise<void>>().mockResolvedValue();
    const { rerender } = renderPage(<UpdateRequiredScreen {...appUpdate} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();

    rerender(inTheme(<UpdateRequiredScreen {...appUpdate} updateReady openStore={openStore} />));
    expect(screen.queryByRole("button", { name: "Open the App Store" })).not.toBeInTheDocument();

    rerender(inTheme(<UpdateRequiredScreen {...appUpdate} openStore={openStore} />));
    await userEvent.setup().click(screen.getByRole("button", { name: "Open the App Store" }));

    expect(openStore).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();
  });

  // Pins that a store page that will not open is reported next to the button. Without it the press
  // does nothing visible, and the reader is stuck on a screen with no other way forward.
  it("says so when the App Store cannot be opened", async () => {
    const openStore = vi.fn<() => Promise<void>>().mockRejectedValue(new Error("blocked"));
    renderPage(<UpdateRequiredScreen {...appUpdate} openStore={openStore} />);

    await userEvent.setup().click(screen.getByRole("button", { name: "Open the App Store" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t open the App Store");
  });

  // Pins that a second press clears the earlier failure: a message left from the first try would
  // contradict a store page that has opened.
  it("clears the failure message when a later press succeeds", async () => {
    const openStore = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("blocked"))
      .mockResolvedValueOnce();
    renderPage(<UpdateRequiredScreen {...appUpdate} openStore={openStore} />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Open the App Store" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t open the App Store");
    await user.click(screen.getByRole("button", { name: "Open the App Store" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeEmptyDOMElement();
    });
  });

  // Pins that the screen asks for an update when it opens. An app left open when the minimum
  // API level is raised never goes to the background, so no foreground check would find the fix.
  it("looks for an update when it opens", () => {
    renderPage(<UpdateRequiredScreen {...appUpdate} />);

    expect(appUpdate.checkForUpdate).toHaveBeenCalledTimes(1);
  });

  // Pins that a downloaded over-the-air update is offered, and that pressing the button applies
  // it. Without it a build below the minimum API level would have no way to recover in the app.
  it("offers a downloaded update and applies it", async () => {
    appUpdate.updateReady = true;
    renderPage(<UpdateRequiredScreen {...appUpdate} />);

    expect(screen.queryByText("Install the latest version of the app to carry on.")).toBeNull();

    await userEvent.setup().click(screen.getByRole("button", { name: "Update now" }));

    expect(appUpdate.applyUpdate).toHaveBeenCalledTimes(1);
  });

  // Pins the re-check while the screen shows: the fix is published minutes after the minimum
  // level is raised, so one check on opening would miss it. It must stop when the screen goes,
  // or an unmounted screen would keep calling the update server.
  it("checks again every minute while shown and stops when it unmounts", () => {
    vi.useFakeTimers();
    const { unmount } = renderPage(<UpdateRequiredScreen {...appUpdate} />);

    vi.advanceTimersByTime(59_999);
    expect(appUpdate.checkForUpdate).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    expect(appUpdate.checkForUpdate).toHaveBeenCalledTimes(2);

    unmount();
    vi.advanceTimersByTime(180_000);

    expect(appUpdate.checkForUpdate).toHaveBeenCalledTimes(2);
  });

  // Pins that the interval follows the latest `checkForUpdate`: a stale one captured when the
  // screen opened would keep checking through a function that no longer matches the app's state.
  it("uses the newest check function after a re-render", () => {
    vi.useFakeTimers();
    const { rerender } = renderPage(<UpdateRequiredScreen {...appUpdate} />);
    const newer = vi.fn<() => Promise<void>>();

    rerender(inTheme(<UpdateRequiredScreen {...appUpdate} checkForUpdate={newer} />));
    vi.advanceTimersByTime(60_000);

    expect(newer).toHaveBeenCalled();
    expect(appUpdate.checkForUpdate).toHaveBeenCalledTimes(1);
  });
});
