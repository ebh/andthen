import type { ReactNode } from "react";
import { useRef } from "react";
import { ScrollView } from "tamagui";

import { PageScrollContext } from "./PageScrollContext";

/**
 * The scrolling root of every page. A page scrolls itself, because the iOS native stack's large
 * title collapses only when the screen's own scroll view is its first child. `flexGrow` lets a
 * short page fill the height; a page root must use `grow={1}`, because `flex={1}` has a zero
 * basis and is clamped to the screen height while its content overflows.
 *
 * On iOS, `contentInsetAdjustmentBehavior` clears the header and the safe area,
 * `automaticallyAdjustKeyboardInsets` leaves room under the page for the keyboard, and
 * `keyboardShouldPersistTaps="handled"` lets the first tap on a button land with the keyboard up
 * instead of only closing it. The web ignores all three. A form scrolls itself clear of the
 * keyboard through `PageScrollContext`. Android is not covered.
 */
export function PageScroll({ children }: { children: ReactNode }) {
  const pageScroll = useRef<unknown>(null);

  return (
    <PageScrollContext value={pageScroll}>
      <ScrollView
        ref={(node) => {
          pageScroll.current = node;
        }}
        flex={1}
        contentContainerStyle={{ flexGrow: 1 }}
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
    </PageScrollContext>
  );
}
