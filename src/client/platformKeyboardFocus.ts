import type { FocusEvent } from "react";

/** True when keyboard focus, not a press, put focus on the element. The store apps get `platformKeyboardFocus.native.ts`. */
export function isKeyboardFocus(event: FocusEvent): boolean {
  return (
    event.currentTarget instanceof HTMLElement && event.currentTarget.matches(":focus-visible")
  );
}
