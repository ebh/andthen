import { afterEach, describe, expect, it, vi } from "vitest";

import { onSignOutInTab, tellOtherTabs } from "./platformOtherTabs";
import * as storeApp from "./platformOtherTabs.native";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("in a browser", () => {
  it("hears a tab sign out, until it is stopped", async () => {
    const stopped = vi.fn<() => void>();
    const listening = vi.fn<() => void>();
    onSignOutInTab(stopped)();
    const stop = onSignOutInTab(listening);

    tellOtherTabs();

    await vi.waitFor(() => {
      expect(listening).toHaveBeenCalledOnce();
    });
    expect(stopped).not.toHaveBeenCalled();
    stop();
  });

  // Pins that the app starts in Safari before 15.4, which has no such channel.
  it("tells and hears nothing where the browser has no channel between tabs", () => {
    vi.stubGlobal("BroadcastChannel", undefined);

    expect(() => {
      onSignOutInTab(vi.fn<() => void>())();
      tellOtherTabs();
    }).not.toThrow();
  });
});

describe("in the store app", () => {
  it("has no tabs to tell or hear", () => {
    const listener = vi.fn<() => void>();
    const stop = storeApp.onSignOutInTab(listener);

    storeApp.tellOtherTabs();
    stop();

    expect(listener).not.toHaveBeenCalled();
  });
});
