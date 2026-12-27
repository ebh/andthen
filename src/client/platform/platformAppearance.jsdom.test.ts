import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

import { showAppearance } from "./platformAppearance";

const barColours = () =>
  [...document.querySelectorAll('meta[name="theme-color"]')].map((colour) => [
    colour.getAttribute("content"),
    colour.getAttribute("media"),
  ]);

// Pins that the page the app ships has the colours this looks for, and that the browser's bar matches
// a page whose appearance differs from the system's.
it("gives the browser the chosen appearance for its bar and its own controls", () => {
  document.head.innerHTML = readFileSync("public/index.html", "utf8");
  const asShipped = barColours();
  expect(asShipped).toEqual([
    ["#f6f1e7", "(prefers-color-scheme: light)"],
    ["#171a18", "(prefers-color-scheme: dark)"],
  ]);

  showAppearance("dark");
  expect(barColours()).toEqual([
    ["#f6f1e7", "not all"],
    ["#171a18", "all"],
  ]);
  expect(document.documentElement.style.colorScheme).toBe("dark");
  showAppearance("light");
  expect(barColours()).toEqual([
    ["#f6f1e7", "all"],
    ["#171a18", "not all"],
  ]);
  showAppearance("system");
  expect(document.documentElement.style.colorScheme).toBe("");
  expect(barColours()).toEqual(asShipped);
});
