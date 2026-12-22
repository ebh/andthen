import { screen } from "@testing-library/react";
import { createElement, type ComponentProps } from "react";
import { Text } from "react-native";
import { describe, expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { AboveKeyboard } from "./AboveKeyboard.native";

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

describe("AboveKeyboard in a store app", () => {
  // React Native's "padding" behaviour re-measures the keyboard on every frame change, so a taller
  // keyboard (the emoji keyboard, a suggestion strip) lifts the bar again with no code of ours.
  // Without it, or without the bar being anchored to the bottom edge, a keyboard that changes
  // height would cover "Add to the story". Node has no keyboard, so the height itself is checked
  // on the simulator.
  it("is anchored to the bottom and padded by the keyboard's height as it changes", () => {
    renderPage(
      <AboveKeyboard>
        <Text>bar</Text>
      </AboveKeyboard>,
    );

    expect(screen.getByText("bar")).toBeInTheDocument();
    expect(avoiding.props.at(-1)).toMatchObject({
      behavior: "padding",
      style: { position: "absolute", left: 0, right: 0, bottom: 0 },
    });
  });
});
