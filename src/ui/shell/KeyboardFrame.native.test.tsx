import { screen } from "@testing-library/react";
import { createElement, type ComponentProps } from "react";
import { Text } from "react-native";
import { expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { KeyboardFrame } from "./KeyboardFrame.native";

const avoiding = vi.hoisted(() => ({ props: new Array<unknown>() }));

vi.mock("react-native", async (importOriginal) => {
  const original = await importOriginal<typeof import("react-native")>();

  return {
    ...original,
    KeyboardAvoidingView: (props: ComponentProps<typeof original.KeyboardAvoidingView>) => {
      avoiding.props.push(props);

      return createElement(original.View, null, props.children);
    },
  };
});

// Pins that the page ends above the keyboard and otherwise fills the screen, so what it docks at its
// bottom is never behind the keyboard. Node has no keyboard, so the height is checked on the simulator.
it("fills the screen and is padded by the keyboard's height", () => {
  renderPage(
    <KeyboardFrame>
      <Text>the page</Text>
    </KeyboardFrame>,
  );

  expect(screen.getByText("the page")).toBeInTheDocument();
  expect(avoiding.props.at(-1)).toMatchObject({ behavior: "padding", style: { flex: 1 } });
});
