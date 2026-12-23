import { afterEach, expect, it, vi } from "vitest";

import { focusAtEnd } from "./platformFocus";

afterEach(() => {
  document.body.replaceChildren();
});

// Pins that the page hears where the caret went, which Safari does not say for code that moves it.
it("focuses a field after its last character, and says the caret moved", () => {
  const field = document.body.appendChild(document.createElement("textarea"));
  field.value = "The gate creaked";
  const heard = vi.fn<() => void>();
  document.body.addEventListener("selectionchange", heard);

  focusAtEnd(field);

  expect(field).toHaveFocus();
  expect(field.selectionStart).toBe(field.value.length);
  expect(heard).toHaveBeenCalled();
});
