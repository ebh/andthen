/** The part of a screen's `navigation` that says when it gains and loses focus. */
export interface ScreenFocusEvents {
  addListener: (type: "focus" | "blur", listener: () => void) => () => void;
  isFocused: () => boolean;
}

/**
 * Calls `listener` each time the reader comes back to a screen that another one covered. The
 * native stack keeps such a screen mounted, so it still shows what it held when it was covered.
 * The first focus, when the screen opens, is not a return, unless the screen opened under another
 * one, as home does when a link starts the app.
 */
export function onScreenReturn(screen: ScreenFocusEvents, listener: () => void): () => void {
  let covered = !screen.isFocused();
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
