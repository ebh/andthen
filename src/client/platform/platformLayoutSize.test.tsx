import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import { setViewport } from "../../ui/testing/testScreen";
import { useLayoutSize } from "./platformLayoutSize";

it("follows the window as it is resized", () => {
  setViewport(390, 844);
  const { result } = renderHook(() => useLayoutSize());

  act(() => {
    setViewport(844, 390);
    window.dispatchEvent(new Event("resize"));
  });

  expect(result.current).toEqual({ width: 844, height: 390 });
});
