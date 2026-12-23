import { afterEach, describe, expect, it } from "vitest";

import { readySheetDialog } from "./platformSheetDialog";

afterEach(() => {
  document.body.replaceChildren();
});

describe("a web sheet's dialog", () => {
  it("is named, dimmed, and keeps focus on its heading when it shows something else", () => {
    const { dialog, content, heading, overlay } = sheet();

    readySheetDialog(content, { title: "The story", scrim: "#000" });
    expect(dialog).toHaveAttribute("aria-label", "The story");
    expect(overlay.style.backgroundColor).not.toBe("");
    expect(heading).toHaveAttribute("autofocus");
    // Opening is the dialog's own job: it focuses what asks for it.
    expect(heading).not.toHaveFocus();

    dialog.open = true;
    readySheetDialog(content, { title: "Who wrote what", scrim: "#000" });

    expect(dialog).toHaveAttribute("aria-label", "Who wrote what");
    expect(heading).toHaveFocus();
  });

  it("leaves focus alone while it goes on showing the same thing", () => {
    const { dialog, content, heading } = sheet();
    readySheetDialog(content, { title: "The story", scrim: "#000" });
    dialog.open = true;

    readySheetDialog(content, { title: "The story", scrim: "#000" });

    expect(heading).not.toHaveFocus();
  });
});

function sheet() {
  document.body.innerHTML = `
    <dialog>
      <div data-testid="expo-ui-bottom-sheet-overlay"></div>
      <div id="content"><h2>Title</h2></div>
    </dialog>`;
  const dialog = document.querySelector("dialog");
  if (dialog === null) {
    throw new Error("No dialog");
  }

  return {
    dialog,
    content: find("#content"),
    heading: find("h2"),
    overlay: find("[data-testid=expo-ui-bottom-sheet-overlay]"),
  };
}

function find(selector: string): HTMLElement {
  const element = document.querySelector(selector);
  if (!(element instanceof HTMLElement)) {
    throw new Error(`No ${selector}`);
  }

  return element;
}
