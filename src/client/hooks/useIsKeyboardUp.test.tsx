import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import { setViewport } from "../../ui/testing/testScreen";
import { useIsKeyboardUp } from "./useIsKeyboardUp";

// A short window stands for a keyboard on a tablet only: a phone on its side is short with none.
it("finds no keyboard up on a phone held sideways", () => {
  setViewport(700, 390);

  expect(renderHook(() => useIsKeyboardUp()).result.current).toBe(false);
});
