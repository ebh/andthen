import { AccessibilityInfo } from "react-native";
import { expect, it, vi } from "vitest";

import { focusIsLostOrOn, focusOrAnnounce } from "./platformFocus.native";

// Pins that a store app says a new line once: it cannot move focus to it, and a line that goes says nothing.
it("announces a line that has come, and not one that has gone", () => {
  const announced = vi
    .spyOn(AccessibilityInfo, "announceForAccessibility")
    .mockImplementation(() => undefined);

  focusOrAnnounce({}, "You left the story.");
  focusOrAnnounce(null, "You left the story.");

  expect(announced).toHaveBeenCalledExactlyOnceWith("You left the story.");
});

// Pins that a refused passage takes the cursor in a store app, which can't say where focus is.
it("takes focus to be lost, whatever it is asked about", () => {
  expect(focusIsLostOrOn("add")).toBe(true);
});
