import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useScreenInsets } from "./useScreenInsets.native";

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 47, right: 0, bottom: 34, left: 0 }),
}));

describe("the store app's shell", () => {
  it("takes the screen's insets from the device", () => {
    const { result } = renderHook(() => useScreenInsets());

    expect(result.current).toMatchObject({ top: 47, bottom: 34 });
  });
});
