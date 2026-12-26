import { afterEach, describe, expect, it, vi } from "vitest";

import { isAppHidden, isOffline, onRetryChance } from "./platformRetryChance";
import * as storeApp from "./platformRetryChance.native";

const app = vi.hoisted(() => {
  const state = { currentState: "active" };

  return { state, listeners: new Set<(state: string) => void>() };
});

vi.mock("react-native", () => ({
  AppState: {
    get currentState() {
      return app.state.currentState;
    },
    addEventListener: (_event: string, listener: (state: string) => void) => {
      app.listeners.add(listener);

      return { remove: () => app.listeners.delete(listener) };
    },
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("in a browser", () => {
  it("knows when it is offline", () => {
    expect(isOffline()).toBe(false);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

    expect(isOffline()).toBe(true);
  });

  it("hears the network and the page come back, until it is stopped", () => {
    const listener = vi.fn<() => void>();
    const stop = onRetryChance(listener);

    window.dispatchEvent(new Event("online"));
    expect(listener).toHaveBeenCalledTimes(1);
    pageTurns("visible");
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    window.dispatchEvent(new Event("online"));
    pageTurns("visible");

    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("hears nothing while the page is hidden", () => {
    const listener = vi.fn<() => void>();
    const stop = onRetryChance(listener);
    expect(isAppHidden()).toBe(false);

    pageTurns("hidden");
    window.dispatchEvent(new Event("online"));

    expect(isAppHidden()).toBe(true);
    expect(listener).not.toHaveBeenCalled();
    stop();
  });
});

describe("in the store app", () => {
  it("cannot tell that it is offline", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

    expect(storeApp.isOffline()).toBe(false);
  });

  it("hears the person come back, until it is stopped", () => {
    const listener = vi.fn<() => void>();
    const stop = storeApp.onRetryChance(listener);

    appTurns("background");
    expect(storeApp.isAppHidden()).toBe(true);
    expect(listener).not.toHaveBeenCalled();
    appTurns("active");
    expect(storeApp.isAppHidden()).toBe(false);
    expect(listener).toHaveBeenCalledOnce();
    stop();
    appTurns("active");

    expect(listener).toHaveBeenCalledOnce();
  });
});

function pageTurns(state: DocumentVisibilityState): void {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  document.dispatchEvent(new Event("visibilitychange"));
}

function appTurns(state: string): void {
  app.state.currentState = state;
  for (const listener of app.listeners) {
    listener(state);
  }
}
