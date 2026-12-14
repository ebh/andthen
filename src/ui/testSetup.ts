import { afterEach } from "vitest";

import { installMatchMedia, resetScreen } from "./testScreen";

// Component tests opt into jsdom with a docblock; the rest of src/ui has no window.
if (typeof window !== "undefined") {
  installMatchMedia();
  // Tamagui's Spinner turns with the web animations API, which jsdom lacks.
  Object.defineProperty(Element.prototype, "animate", {
    value: () => ({ cancel: () => undefined }),
    configurable: true,
  });
}

afterEach(() => {
  if (typeof window !== "undefined") {
    resetScreen();
  }
});
