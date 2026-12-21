/** The part of a screen's `navigation` that says when it gains and loses focus. */
export interface ScreenFocusEvents {
  addListener: (type: "focus" | "blur", listener: () => void) => () => void;
}

/**
 * Calls `listener` each time the reader comes back to a screen that another one covered. The
 * native stack keeps such a screen mounted, so it still shows what it held when it was covered.
 * The first focus, when the screen opens, is not a return.
 */
export function onScreenReturn(screen: ScreenFocusEvents, listener: () => void): () => void {
  let covered = false;
  const stopBlur = screen.addListener("blur", () => {
    covered = true;
  });
  const stopFocus = screen.addListener("focus", () => {
    if (covered) {
      covered = false;
      listener();
    }
  });

  return () => {
    stopBlur();
    stopFocus();
  };
}
