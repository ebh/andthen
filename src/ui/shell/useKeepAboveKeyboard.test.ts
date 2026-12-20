import { describe, expect, it } from "vitest";

import { useKeepAboveKeyboard } from "./useKeepAboveKeyboard";

describe("useKeepAboveKeyboard in a browser", () => {
  // Pins that the browser's handler does nothing, because the browser lifts the field itself.
  it("returns a handler that does nothing", () => {
    const { onFocus, onBlur } = useKeepAboveKeyboard({ current: null });

    expect(onFocus).not.toThrow();
    expect(onBlur).not.toThrow();
  });
});
