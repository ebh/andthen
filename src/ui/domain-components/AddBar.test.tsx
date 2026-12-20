// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { createElement, type ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";

import { AddBar } from "./AddBar";
import { renderPage } from "../testing/testRender";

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

describe("AddBar", () => {
  // React Native's "padding" behaviour re-measures the keyboard on every frame change, so a taller
  // keyboard (the emoji keyboard, a suggestion strip) lifts the bar again with no code of ours.
  // Without it, or without the bar being anchored to the bottom edge, a keyboard that changes
  // height would cover "Add to the story". Node has no keyboard, so the height itself is checked
  // on the simulator.
  it("is anchored to the bottom and padded by the keyboard's height as it changes", () => {
    renderPage(
      <AddBar
        length={0}
        lengthLabelId="length"
        ready
        adding={false}
        turnPassed={null}
        onAdd={() => undefined}
        newParagraph={{ checked: false, onChange: () => undefined }}
        extraAction={null}
        onHeight={() => undefined}
      />,
    );

    expect(screen.getByRole("button", { name: "Add to the story" })).toBeInTheDocument();
    expect(avoiding.props.at(-1)).toMatchObject({
      behavior: "padding",
      style: { position: "absolute", left: 0, right: 0, bottom: 0 },
    });
  });
});
