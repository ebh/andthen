import { afterEach } from "vitest";

import { installMatchMedia, resetScreen } from "./testScreen";

// Only the component project runs in jsdom; every other test has no window.
if (typeof window !== "undefined") {
  installMatchMedia();
  // Tamagui's Spinner turns with the web animations API, which jsdom lacks.
  Object.defineProperty(Element.prototype, "animate", {
    value: () => ({ cancel: () => undefined }),
    configurable: true,
  });
  // jsdom lays nothing out, so an element never changes size.
  Object.defineProperty(window, "ResizeObserver", {
    value: class {
      readonly observe = (): void => undefined;
      readonly unobserve = (): void => undefined;
      readonly disconnect = (): void => undefined;
    },
    configurable: true,
  });
}

afterEach(() => {
  if (typeof window !== "undefined") {
    resetScreen();
  }
});
