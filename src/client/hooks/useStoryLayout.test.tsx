import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { setViewport } from "../../ui/testing/testScreen";
import { useStoryLayout } from "./useStoryLayout";

afterEach(() => {
  vi.unstubAllGlobals();
  setViewport(0, 0);
});

// Pins that a turned phone is never taken for a tablet on the way. A browser resizes the window
// before the visual viewport, so a width from one and a height from the other make a square that no
// device is, and the tablet's page replaces the phone's, closing what was open.
it("stays a phone's while the phone is turned", () => {
  setViewport(844, 390);
  vi.stubGlobal("visualViewport", { width: 844, height: 390, scale: 1 });
  const kinds: string[] = [];
  renderHook(() => {
    kinds.push(useStoryLayout().kind);
  });

  act(() => {
    setViewport(390, 844);
  });
  vi.stubGlobal("visualViewport", { width: 390, height: 844, scale: 1 });
  act(() => {
    window.dispatchEvent(new Event("resize"));
  });

  expect(new Set(kinds)).toEqual(new Set(["phone"]));
});
