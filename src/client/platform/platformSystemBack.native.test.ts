import { describe, expect, it, vi } from "vitest";

import { useSystemBackCloses } from "./platformSystemBack.native";

const usePreventRemove = vi.hoisted(() => vi.fn<(prevent: boolean, close: () => void) => void>());
vi.mock("expo-router", () => ({ usePreventRemove }));

describe("useSystemBackCloses in a store app", () => {
  // Pins that system back is held only while something is open, or a page could never be left.
  it("holds the screen while open, and hands a try at leaving to close", () => {
    const close = vi.fn<() => void>();

    useSystemBackCloses(true, close);
    useSystemBackCloses(false, close);

    expect(usePreventRemove.mock.calls).toEqual([
      [true, close],
      [false, close],
    ]);
  });
});
