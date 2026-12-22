import { describe, expect, it } from "vitest";

import { useKeepAboveKeyboard } from "./useKeepAboveKeyboard";

describe("useKeepAboveKeyboard in a browser", () => {
  // Pins that the browser's handlers do nothing, because the browser lifts the field itself.
  it("returns handlers that do nothing", () => {
    const handlers = useKeepAboveKeyboard({ current: null });

    expect(() => {
      handlers.onFocus();
      handlers.onBlur();
      handlers.onType("Once");
      handlers.onCaretMove(4);
      handlers.onTargetLayout({}, "Once");
    }).not.toThrow();
  });
});
