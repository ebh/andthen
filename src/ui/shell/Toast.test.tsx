import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { Toast } from "./Toast";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);

// Pins that "Undo" can be seen. The message is drawn in the page's colours turned round, and a
// button does not pass a text colour on to its label.
it("draws Undo in the message's own colour, and undoes once pressed", async () => {
  const undo = vi.fn<() => void>();
  const close = vi.fn<() => void>();
  renderPage(
    <Toast message={{ text: "Blocked Ben.", undo }} onUndo={close} onClose={() => undefined} />,
  );

  expect(colourOf(screen.getByText("Undo"))).toBe(colourOf(screen.getByText("Blocked Ben.")));

  await userEvent.setup().click(screen.getByRole("button", { name: "Undo" }));
  expect(undo).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
});

// Pins a way to invite someone where the browser refuses to copy: the link itself, for as long as it takes.
it("shows a link to select until it is closed", async () => {
  const close = vi.fn<() => void>();
  const link = "https://andthen.page/abc12";
  renderPage(
    <Toast message={{ text: "Couldn’t copy.", link }} onUndo={() => undefined} onClose={close} />,
  );
  const user = userEvent.setup();

  const shown = screen.getByRole<HTMLInputElement>("textbox", { name: "Invite link" });
  await user.click(shown);
  await waitFor(() => {
    expect(shown.value.slice(shown.selectionStart ?? 0, shown.selectionEnd ?? 0)).toBe(link);
  });

  await user.click(screen.getByRole("button", { name: "Close message" }));
  expect(close).toHaveBeenCalledOnce();
});

function colourOf(words: HTMLElement): string {
  return getComputedStyle(words).color;
}
