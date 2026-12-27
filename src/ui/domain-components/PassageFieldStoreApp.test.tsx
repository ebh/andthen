import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { PassageField } from "./PassageField";

interface StandInProps {
  onKeyPress?: (event: { nativeEvent: { key: string } }) => void;
  rejectResponderTermination?: boolean;
}

const fieldProps = vi.hoisted(() => vi.fn<(props: StandInProps) => void>());

// A browser never sends a key press the way a phone keyboard does, so this stands in for the
// store app's field.
vi.mock("tamagui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("tamagui")>()),
  isWeb: false,
  TextArea: (props: StandInProps) => {
    fieldProps(props);

    return ["a", "Backspace"].map((key) =>
      createElement(
        "button",
        {
          key,
          type: "button",
          onClick: () => {
            props.onKeyPress?.({ nativeEvent: { key } });
          },
        },
        key,
      ),
    );
  },
}));

describe("PassageField in a store app", () => {
  // Pins that Backspace is heard from a phone keyboard, which reports it only as a key press, and
  // that ordinary letters are not reported twice.
  it("reports Backspace from the keyboard, and no other key", async () => {
    const onKey = vi.fn<(event: unknown) => void>();
    renderPage(
      <PassageField
        id="passage"
        label="Passage"
        value=""
        onChange={() => undefined}
        describedBy="length"
        invalid={false}
        wide={false}
        onKey={onKey}
      />,
    );
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "a" }));
    await user.click(screen.getByRole("button", { name: "Backspace" }));

    expect(onKey).toHaveBeenCalledExactlyOnceWith({ key: "Backspace" });
  });

  // Pins that a drag that starts on the text scrolls the page and no more. React Native's own default
  // takes the end of the drag for a tap, which opens the keyboard and moves the page.
  it("lets the page take over a touch that turns into a scroll", () => {
    renderPage(
      <PassageField
        id="passage"
        label="Passage"
        value=""
        onChange={() => undefined}
        describedBy="length"
        invalid={false}
        wide={false}
      />,
    );

    expect(fieldProps).toHaveBeenLastCalledWith(
      expect.objectContaining({ rejectResponderTermination: false }),
    );
  });
});
