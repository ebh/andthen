import type { ReactNode } from "react";
import { useState, useSyncExternalStore } from "react";
import { YStack } from "tamagui";

import { createVisibleArea } from "../../client/services/visibleArea";

/**
 * Fills the part of the window that shows: all of it, or what a phone's browser leaves above its
 * toolbar and on-screen keyboard. A browser window has no status bar or home indicator to keep clear
 * of. It must live in `src/ui`: `tamagui build` writes the CSS for `flex={1}` only for files there,
 * and a wrapper with no CSS collapses to zero height and clips the whole page.
 */
export function SafeAreaFrame({ children }: { children: ReactNode }) {
  const [area] = useState(() =>
    createVisibleArea({
      viewport: "visualViewport" in window ? window.visualViewport : null,
      pageHeight: () => document.body.clientHeight,
      isPageScrolled: () => window.scrollY !== 0,
      focusedField: () => document.activeElement,
      resetPageScroll: () => {
        window.scrollTo(0, 0);
      },
      showFocusedField: () => {
        requestAnimationFrame(showFocusedInput);
      },
    }),
  );
  const visible = useSyncExternalStore(area.subscribe, area.getSnapshot);

  return (
    <YStack
      flex={1}
      {...(visible === null
        ? {}
        : { position: "fixed", l: 0, r: 0, t: visible.top, height: visible.height })}
    >
      {children}
    </YStack>
  );
}

// A passage field is taller than one line, and its page keeps the line being written in view.
function showFocusedInput(): void {
  if (document.activeElement instanceof HTMLInputElement) {
    // The next field then shows too: Safari's own button for it skips a field out of sight.
    document.activeElement.scrollIntoView({ block: "center" });
  }
}
