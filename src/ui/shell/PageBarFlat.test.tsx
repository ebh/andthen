import { screen } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { PageBar } from "./PageBar.native";

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Platform: { OS: "ios", Version: "18.4" },
}));
vi.mock("./useScreenInsets", () => ({ useScreenInsets: () => ({ top: 47, bottom: 34 }) }));
vi.mock("@expo/ui/swift-ui", () => ({
  Host: ({ children }: { children: ReactNode }) => createElement("div", null, children),
  Rectangle: () => createElement("div", { "data-testid": "glass" }),
}));
vi.mock("@expo/ui/swift-ui/modifiers", () => ({
  foregroundStyle: () => undefined,
  glassEffect: () => undefined,
}));
// The native header, as far as the bar asks anything of it.
vi.mock("expo-router", () => ({
  Stack: {
    Screen: ({ options }: { options: { headerShown: boolean; headerTitle: () => ReactNode } }) =>
      options.headerShown ? createElement("header", null, options.headerTitle()) : null,
  },
}));

describe("PageBar before iOS 26", () => {
  // Pins that older iOS, which has no glass, still draws a bar the story does not show through.
  it("draws a flat bar with no glass", () => {
    renderPage(
      <PageBar hidden={false} wide={false}>
        <span>Your turn</span>
      </PageBar>,
    );

    expect(screen.getByRole("banner")).toHaveTextContent("Your turn");
    expect(screen.queryByTestId("glass")).not.toBeInTheDocument();
  });
});
