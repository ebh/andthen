// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { Text } from "react-native";
import { describe, expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { SafeAreaFrame } from "./SafeAreaFrame";
import { SafeAreaFrame as NativeSafeAreaFrame } from "./SafeAreaFrame.native";

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 47, right: 3, bottom: 34, left: 5 }),
}));

describe("SafeAreaFrame", () => {
  // Pins that the web frame fills the window and adds no padding, so the browser layout does not change.
  it("fills the window without padding in a browser", () => {
    renderPage(
      <SafeAreaFrame>
        <Text>page</Text>
      </SafeAreaFrame>,
    );

    const frame = screen.getByText("page").parentElement;

    expect(frame).toHaveStyle({ flexGrow: "1" });
    expect(frame).not.toHaveStyle({ paddingBottom: "34px" });
  });

  // Pins that the store apps pad the page by the side and bottom insets, so the last control
  // clears the home indicator, and leave the top to the native header.
  it("pads the page by the side and bottom insets in a store app", () => {
    renderPage(
      <NativeSafeAreaFrame>
        <Text>page</Text>
      </NativeSafeAreaFrame>,
    );

    const frame = screen.getByText("page").parentElement;

    expect(frame).toHaveStyle({
      paddingRight: "3px",
      paddingBottom: "34px",
      paddingLeft: "5px",
    });
    expect(frame).not.toHaveStyle({ paddingTop: "47px" });
  });
});
