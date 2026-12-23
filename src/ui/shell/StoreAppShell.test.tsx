import { renderHook, screen } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { SuggestSign } from "./SuggestSign.native";
import { useScreenInsets } from "./useScreenInsets.native";

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 47, right: 0, bottom: 34, left: 0 }),
}));
vi.mock("@expo/ui/swift-ui", () => ({
  Host: ({ children }: { children: ReactNode }) => createElement("div", null, children),
  Image: ({ systemName }: { systemName: string }) => createElement("img", { alt: systemName }),
}));

describe("the store app's shell", () => {
  it("draws the suggest sign with the system's light bulb", () => {
    renderPage(<SuggestSign />);

    expect(screen.getByRole("img", { name: "lightbulb" })).toBeInTheDocument();
  });

  it("takes the screen's insets from the device", () => {
    const { result } = renderHook(() => useScreenInsets());

    expect(result.current).toMatchObject({ top: 47, bottom: 34 });
  });
});
