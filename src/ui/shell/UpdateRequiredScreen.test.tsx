import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { inTheme, renderPage } from "../testing/testRender";
import { RESTARTS_WITHIN_MS } from "./UpdateAction";
import { UpdateRequiredScreen } from "./UpdateRequiredScreen";

const appUpdate = vi.hoisted(() => ({
  updateReady: false,
  applyUpdate: vi.fn<() => Promise<void>>().mockResolvedValue(),
}));
vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);

afterEach(() => {
  appUpdate.updateReady = false;
  appUpdate.applyUpdate.mockReset().mockResolvedValue();
});

describe("UpdateRequiredScreen", () => {
  // Pins that with no update downloaded the screen offers no button: reloading would restart the
  // same refused build. Only a newer store build helps, so the text says so.
  it("tells the reader to install the latest version when no update is waiting", () => {
    renderPage(<UpdateRequiredScreen {...appUpdate} />);

    expect(screen.getByRole("heading", { name: "Update to carry on" })).toBeInTheDocument();
    expect(screen.getByText(/Install the latest one\.$/)).toBeVisible();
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
    expect(screen.getByText(/Get the latest one from the App Store\.$/)).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  // Pins that a store page that will not open is reported next to the button. Without it the press
  // does nothing visible, and the reader is stuck on a screen with no other way forward.
  it("says so when the App Store cannot be opened", async () => {
    const openStore = vi.fn<() => Promise<void>>().mockRejectedValue(new Error("blocked"));
    const { rerender } = renderPage(<UpdateRequiredScreen {...appUpdate} openStore={openStore} />);

    await userEvent.setup().click(screen.getByRole("button", { name: "Open the App Store" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t open the App Store");

    // An update has arrived meanwhile, and it needs no store.
    rerender(inTheme(<UpdateRequiredScreen {...appUpdate} updateReady openStore={openStore} />));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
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
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  // Pins that a downloaded over-the-air update is offered, and that pressing the button applies
  // it. Without it a build below the minimum API level would have no way to recover in the app.
  it("offers a downloaded update and applies it", async () => {
    appUpdate.updateReady = true;
    renderPage(<UpdateRequiredScreen {...appUpdate} />);

    expect(screen.getByText(/The new one is ready\.$/)).toBeVisible();

    await userEvent.setup().click(screen.getByRole("button", { name: "Update now" }));

    expect(appUpdate.applyUpdate).toHaveBeenCalledTimes(1);
  });

  // Pins that a press answers at once, a second one does nothing, and an update that did not restart the
  // app says so. Without it the button looks dead on a slow phone or a connection that has dropped.
  it.each([
    ["is refused", () => Promise.reject(new Error("offline")), 0],
    ["does not restart the app", () => Promise.resolve(), RESTARTS_WITHIN_MS],
  ])("says so when an update %s", async (_how, apply, afterMs) => {
    vi.useFakeTimers();
    try {
      appUpdate.updateReady = true;
      appUpdate.applyUpdate.mockImplementation(apply);
      renderPage(<UpdateRequiredScreen {...appUpdate} />);

      const update = screen.getByRole("button", { name: "Update now" });
      // Both labels are in the button, one unseen. It is named outright, as not every screen
      // reader leaves the unseen one out.
      expect(update).toHaveAttribute("aria-label", "Update now");

      fireEvent.click(update);
      const updating = screen.getByRole("button", { name: "Updating…" });
      expect(updating).toHaveAttribute("aria-label", "Updating…");
      // It holds the label it had, so that a longer one can't move its neighbours.
      expect(updating).toHaveTextContent("Update now");
      expect(updating).toHaveAttribute("aria-busy", "true");
      fireEvent.click(updating);
      expect(appUpdate.applyUpdate).toHaveBeenCalledTimes(1);
      await act(() => vi.advanceTimersByTimeAsync(Math.max(0, afterMs - 1)));
      expect(screen.queryAllByRole("alert")).toHaveLength(afterMs === 0 ? 1 : 0);

      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(screen.getByRole("alert")).toHaveTextContent("Couldn’t update.");
      expect(screen.getByRole("button", { name: "Update now" })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });
});
