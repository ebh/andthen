import { fireEvent, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { PassageField } from "./PassageField";

const LINE_HEIGHT = 32;
const FOUR_LINES = "one\ntwo\nthree\nfour";

function renderField(props: Partial<ComponentProps<typeof PassageField>> = {}) {
  renderPage(
    <PassageField
      id="passage"
      label="Passage"
      value=""
      onChange={() => undefined}
      describedBy="length"
      invalid={false}
      {...props}
    />,
  );

  return screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Passage" });
}

describe("PassageField", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Pins that the guess is left to the browsers that need it. Its spare line under the text would push
  // the line being typed off a short phone screen.
  it("asks for no more than its shortest height where the browser fits it to the text", () => {
    const supports = vi.fn<(property: string, value: string) => boolean>(
      (property, value) => `${property}: ${value}` === "field-sizing: content",
    );
    vi.stubGlobal("CSS", { supports });

    const field = renderField({ value: FOUR_LINES, bare: true });

    expect(field).toHaveStyle({ minHeight: `${(2 * LINE_HEIGHT).toString()}px` });
    // jsdom knows no `field-sizing`, but keeps what React set.
    expect(field.style).toHaveProperty("fieldSizing", "content");
  });

  it("guesses its height from the text in any other browser", () => {
    vi.stubGlobal("CSS", { supports: () => false });

    const field = renderField({ value: FOUR_LINES });

    // Not laid out in jsdom, so every character counts as a line; only the direction is pinned.
    expect(Number.parseInt(getComputedStyle(field).minHeight, 10)).toBeGreaterThan(4 * LINE_HEIGHT);
  });

  it("starts at three lines in a form", () => {
    vi.stubGlobal("CSS", { supports: () => true });

    expect(renderField()).toHaveStyle({ minHeight: `${(3 * LINE_HEIGHT).toString()}px` });
  });

  // Pins the wiring that keeps the field above the keyboard: without focus and blur the page never
  // scrolls, without typing a writer who had scrolled away types out of sight, and without the caret it
  // drags a writer away from the line they are changing.
  it("reports focus, typing, blur and where the caret is", () => {
    const onFocus = vi.fn<() => void>();
    const onBlur = vi.fn<() => void>();
    const onType = vi.fn<(text: string) => void>();
    const onCaretMove = vi.fn<(position: number) => void>();
    const field = renderField({
      value: "She climbed it.",
      placeholder: "And then…",
      onFocus,
      onBlur,
      onType,
      onCaretMove,
    });

    fireEvent.focus(field);
    expect(onFocus).toHaveBeenCalledOnce();

    field.setSelectionRange(2, 5);
    fireEvent.select(field);
    expect(onCaretMove).toHaveBeenLastCalledWith(5);

    fireEvent.change(field, { target: { value: "She fell." } });
    expect(onType).toHaveBeenCalledExactlyOnceWith("She fell.");

    fireEvent.blur(field);
    expect(onBlur).toHaveBeenCalledOnce();
    expect(field).toHaveAttribute("placeholder", "And then…");
  });

  // Pins that Hebrew is laid out from the right as it is typed. Otherwise its full stop or "!" is
  // drawn at the wrong end of the line. A browser works out the direction; jsdom does not.
  it("takes its direction from its text", () => {
    expect(renderField({ value: "הדלת נפתחה!" })).toHaveAttribute("dir", "auto");
  });
});
