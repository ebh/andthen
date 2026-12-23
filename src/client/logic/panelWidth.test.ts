import { expect, it } from "vitest";

import { panelWidth } from "./panelWidth";

it.each([
  { title: "at the usual text size", screen: 834, scale: 1, width: 400 },
  { title: "at a small text size", screen: 834, scale: 0.8, width: 400 },
  { title: "at a larger text size", screen: 834, scale: 1.5, width: 600 },
  { title: "up to the edges of the screen", screen: 834, scale: 3.1, width: 794 },
])("gives a panel $width points $title", ({ screen, scale, width }) => {
  expect(panelWidth(screen, scale)).toBe(width);
});
