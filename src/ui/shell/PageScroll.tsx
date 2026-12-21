import { useIsFocused } from "expo-router";
import type { ReactNode } from "react";
import { useRef } from "react";
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { ScrollView } from "tamagui";

import type { ScrollPosition } from "../../client/logic/writeButton";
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
 * instead of only closing it. `keyboardDismissMode="interactive"` lets a drag down the page close the
 * keyboard. The web ignores all four. The keyboard inset is set only while the page is the focused
 * screen: a page under another screen takes the keyboard's inset too, and stays scrolled when the
 * screen above it closes. A form scrolls itself clear of the
 * keyboard through `PageScrollContext`. Android is not covered.
 */
interface PageScrollProps {
  children: ReactNode;
  /** Called whenever the page scrolls, resizes or its content changes size. */
  onScrollPosition?: (position: ScrollPosition) => void;
}

export function PageScroll({ children, onScrollPosition }: PageScrollProps) {
  const isFocused = useIsFocused();
  const pageScroll = useRef<unknown>(null);
  const position = useRef<ScrollPosition>({ y: 0, viewportHeight: 0, contentHeight: 0 });

  const report = (change: Partial<ScrollPosition>): void => {
    position.current = { ...position.current, ...change };
    onScrollPosition?.(position.current);
  };

  return (
    <PageScrollContext value={pageScroll}>
      <ScrollView
        ref={(node) => {
          pageScroll.current = node;
        }}
        flex={1}
        contentContainerStyle={{ flexGrow: 1 }}
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets={isFocused}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        scrollEventThrottle={16}
        onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) => {
          report({ y: event.nativeEvent.contentOffset.y });
        }}
        onLayout={(event: LayoutChangeEvent) => {
          report({ viewportHeight: event.nativeEvent.layout.height });
        }}
        onContentSizeChange={(_width, height) => {
          report({ contentHeight: height });
        }}
      >
        {children}
      </ScrollView>
    </PageScrollContext>
  );
}
