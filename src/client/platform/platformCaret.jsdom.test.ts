import { afterEach, expect, test } from "vitest";

import { focusedCaret } from "./platformCaret";
import { focusAtEnd } from "./platformFocus";

afterEach(() => {
  document.body.replaceChildren();
});

// Pins that the page follows the caret to the end of a suggestion that replaced shorter words.
test("hears of a caret that code has moved, which Safari does not report", () => {
  const field = document.createElement("textarea");
  field.value = "Then it rained";
  document.body.append(field);
  field.focus();
  field.setSelectionRange(2, 2);
  const stop = focusedCaret.subscribe(() => undefined);

  focusAtEnd(field);

  expect(focusedCaret.getSnapshot()).toBe(14);
  stop();
});

test("follows the caret of the text area that has focus", () => {
  const field = document.createElement("textarea");
  field.value = "Then it rained";
  document.body.append(field);
  const stop = focusedCaret.subscribe(() => undefined);

  field.focus();
  field.setSelectionRange(4, 4);
  document.dispatchEvent(new Event("selectionchange"));

  expect(focusedCaret.getSnapshot()).toBe(4);

  field.blur();
  document.dispatchEvent(new Event("selectionchange"));

  expect(focusedCaret.getSnapshot()).toBeNull();

  stop();
});
