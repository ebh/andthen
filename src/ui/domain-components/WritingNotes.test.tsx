import { screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { WritingNote } from "./WritingNotes";

// React Native Web passes no text cap to the page, so the test reads it off the prop.
vi.mock("tamagui", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Paragraph: (props: { maxFontSizeMultiplier?: number; children?: ReactNode }) => (
    <div data-text-cap={props.maxFontSizeMultiplier}>{props.children}</div>
  ),
}));

const FAILURE = "Couldn’t add it.";
const PASSED = "Your turn passed.";

// Pins that only a note beside the bar's button is held back from growing with the device's text.
it.each([
  { note: "a failure", shown: FAILURE, turnLost: null, error: FAILURE },
  { note: "a turn that passed", shown: PASSED, turnLost: PASSED, error: null },
])("caps the text of $note only in the bar", ({ shown, turnLost, error }) => {
  const writing = { turnLost, error, textRefused: false };
  const { rerender } = renderPage(
    <WritingNote writing={writing} refusalId="refusal" inBar underField={false} />,
  );
  expect(screen.getByText(shown)).toHaveAttribute("data-text-cap", "1.6");

  rerender(<WritingNote writing={writing} refusalId="refusal" inBar={false} underField={false} />);

  expect(screen.getByText(shown)).not.toHaveAttribute("data-text-cap");
});
